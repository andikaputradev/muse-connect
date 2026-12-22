from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import httpx
import pytest

from muse_connect import main
from muse_connect.channels.base import ChannelRegistry
from muse_connect.channels.telegram import TelegramAdapter
from muse_connect.config import Settings
from muse_connect.core.push import (
    PushConfigManager,
    make_route_id,
    parse_thread_id_from_conversation_key,
)
from muse_connect.core.router import MessageRouter
from muse_connect.models import (
    Attachment,
    AttachmentKind,
    ChannelType,
    ChatScope,
    MuseMessage,
    MuseReply,
    OutboundMessage,
    PollEventsResult,
    ProactivePushConfig,
    PushRoute,
    SessionBinding,
)
from muse_connect.muse.base import MuseClient
from muse_connect.muse.watcher import MuseWatcher
from muse_connect.store import StateStore
from muse_connect.web.app import AppContext, create_app
from tests.test_router import FakeChannel, FakeMuse, Harness, handled, inbound, isolated_settings

_AUTH = {"Authorization": "Bearer push-test-token"}
_TOPIC = "telegram:group:-100:topic:42"
_SIDE_CURSOR = "muse:session_last_seq:side-a"
_WARNING = 'Belum ada administrator atau tujuan langganan yang dikonfigurasi. Silakan tambahkan penerima di bawah ini atau kirim /push here melalui obrolan.'


def push_settings(path: Path, **overrides: Any) -> Settings:
    defaults = {
        "ADMIN_TOKEN": "push-test-token",
        "PROACTIVE_PUSH_ENABLED": True,
        "PROACTIVE_PUSH_TARGETS": "qq,telegram",
        "PROACTIVE_PUSH_ROUTES": "",
        "PROACTIVE_FORWARD_MODE": "all_unhandled",
        "PROACTIVE_WATCH_BOUND_SESSIONS": True,
        "PROACTIVE_INCLUDE_SOURCE_PREFIX": False,
    }
    return isolated_settings(path, **(defaults | overrides))


class PollMuse(FakeMuse):
    def __init__(self) -> None:
        super().__init__()
        self.polls: list[tuple[str | None, int, bool]] = []

    async def poll_session_events(
        self, session_id: str | None, after_seq: int, *, include_quoted: bool = True
    ) -> PollEventsResult:
        self.polls.append((session_id, after_seq, include_quoted))
        messages = [
            m
            for m in self.histories.get(session_id, [])
            if m.seq > after_seq and m.role == "assistant" and not m.is_commentary
        ]
        return PollEventsResult(
            messages=messages, safe_cursor=max((m.seq for m in messages), default=after_seq)
        )


@pytest.fixture
async def push(tmp_path: Path) -> AsyncIterator[Harness]:
    settings = push_settings(tmp_path)
    store = StateStore(settings.db_path)
    await store.initialize()
    channels = ChannelRegistry()
    qq, telegram = FakeChannel(ChannelType.QQ), FakeChannel(ChannelType.TELEGRAM)
    channels.register(qq)
    channels.register(telegram)
    muse = PollMuse()
    try:
        yield Harness(
            settings, store, muse, MessageRouter(settings, muse, store, channels), qq, telegram
        )
    finally:
        await store.close()


def test_env_defaults_parse_private_group_and_topic_routes(tmp_path: Path, caplog) -> None:
    settings = push_settings(
        tmp_path,
        PROACTIVE_PUSH_ENABLED=False,
        PROACTIVE_PUSH_TARGETS=" Web, TELEGRAM, qq,telegram ",
        PROACTIVE_PUSH_ROUTES=(
            "telegram:private:12345, telegram:group:-100, telegram:group:-100:topic:42,"
            "qq:private:10001,qq:group:999888,qq:group:999888,wrong,web:private:web,"
            "telegram:group:-100:topic,telegram:group:-100:topic:bad,qq:private:"
        ),
        PROACTIVE_FORWARD_MODE=" PROACTIVE_ONLY ",
        PROACTIVE_WATCH_BOUND_SESSIONS=False,
        PROACTIVE_INCLUDE_SOURCE_PREFIX=True,
    )
    manager = PushConfigManager(settings)
    config = manager.config
    assert config.channels == ["telegram", "qq"]
    assert [route.route_id for route in config.routes] == [
        "telegram:private:12345",
        "telegram:group:-100",
        _TOPIC,
        "qq:private:10001",
        "qq:group:999888",
    ]
    assert config.routes[2].thread_id == "42"
    assert config.forward_mode == "proactive_only"
    assert config.include_source_prefix and config.include_admins and config.fallback_to_allowed
    assert not (manager.persisted or config.enabled or config.watch_bound_sessions)
    assert caplog.text.count('Telah diabaikan PROACTIVE_PUSH_ROUTES') == 5
    assert parse_thread_id_from_conversation_key(_TOPIC) == "42"
    assert parse_thread_id_from_conversation_key("telegram:group:-100") is None
    assert parse_thread_id_from_conversation_key(f"{_TOPIC}:extra") is None
    assert make_route_id(ChannelType.TELEGRAM, ChatScope.GROUP, "-100", "42") == _TOPIC


async def test_manager_normalizes_and_persists_updates_and_route_changes(push: Harness) -> None:
    manager = push.router.push_manager
    route = PushRoute(
        route_id="untrusted-id",
        channel=ChannelType.TELEGRAM,
        scope=ChatScope.GROUP,
        chat_id=" -100 ",
        thread_id=" 42 ",
        enabled=False,
        label='Penelitian dan Pengembangan',
    )
    config = await manager.save_to_store(
        push.store,
        ProactivePushConfig(channels=[" QQ ", "qq"], routes=[route, route], enabled=False),
    )
    assert config.channels == ["qq"] and manager.persisted
    assert [(r.route_id, r.enabled) for r in config.routes] == [(_TOPIC, False)]
    reloaded = PushConfigManager(push.settings)
    assert await reloaded.load_from_store(push.store) == config
    assert reloaded.persisted

    _, (actual, created) = await asyncio.gather(
        reloaded.update(push.store, {"forward_mode": "proactive_only"}),
        reloaded.add_route(push.store, route.model_copy(update={"label": ""})),
    )
    assert not created and actual.enabled and actual.label == 'Penelitian dan Pengembangan'
    assert reloaded.config.channels == ["qq", "telegram"]
    assert reloaded.config.forward_mode == "proactive_only" and not reloaded.config.enabled
    with pytest.raises(ValueError, match='saluran push IM yang valid'):
        await reloaded.update(push.store, {"channels": ["web"]})
    assert reloaded.config.channels == ["qq", "telegram"]
    assert await reloaded.remove_route(push.store, _TOPIC)
    assert not await reloaded.remove_route(push.store, _TOPIC)
    assert await manager.load_from_store(push.store) == reloaded.config
    assert not manager.config.routes and manager.config.forward_mode == "proactive_only"


def test_targets_use_routes_admins_then_per_channel_fallback(push: Harness) -> None:
    settings = push.settings.model_copy(
        update={
            "telegram_admin_users": "",
            "proactive_push_routes": "qq:private:10,qq:group:100",
        }
    )
    channels = push.router.channels
    manager = PushConfigManager(settings)
    targets = manager.resolve_targets(channels)
    assert [(t["channel"], t["chat_id"], t["source"]) for t in targets] == [
        ("qq", "10", "route"),
        ("qq", "100", "route"),
        ("qq", "11", "admin"),
        ("telegram", "21", "allowed_fallback"),
    ]
    assert targets[2]["label"] == 'Administrator 11'
    assert manager.resolve_targets(channels, only_route_ids=["qq:private:10"]) == targets[:1]
    assert manager.resolve_targets(channels, only_channels=["telegram"]) == targets[-1:]
    assert manager.resolve_targets(channels, only_route_ids=[]) == []

    settings.telegram_allowed_users = ""
    diagnostics = manager.channel_diagnostics(channels)
    assert diagnostics[1] == {
        "channel": "telegram",
        "enabled": True,
        "connected": True,
        "push_enabled": True,
        "resolved_targets_count": 0,
        "admin_count": 0,
        "route_count": 0,
        "warning": _WARNING,
    }
    known = [
        SessionBinding(
            conversation_key=_TOPIC,
            channel=ChannelType.TELEGRAM,
            scope=ChatScope.GROUP,
            chat_id="-100",
            muse_session_id="side-a",
        )
    ]
    assert manager.resolve_targets(channels, known_bindings=known)[-1]["thread_id"] == "42"
    assert manager.channel_diagnostics(channels, known_bindings=known)[1]["warning"] is None
    push.telegram.connected = False
    assert manager.resolve_targets(channels, known_bindings=known) == targets[:3]
    assert (
        manager.resolve_targets(channels, known_bindings=known, connected_only=False)[-1]["source"]
        == "allowed_fallback"
    )
    assert manager.channel_diagnostics(channels)[1]["warning"] is None


@pytest.mark.parametrize("text", ['Pengingat terjadwal', ""])
async def test_main_message_reaches_all_channels_groups_and_topics_with_attachments(
    push: Harness, text: str
) -> None:
    await push.router.push_manager.update(
        push.store,
        {
            "include_source_prefix": True,
            "routes": [
                {"channel": "qq", "scope": "group", "chat_id": "100"},
                {"channel": "telegram", "scope": "group", "chat_id": "-100"},
                {"channel": "telegram", "scope": "group", "chat_id": "-100", "thread_id": "42"},
            ],
        },
    )
    photo = Attachment(kind=AttachmentKind.IMAGE, filename="test.png", data_b64="aW1hZ2U=")
    await push.router.handle_proactive_message(
        MuseMessage(seq=37, message_id="push-37", text=text, attachments=[photo])
    )
    deliveries = push.qq.sent + push.telegram.sent
    assert [(m.channel, m.scope, m.chat_id, m.thread_id) for m in deliveries] == [
        ("qq", "group", "100", None),
        ("qq", "private", "10", None),
        ("qq", "private", "11", None),
        ("telegram", "group", "-100", None),
        ("telegram", "group", "-100", "42"),
        ("telegram", "private", "20", None),
    ]
    assert all(m.text == (f'[Pesan Otomatis dari Muse]\n{text}' if text else "") for m in deliveries)
    assert all(m.attachments == [photo] and m.reply_to_message_id is None for m in deliveries)
    activity = (await push.store.list_activities())[-1]
    assert (activity.kind, activity.title) == ("push", 'Pesan Otomatis dari Muse')
    assert activity.metadata["sent_count"] == 6 and not activity.metadata["failed_count"]
    assert (activity.metadata["seq"], activity.metadata["message_id"]) == (37, "push-37")


async def test_main_push_off_and_no_reachable_targets(push: Harness) -> None:
    manager = push.router.push_manager
    await manager.update(push.store, {"include_admins": False, "fallback_to_allowed": False})
    await push.router.handle_proactive_message(MuseMessage(text='Tidak ada penerima'))
    activity = (await push.store.list_activities())[-1]
    assert activity.level == "warn" and 'Tidak ditemukan penerima IM yang dapat dihubungi' in activity.detail
    assert activity.metadata["targets"] == []
    await manager.update(push.store, {"enabled": False, "include_admins": True})
    await push.router.handle_proactive_message(MuseMessage(text='Sedang dimatikan'))
    assert not (push.qq.sent or push.telegram.sent)
    assert len(await push.store.list_activities()) == 1


async def test_bound_watcher_suppresses_normal_reply_then_delivers_next_topic_message(
    push: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    await push.router.push_manager.update(push.store, {"include_source_prefix": True})
    binding = SessionBinding(
        conversation_key=_TOPIC,
        channel=ChannelType.TELEGRAM,
        scope=ChatScope.GROUP,
        chat_id="-100",
        muse_session_id="side-a",
        muse_session_title='Proyek A',
    )
    await push.store.upsert_binding(binding)
    gateway = main._WatcherGateway(push.router)
    watcher = MuseWatcher(
        cast(MuseClient, gateway),
        push.store,
        on_proactive_message=push.router.handle_proactive_message,
        on_approval=push.router.handle_approval_event,
        on_auth_error=push.router.handle_auth_error,
        should_watch_bound_sessions=lambda: True,
        on_bound_session_message=push.router.handle_bound_session_message,
    )
    await watcher.poll_once()
    assert await push.store.get_kv(_SIDE_CURSOR) == "0"
    push.telegram.edit_success = False
    ready, finish = asyncio.Event(), asyncio.Event()
    polling, read_reply = asyncio.Event(), asyncio.Event()
    send = push.muse.send_message
    poll = push.muse.poll_session_events

    async def overlapping_poll(
        session_id: str | None, after_seq: int, *, include_quoted: bool = True
    ) -> PollEventsResult:
        if session_id == "side-a" and not polling.is_set():
            polling.set()
            await read_reply.wait()
        return await poll(session_id, after_seq, include_quoted=include_quoted)

    async def paused(*args: Any, **kwargs: Any) -> MuseReply:
        reply = await send(*args, **kwargs)
        ready.set()
        await finish.wait()
        return reply

    monkeypatch.setattr(push.muse, "send_message", paused)
    monkeypatch.setattr(push.muse, "poll_session_events", overlapping_poll)

    async def inbound_turn() -> None:
        await polling.wait()
        await push.router.handle_inbound(
            inbound(
                'Pertanyaan biasa',
                channel=ChannelType.TELEGRAM,
                scope=ChatScope.GROUP,
                chat_id="-100",
                thread_id="42",
                user_id="20",
                mentioned_bot=True,
            )
        )

    poll_task = asyncio.create_task(gateway.poll_session_events("side-a", 0))
    task = asyncio.create_task(inbound_turn())
    try:
        await asyncio.wait_for(ready.wait(), timeout=2)
        assert await gateway.poll_session_events("side-a", 0) == PollEventsResult(safe_cursor=0)
        read_reply.set()
        assert await asyncio.wait_for(poll_task, timeout=2) == PollEventsResult(safe_cursor=0)
        await watcher.poll_once()
        assert await push.store.get_kv(_SIDE_CURSOR) == "0"
        assert not push.telegram.sent
    finally:
        read_reply.set()
        finish.set()
        await asyncio.gather(task, poll_task)
    assert await handled(push.store) == {
        "session:side-a:seq:11": "telegram",
        "session:side-a:seq:13": "telegram",
    }
    await watcher.poll_once()
    assert await push.store.get_kv(_SIDE_CURSOR) == "13"
    assert [m.text for m in push.telegram.sent] == [push.muse.reply_text]

    push.muse.histories["side-a"].append(MuseMessage(seq=15, session_id="side-a", text='Pengingat nanti'))
    await watcher.poll_once()
    assert [(m.chat_id, m.thread_id, m.text) for m in push.telegram.sent[1:]] == [
        ("-100", "42", '[Pemberitahuan Percakapan Anak Muse · Proyek A]\nPengingat nanti'),
    ]
    assert not push.qq.sent
    activity = (await push.store.list_activities())[-1]
    assert (activity.title, activity.channel, activity.session_id) == (
        'Pesan proaktif dalam percakapan anak Muse',
        "telegram",
        "side-a",
    )


@pytest.mark.parametrize("scope, chat_id", [(ChatScope.GROUP, "100"), (ChatScope.PRIVATE, "12")])
async def test_bound_push_uses_exact_qq_chat_and_respects_channel_selection(
    push: Harness, scope: ChatScope, chat_id: str
) -> None:
    binding = SessionBinding(
        conversation_key=make_route_id(ChannelType.QQ, scope, chat_id),
        channel=ChannelType.QQ,
        scope=scope,
        chat_id=chat_id,
        muse_session_id="side-b",
    )
    message = MuseMessage(seq=200, session_id="side-b", text='Peringatan dalam obrolan')
    await push.router.handle_bound_session_message(binding, message)
    assert [(m.chat_id, m.scope, m.thread_id) for m in push.qq.sent] == [(chat_id, scope, None)]
    assert not push.telegram.sent
    await push.router.push_manager.update(push.store, {"channels": ["telegram"]})
    await push.router.handle_bound_session_message(binding, message)
    assert len(push.qq.sent) == 1


async def test_manual_broadcast_filters_override_and_errors(push: Harness) -> None:
    router = push.router
    await router.push_manager.update(
        push.store,
        {
            "enabled": False,
            "routes": [
                {"channel": "telegram", "scope": "group", "chat_id": "-100", "thread_id": "42"}
            ],
        },
    )
    broadcast = await router.send_proactive_manual('Siaran')
    assert broadcast["ok"] and broadcast["sent_count"] == 4 and broadcast["failed_count"] == 0
    selection = await router.send_proactive_manual('Saluran yang ditentukan', channels=["qq"], include_prefix=True)
    assert {row["channel"] for row in selection["deliveries"]} == {"qq"}
    assert push.qq.sent[-1].text == '[Pesan Otomatis dari Muse]\nSaluran yang ditentukan'
    route_only = await router.send_proactive_manual('Menentukan rute', route_ids=[_TOPIC])
    assert [(row["source"], row["thread_id"]) for row in route_only["deliveries"]] == [
        ("route", "42")
    ]
    await router.push_manager.update(push.store, {"channels": ["qq"]})
    ad_hoc = await router.send_proactive_manual(
        'Tembakan tunggal',
        channels=[],
        route_ids=[],
        target={
            "channel": "telegram",
            "scope": "group",
            "chat_id": "-200",
            "thread_id": "17",
        },
    )
    assert ad_hoc["deliveries"] == [
        {
            "channel": "telegram",
            "scope": "group",
            "chat_id": "-200",
            "thread_id": "17",
            "label": "",
            "source": "manual",
            "ok": True,
            "error": None,
        }
    ]
    assert push.telegram.sent[-1].chat_id == "-200" and push.telegram.sent[-1].thread_id == "17"
    with pytest.raises(ValueError, match='Silakan masukkan pesan yang ingin Anda kirim'):
        await router.send_proactive_manual(" \n ")
    with pytest.raises(ValueError, match='Tidak ditemukan penerima IM yang dapat dihubungi'):
        await router.send_proactive_manual('Tidak ada hasil yang cocok', channels=["telegram"])
    push.telegram.connected = False
    with pytest.raises(ValueError, match='belum terhubung'):
        await router.send_proactive_manual('Offline', target={"channel": "telegram", "chat_id": "20"})


async def test_delivery_failure_is_counted_and_other_targets_still_receive(
    push: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def rejected(_message: OutboundMessage) -> str:
        raise RuntimeError("OneBot rejected the send")

    monkeypatch.setattr(push.qq, "send", rejected)
    with_error = await push.router.send_proactive_manual('Pengiriman Sebagian')
    assert (with_error["ok"], with_error["sent_count"], with_error["failed_count"]) == (False, 1, 2)
    assert [item["error"] for item in with_error["deliveries"]] == [
        "OneBot rejected the send",
        "OneBot rejected the send",
        None,
    ]
    assert push.telegram.sent[-1].text == 'Pengiriman Sebagian'
    activity = (await push.store.list_activities())[-1]
    assert activity.level == "warn" and activity.title == 'Mengirim pesan IM secara proaktif'
    assert activity.metadata["targets"] == with_error["deliveries"]


async def test_admin_push_commands_work_in_private_groups_and_forum_topics(push: Harness) -> None:
    router, manager = push.router, push.router.push_manager
    await router.handle_inbound(inbound("/help"))
    assert "/push" in push.qq.sent[-1].text
    await router.handle_inbound(inbound("/push off"))
    assert not manager.config.enabled and manager.persisted
    await router.handle_inbound(inbound("/push on"))
    assert manager.config.enabled
    await router.handle_inbound(inbound("/push mode proactive"))
    assert manager.config.forward_mode == "proactive_only"
    await router.handle_inbound(inbound("/push mode all"))
    assert manager.config.forward_mode == "all_unhandled"
    await manager.update(push.store, {"channels": [], "include_admins": False})
    await router.handle_inbound(inbound('/push here Grup QQ', scope=ChatScope.GROUP, chat_id="101"))
    assert manager.config.channels == ["qq"]
    forum = dict(
        channel=ChannelType.TELEGRAM,
        scope=ChatScope.GROUP,
        chat_id="-100",
        thread_id="42",
        user_id="20",
    )
    await router.handle_inbound(inbound('/push here Penelitian dan Pengembangan', **forum))
    assert manager.config.channels == ["qq", "telegram"]
    assert [(route.route_id, route.label) for route in manager.config.routes] == [
        ("qq:group:101", 'Grup QQ'),
        (_TOPIC, 'Penelitian dan Pengembangan'),
    ]
    for command in ("/push", "/push status"):
        await router.handle_inbound(inbound(command, **forum))
        status = push.telegram.sent[-1]
        assert (
            status.thread_id == "42" and 'Sudah berlangganan' in status.text and "all_unhandled" in status.text
        )
        assert 'Tujuan Penerima yang Dapat Dijangkau: 2' in status.text and "qq, telegram" in status.text
        assert status.buttons[0][1]["callback_data"] == "push:unbind"
    await router.handle_inbound(inbound('/push test Pemeriksaan saat diluncurkan', **forum))
    assert push.qq.sent[-1].text == push.telegram.sent[-2].text == 'Pemeriksaan saat diluncurkan'
    assert 'Berhasil 2, Gagal 0' in push.telegram.sent[-1].text
    await router.handle_inbound(inbound("/push unbind", **forum))
    assert [route.route_id for route in manager.config.routes] == ["qq:group:101"]
    await router.handle_inbound(inbound("/push off", **(forum | {"user_id": "21"})))
    assert manager.config.enabled and 'hanya diperuntukkan bagi administrator' in push.telegram.sent[-1].text
    assert not push.muse.sends and not push.muse.new_titles


async def test_telegram_advertises_push_to_admins_and_routes_topic_callbacks(
    push: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    adapter = TelegramAdapter(
        push.settings.model_copy(update={"telegram_enabled": True, "telegram_bot_token": "stub"})
    )
    adapter._connected = True
    calls: list[tuple[str, dict[str, Any]]] = []

    async def api(method: str, params: dict[str, Any]) -> Any:
        calls.append((method, params))
        return {"message_id": 10} if method == "sendMessage" else True

    monkeypatch.setattr(adapter, "_api", api)
    push.router.channels.register(adapter)
    adapter.set_inbound_handler(push.router.handle_inbound)
    assert (await adapter.sync_commands())["ok"]
    menus = [item for method, item in calls if method == "setMyCommands"]
    assert all(not any(cmd["command"] == "push" for cmd in menu["commands"]) for menu in menus[:2])
    assert {"command": "push", "description": 'Mengelola Pengiriman dan Penerusan Otomatis di Muse'} in menus[2]["commands"]

    await adapter._handle_callback_query(
        {
            "callback_query": {
                "id": "cb",
                "data": "push:here",
                "from": {"id": 20},
                "message": {
                    "message_id": 9,
                    "message_thread_id": 42,
                    "chat": {"id": -100, "type": "supergroup"},
                },
            }
        }
    )
    assert [route.route_id for route in push.router.push_manager.config.routes] == [_TOPIC]
    assert calls[-2] == ("answerCallbackQuery", {"callback_query_id": "cb"})
    assert calls[-1][0] == "sendMessage" and calls[-1][1]["message_thread_id"] == 42


class ApiWatcher:
    poll_interval = 7.0
    last_poll_at = datetime(2026, 12, 8, 10, tzinfo=UTC)
    last_error = None
    watched_sessions_count = 3
    forwarded_count = 5

    def __init__(self) -> None:
        self.wakes = 0
        self.polls = 0

    def wake(self) -> None:
        self.wakes += 1

    async def poll_now(self) -> dict[str, Any]:
        self.polls += 1
        return {
            "ok": True,
            "forwarded": 1,
            "watched_sessions": 3,
            "last_poll_at": "2026-12-08T10:00:05Z",
            "error": None,
        }


@pytest.fixture
async def api(push: Harness) -> AsyncIterator[tuple[httpx.AsyncClient, ApiWatcher]]:
    watcher = ApiWatcher()
    app = create_app(
        AppContext(
            push.settings,
            push.store,
            push.muse,
            push.router.channels,
            push.router,
            cast(MuseWatcher, watcher),
        )
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client, watcher


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "config"),
        ("PUT", "config"),
        ("POST", "send"),
        ("POST", "poll-now"),
    ],
)
async def test_push_api_requires_admin(
    api: tuple[httpx.AsyncClient, ApiWatcher], method, path
) -> None:
    client, _ = api
    response = await client.request(method, f"/api/push/{path}", json={"text": 'Tidak berhak mengirim'})
    assert response.status_code == 401


async def test_config_api_shape_normalized_persistence_and_wake(
    push: Harness, api: tuple[httpx.AsyncClient, ApiWatcher]
) -> None:
    client, watcher = api
    response = await client.get("/api/push/config", headers=_AUTH)
    state = response.json()
    assert response.status_code == 200 and not state["persisted"]
    assert set(state) == {"config", "channels", "resolved_targets", "watcher", "persisted"}
    assert state["watcher"] == {
        "poll_interval_sec": 7.0,
        "last_poll_at": "2026-12-08T10:00:00Z",
        "last_error": None,
        "watched_sessions": 3,
        "forwarded_count": 5,
    }
    assert state["resolved_targets"][0] == {
        "channel": "qq",
        "scope": "private",
        "chat_id": "10",
        "thread_id": None,
        "label": 'Administrator 10',
        "source": "admin",
    }
    response = await client.put(
        "/api/push/config",
        headers=_AUTH,
        json={
            "channels": ["telegram"],
            "watch_bound_sessions": False,
            "routes": [
                {
                    "route_id": "arbitrary",
                    "channel": "telegram",
                    "scope": "group",
                    "chat_id": " -100 ",
                    "thread_id": "42",
                    "label": 'Forum',
                }
            ],
        },
    )
    updated = response.json()
    assert response.status_code == 200 and updated["persisted"]
    assert updated["config"]["routes"][0]["route_id"] == _TOPIC
    assert updated["config"]["include_admins"] and not updated["config"]["watch_bound_sessions"]
    assert updated == (await client.get("/api/push/config", headers=_AUTH)).json()
    assert (await client.get("/api/status", headers=_AUTH)).json()["push_targets"] == ["telegram"]
    restarted = PushConfigManager(push.settings)
    assert (await restarted.load_from_store(push.store)).model_dump(mode="json") == updated[
        "config"
    ]
    assert (await push.store.list_activities())[-1].title == 'Konfigurasi pengiriman proaktif telah diperbarui'
    assert watcher.wakes == 1


@pytest.mark.parametrize(
    "patch",
    [
        {"channels": ["web"]},
        {"forward_mode": "unknown"},
        {"routes": [{"channel": "qq", "chat_id": " "}]},
        {"routes": [{"channel": "web", "chat_id": "123"}]},
        {
            "routes": [
                {"channel": "telegram", "scope": "group", "chat_id": "-100", "thread_id": "bad"}
            ]
        },
    ],
)
async def test_config_api_rejects_invalid_changes_without_waking(
    api: tuple[httpx.AsyncClient, ApiWatcher], patch: dict[str, Any]
) -> None:
    client, watcher = api
    response = await client.put("/api/push/config", headers=_AUTH, json=patch)
    assert response.status_code == 400 and response.json()["detail"]
    assert watcher.wakes == 0
    assert not (await client.get("/api/push/config", headers=_AUTH)).json()["persisted"]


async def test_send_api_reports_actual_deliveries_and_helpful_400_errors(
    push: Harness, api: tuple[httpx.AsyncClient, ApiWatcher]
) -> None:
    client, _ = api
    response = await client.post(
        "/api/push/send",
        headers=_AUTH,
        json={
            "text": 'Hanya dikirim melalui Telegram',
            "channels": ["telegram"],
            "include_prefix": True,
        },
    )
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "sent_count": 1,
        "failed_count": 0,
        "deliveries": [
            {
                "channel": "telegram",
                "scope": "private",
                "chat_id": "20",
                "thread_id": None,
                "label": 'Administrator 20',
                "source": "admin",
                "ok": True,
                "error": None,
            }
        ],
    }
    assert push.telegram.sent[-1].text == '[Pesan Otomatis dari Muse]\nHanya dikirim melalui Telegram' and not push.qq.sent
    response = await client.post("/api/push/send", headers=_AUTH, json={"text": " "})
    assert response.status_code == 400 and 'Silakan masukkan' in response.json()["detail"]
    push.telegram.connected = False
    response = await client.post(
        "/api/push/send", headers=_AUTH, json={"text": 'Offline', "channels": ["telegram"]}
    )
    assert response.status_code == 400 and "/push here" in response.json()["detail"]


async def test_poll_now_and_successful_cookie_update_reach_watcher(
    api: tuple[httpx.AsyncClient, ApiWatcher],
) -> None:
    client, watcher = api
    response = await client.post("/api/push/poll-now", headers=_AUTH)
    assert response.status_code == 200 and watcher.polls == 1
    assert response.json() == {
        "ok": True,
        "forwarded": 1,
        "watched_sessions": 3,
        "last_poll_at": "2026-12-08T10:00:05Z",
        "error": None,
    }
    rejected = await client.post("/api/cookie", headers=_AUTH, json={"cookie": "expired"})
    assert rejected.status_code == 401 and watcher.wakes == 0
    updated = await client.post("/api/cookie", headers=_AUTH, json={"cookie": "hatch_sess=valid"})
    assert updated.status_code == 200 and watcher.wakes == 1


async def test_runtime_loads_push_policy_before_first_poll(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = push_settings(tmp_path, MUSE_CONNECT_MOCK=False, MUSE_WATCH_INTERVAL_SEC=300)
    store = StateStore(settings.db_path)
    await store.initialize()
    try:
        await PushConfigManager(settings).update(
            store,
            {"enabled": False, "forward_mode": "proactive_only", "watch_bound_sessions": False},
        )
    finally:
        await store.close()
    muse = PollMuse()
    monkeypatch.setattr(main, "_build_gateway", lambda *args, **kwargs: muse)
    app = main.build_runtime(settings)
    context = app.state.context
    qq = FakeChannel(ChannelType.QQ)
    context.channels.register(qq)
    async with app.router.lifespan_context(app):
        assert context.push_manager is context.router.push_manager
        assert context.push_manager.persisted and not context.push_manager.config.enabled
        assert muse.polls == [(None, 0, False)]
        muse.enqueue_proactive_message('Fitur penerusan otomatis telah dinonaktifkan')
        assert (await context.watcher.poll_now())["forwarded"] == 0
        await context.push_manager.update(
            context.store, {"enabled": True, "forward_mode": "all_unhandled"}
        )
        muse.enqueue_proactive_message('Aktifkan kembali penerusan')
        assert (await context.watcher.poll_now())["forwarded"] == 1
        assert muse.polls[-1][2] is True
        assert [message.text for message in qq.sent] == ['Aktifkan kembali penerusan', 'Aktifkan kembali penerusan']

        delivered = asyncio.Event()
        send = qq.send

        async def send_after_cookie(message: OutboundMessage) -> str:
            result = await send(message)
            if message.text == 'Diterima setelah pembaruan panas' and message.chat_id == "11":
                delivered.set()
            return result

        monkeypatch.setattr(qq, "send", send_after_cookie)
        muse.enqueue_proactive_message('Diterima setelah pembaruan panas')
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.post(
                "/api/cookie", headers=_AUTH, json={"cookie": "hatch_sess=valid"}
            )
        assert response.status_code == 200
        await asyncio.wait_for(delivered.wait(), timeout=2)
