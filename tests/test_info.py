"""Acceptance coverage for the v0.2 SDK, IM, and REST information queries."""

from __future__ import annotations

import shutil
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, call

import pytest
from fastapi.testclient import TestClient
from muse_cli import gateway as sdk

from muse_connect import __version__, main
from muse_connect.channels.base import ChannelRegistry
from muse_connect.core import router as router_module
from muse_connect.core.router import MessageRouter
from muse_connect.models import (
    AttachmentKind,
    ChannelType,
    ChatScope,
    MuseFileInfo,
    MuseOverviewInfo,
    SessionBinding,
)
from muse_connect.muse.base import MuseAuthError, MuseGatewayError
from muse_connect.muse.gateway import MuseGateway
from muse_connect.muse.mock import MockMuseGateway
from muse_connect.store import StateStore
from muse_connect.web import app as web_module
from muse_connect.web.app import AppContext
from tests.test_muse import AT_MS, chat_event
from tests.test_muse import settings as settings
from tests.test_muse import wire as wire
from tests.test_router import FakeChannel, inbound, isolated_settings

_STARTED = datetime(2026, 12, 8, tzinfo=UTC)
_LOCAL_AT = datetime.fromtimestamp(AT_MS / 1000).strftime("%Y-%m-%d %H:%M")
_TOKEN = "info-test-token"
_HEADERS = {"Authorization": f"Bearer {_TOKEN}"}
_MAIL_UNAVAILABLE = 'Akun Muse Anda saat ini belum mengaktifkan Muse Mail.'


@pytest.fixture
async def query_gateway(settings, wire) -> AsyncIterator[MuseGateway]:
    gateway = MuseGateway(settings)
    try:
        yield gateway
    finally:
        await gateway.close()


@pytest.mark.parametrize(
    ("unread", "expected"),
    [
        (3, 3),
        ({"unread_count": 4, "thread_id": "main"}, 4),
        ({"count": 5}, 5),
        ({"unread": 6}, 6),
        ({"unread_count": 0, "count": 99}, 0),
        ({"unread_count": None}, 0),
    ],
)
async def test_gateway_overview_uses_sdk_counts_and_refreshes_missing_identity(
    query_gateway, wire, unread, expected
):
    wire.responses["identity"] = {}
    assert (await query_gateway.connect()).identity == ""
    wire.responses.update(
        {
            "sessions.list": {
                "sessions": [
                    {"session_id": "native-main", "is_primary": True},
                    {"session_id": "side-a", "is_thread": True},
                ]
            },
            "chat.unread_count": unread,
            "identity": {"email": "owner@example.com", "name": "Muse"},
            "voice.active_voice": {"active_voice": {"name": "Calm"}},
            "egress.approvals": {
                "pending_approvals": [
                    {"approval_id": "pending-1", "status": "pending"},
                    {"approval_id": "done-1", "status": "approved"},
                ]
            },
        }
    )
    wire.call_json.reset_mock()
    assert (await query_gateway.get_overview_info()).model_dump() == {
        "vm_id": "vm-unit-test",
        "identity": "owner@example.com",
        "session_count": 2,
        "unread_count": expected,
        "pending_approvals_count": 1,
        "active_voice": "Calm",
    }
    assert wire.call_json.call_args_list == [
        call("sessions.list"),
        call("chat.unread_count"),
        call("identity", timeout=5),
        call("voice.active_voice", timeout=5),
        call("egress.approvals", body={}, timeout=5),
    ]
    assert (await query_gateway.get_status()).identity == "owner@example.com"


async def test_gateway_overview_tolerates_optional_voice_and_approval_failures(query_gateway, wire):
    wire.responses["chat.unread_count"] = 7

    def respond(method, **kwargs):
        if method == "voice.active_voice":
            raise sdk.GatewayError(401, "voice unavailable")
        if method == "egress.approvals":
            raise sdk.GatewayError(502, "sentinel not responding")
        return wire.respond(method, **kwargs)

    await query_gateway.connect()
    wire.call_json.reset_mock()
    wire.call_json.side_effect = respond
    info = await query_gateway.get_overview_info()
    assert (info.identity, info.unread_count, info.active_voice, info.pending_approvals_count) == (
        "Muse Tester", 7, "", 0
    )
    assert "identity" not in [rpc.args[0] for rpc in wire.call_json.call_args_list]
    assert (await query_gateway.get_status()).authenticated
    wire.close.assert_not_called()


async def test_gateway_overview_propagates_approval_auth_failure(query_gateway, wire, monkeypatch):
    wire.responses.update({"chat.unread_count": 1, "voice.active_voice": "Calm"})
    monkeypatch.setattr(
        query_gateway, "list_pending_approvals", AsyncMock(side_effect=MuseAuthError("expired"))
    )
    with pytest.raises(MuseAuthError):
        await query_gateway.get_overview_info()


async def test_gateway_tasks_and_goals_map_sdk_rows(query_gateway, wire):
    wire.responses.update(
        {
            "tasks.list": {
                "schedules": [
                    {
                        "id": "brief",
                        "title": 'Surat Kabar Pagi',
                        "enabled": True,
                        "pausable": True,
                        "schedule_key": "daily@08:30:00",
                        "next_run_at_utc": AT_MS // 1000,
                        "last_run": {"status": "succeeded"},
                    },
                    {
                        "id": "weekly",
                        "title": 'Laporan Mingguan',
                        "enabled": False,
                        "pausable": True,
                        "schedule_key": "weekly@fri@18:00:00",
                    },
                    {"id": "one-off", "title": 'Pengingat sekali saja', "enabled": False, "pausable": False},
                ]
            },
            "goals.list": {
                "goals": [
                    {"goal_id": "release", "title": 'Dipublikasikan', "status": "active", "summary": 'Sedang dalam tahap pengujian terintegrasi'},
                    {"id": "review", "title": 'Evaluasi', "status": "completed", "subtitle": 'Telah diarsipkan'},
                ]
            },
        }
    )
    first, paused, disabled = await query_gateway.list_tasks()
    assert first.model_dump() == {
        "task_id": "brief", "title": 'Surat Kabar Pagi', "enabled": True, "paused": False,
        "schedule": "daily@08:30:00", "next_run_at": _LOCAL_AT, "last_status": "succeeded",
    }
    assert not paused.enabled and paused.paused and paused.next_run_at == ""
    assert not disabled.enabled and not disabled.paused
    assert [goal.model_dump() for goal in await query_gateway.list_goals()] == [
        {"goal_id": "release", "title": 'Dipublikasikan', "status": "active", "summary": 'Sedang dalam tahap pengujian terintegrasi'},
        {"goal_id": "review", "title": 'Evaluasi', "status": "completed", "summary": 'Telah diarsipkan'},
    ]
    assert wire.call_json.call_args_list[-2:] == [call("tasks.list"), call("goals.list")]


async def test_gateway_mail_maps_threads_and_uses_sdk_cursor_only_as_needed(query_gateway, wire):
    wire.responses["email.mailbox.get"] = {"address": "muse@example.com", "enabled": True}
    first = {
        "id": "thread-1",
        "subject": 'Publikasi dan Peninjauan',
        "last_message": {
            "header_from": "team@example.com",
            "preview": 'Silakan periksa nomor versinya.',
            "created_at": AT_MS // 1000,
        },
        "unread_count": 1,
    }

    def respond(method, *, body=None, **kwargs):
        if method == "email.threads.list":
            if body == {}:
                return {"data": [first], "paging": {"cursors": {"after": "next-page"}}}
            assert body == {"cursor": "next-page"}
            return {"data": [{"id": "thread-2", "subject": 'Agenda'}, {"id": "beyond-limit"}]}
        return wire.respond(method, body=body, **kwargs)

    wire.call_json.side_effect = respond
    mail = await query_gateway.get_mail_info(limit=2)
    assert mail.model_dump() == {
        "available": True,
        "address": "muse@example.com",
        "note": "",
        "threads": [
            {
                "thread_id": "thread-1", "subject": 'Publikasi dan Peninjauan', "sender": "team@example.com",
                "snippet": 'Silakan periksa nomor versinya.', "updated_at": _LOCAL_AT, "unread": True,
            },
            {
                "thread_id": "thread-2", "subject": 'Agenda', "sender": "", "snippet": "",
                "updated_at": "", "unread": False,
            },
        ],
    }
    assert wire.call_json.call_args_list[1:] == [
        call("email.mailbox.get"),
        call("email.threads.list", body={}),
        call("email.threads.list", body={"cursor": "next-page"}),
    ]
    wire.call_json.reset_mock()
    assert len((await query_gateway.get_mail_info(limit=1)).threads) == 1
    assert wire.call_json.call_args_list == [
        call("email.mailbox.get"), call("email.threads.list", body={})
    ]


@pytest.mark.parametrize("method", ["email.mailbox.get", "email.threads.list"])
@pytest.mark.parametrize(
    ("status", "body", "probe_chat"),
    [
        (404, "not found", False),
        (-1, "api error: {'code': 'email_not_enabled'}", False),
        (502, '{"error":{"code":"email_upstream_rejected"}}', False),
        (400, '{"type":"emailMailboxNotFound"}', False),
        (403, "forbidden", True),
        (501, "not implemented", True),
    ],
)
async def test_gateway_mail_unavailability_preserves_the_live_socket(
    query_gateway, wire, method, status, body, probe_chat
):
    before = await query_gateway.connect()
    wire.responses.update(
        {"email.mailbox.get": {"address": "owner@example.com"}, "chat.unread_count": 2}
    )

    def respond(rpc, **kwargs):
        if rpc == method:
            raise sdk.GatewayError(status, body)
        return wire.respond(rpc, **kwargs)

    wire.call_json.side_effect = respond
    assert (await query_gateway.get_mail_info()).model_dump() == {
        "available": False, "address": "", "note": _MAIL_UNAVAILABLE, "threads": [],
    }
    assert (await query_gateway.get_status()) == before
    assert (await query_gateway.list_sessions())[0].is_main
    assert (call("chat.unread_count", timeout=5) in wire.call_json.call_args_list) == probe_chat
    wire.close.assert_not_called()


@pytest.mark.parametrize("mail_status", [401, 403, 501])
async def test_gateway_mail_preserves_auth_failure_when_core_chat_has_expired(
    query_gateway, wire, mail_status
):
    await query_gateway.connect()

    def respond(method, **kwargs):
        if method == "email.mailbox.get":
            raise sdk.GatewayError(mail_status, "mail rejected")
        if method == "chat.unread_count":
            raise sdk.GatewayError(401, "chat cookie expired")
        return wire.respond(method, **kwargs)

    wire.call_json.side_effect = respond
    with pytest.raises(MuseAuthError):
        await query_gateway.get_mail_info()
    assert not (await query_gateway.get_status()).authenticated
    wire.close.assert_called_once()


async def test_gateway_connectors_and_activity_use_sdk_fields(query_gateway, wire):
    wire.responses.update(
        {
            "connectors.list": {
                "connectors": [
                    {"id": "gmail", "name": "Gmail", "state": "connected", "description": 'Kotak surat'},
                    {"id": "calendar", "name": "Calendar", "state": "disconnected"},
                ]
            },
            "activity.list": {
                "days": [
                    {
                        "date": "2026-12-08",
                        "activities": [
                            {
                                "title": '\u2068Ringkasan Berita Pagi\u2069',
                                "message_id": "msg-10",
                                "status": "completed",
                                "subtitle": '  Ringkasan 3 berita  ',
                                "timestamp": "2026-12-08T08:30:00Z",
                            },
                            {"title": 'Segarkan Tugas', "task_label": 'Agenda'},
                        ],
                    },
                ]
            },
        }
    )
    assert [item.model_dump() for item in await query_gateway.list_connectors()] == [
        {"connector_id": "gmail", "name": "Gmail", "state": "connected", "description": 'Kotak surat'}
    ]
    assert [item.state for item in await query_gateway.list_connectors(connected_only=False)] == [
        "connected", "disconnected"
    ]
    (recent,) = await query_gateway.list_cloud_activity(limit=1)
    assert recent.model_dump() == {
        "activity_id": "msg-10", "title": 'Ringkasan Berita Pagi', "status": "completed",
        "detail": 'Ringkasan 3 berita', "created_at": "2026-12-08T08:30:00Z",
    }
    fallback = (await query_gateway.list_cloud_activity())[1]
    assert (fallback.detail, fallback.created_at) == ('Agenda', "2026-12-08")
    assert wire.call_json.call_args_list[1:] == [
        call("connectors.list"), call("connectors.list"), call("activity.list"), call("activity.list")
    ]


async def test_gateway_search_uses_query_params_and_maps_sdk_hits(query_gateway, wire):
    wire.responses["chat.search"] = {
        "hits": [
            {
                "chat_event": chat_event(7, "user", 'Menerbitkan teks lengkap daftar tersebut'),
                "session": {"session_id": "side-a", "title": 'Penelitian Proyek'},
                "snippet": 'Daftar Rilis',
            },
            None,
            {"chat_event": chat_event(6, text='Ini juga merupakan publikasi catatan terkait')},
        ],
    }
    (hit,) = await query_gateway.search_messages(' Dipublikasikan ', session_id="side-a", limit=1)
    assert hit.model_dump() == {
        "session_id": "side-a", "session_title": 'Penelitian Proyek', "seq": 7, "role": "user",
        "snippet": 'Daftar Rilis', "created_at": _LOCAL_AT,
    }
    assert wire.call_json.call_args == call(
        "chat.search", query={"query": 'Dipublikasikan', "session_id": "side-a", "limit": 1}
    )
    hits = await query_gateway.search_messages('Dipublikasikan')
    assert hits[1].session_id is None and hits[1].snippet == 'Ini juga merupakan publikasi catatan terkait'
    assert wire.call_json.call_args == call("chat.search", query={"query": 'Dipublikasikan', "limit": 10})


async def test_gateway_files_are_scoped_metadata_with_optional_cached_urls(query_gateway, wire):
    picture_ref = "sandbox://workspace/release%20preview.png"
    picture = {
        "event_name": "delta.presentation",
        "seq": 2,
        "payload": {"data": {"images": [{"path": picture_ref, "mime": "image/png"}]}},
    }
    wire.histories["side-a"] = [
        chat_event(
            1, resources=[{"path": "sandbox://workspace/checklist.pdf", "mime": "application/pdf"}]
        ),
        picture,
        chat_event(3, text='Pratinjau publikasi telah dibuat.'),
    ]
    wire.histories[None] = [
        chat_event(1, data={"files": [{"path": "sandbox://workspace/private-main.txt"}]})
    ]
    (file,) = await query_gateway.list_session_files("side-a", limit=1)
    assert file.model_dump(mode="json") == {
        "filename": "release preview.png", "kind": "image", "mime_type": "image/png",
        "source_ref": picture_ref, "seq": 2, "url": None,
    }
    assert wire.call_json.call_args.args == ("chat.history",)
    assert wire.call_json.call_args.kwargs["body"]["session_id"] == "side-a"
    assert [f.filename for f in await query_gateway.list_session_files("side-a")] == [
        "release preview.png", "checklist.pdf"
    ]
    assert [f.filename for f in await query_gateway.list_session_files()] == ["private-main.txt"]
    assert "session_id" not in wire.call_json.call_args.kwargs["body"]
    wire.download_file.assert_not_called()

    history = await query_gateway.get_history("side-a", limit=3)
    media_url = next(a.url for msg in history for a in msg.attachments if a.kind == AttachmentKind.IMAGE)
    wire.download_file.reset_mock()
    assert (await query_gateway.list_session_files("side-a", limit=1))[0].url == media_url
    wire.download_file.assert_not_called()


async def test_mock_account_queries_use_live_counts_and_realistic_rows(settings):
    muse = MockMuseGateway(settings)
    assert (await muse.get_overview_info()).model_dump() == {
        "vm_id": "vm-mock-01", "identity": "demo@muse.ai", "session_count": 2,
        "unread_count": 1, "pending_approvals_count": 0, "active_voice": "Calm",
    }
    approval = muse.enqueue_approval('Konfirmasi Penerbitan', 'Memverifikasi Catatan Rilis')
    await muse.create_session('Sesi Serah Terima')
    info = await muse.get_overview_info()
    assert (info.session_count, info.pending_approvals_count) == (3, 1)
    await muse.decide_approval(approval.approval_id, "approve")
    assert (await muse.get_overview_info()).pending_approvals_count == 0

    briefing, report = await muse.list_tasks()
    assert briefing.title == 'Ringkasan Berita Pagi Setiap Hari' and "08.30" in briefing.schedule and briefing.enabled
    assert report.title == 'Pengingat Ringkasan Laporan Mingguan' and report.paused and 'Jumat' in report.schedule
    assert [goal.title for goal in await muse.list_goals()] == [
        'Selesai Muse Connect Rilis v0.2', 'Rangkuman Teknis Mingguan'
    ]
    mail = await muse.get_mail_info()
    assert mail.available and mail.address == "demo@muse.ai" and len(mail.threads) == 2
    assert [thread.thread_id for thread in (await muse.get_mail_info(1)).threads] == [
        mail.threads[0].thread_id
    ]
    assert [item.name for item in await muse.list_connectors()] == ["Gmail", "GitHub"]
    all_connectors = await muse.list_connectors(connected_only=False)
    assert (all_connectors[-1].name, all_connectors[-1].state) == ("Google Calendar", "disconnected")
    activity = await muse.list_cloud_activity()
    assert len(activity) == 3 and all(item.detail for item in activity)
    assert [item.activity_id for item in await muse.list_cloud_activity(1)] == [activity[0].activity_id]


async def test_mock_history_search_matches_case_insensitively_and_lists_generated_images(settings):
    muse = MockMuseGateway(settings)
    session = await muse.create_session('Persiapan Penerbitan')
    await muse.send_message('Daftar RELEASE di Obrolan Utama')
    reply = await muse.send_message('Menggambar pemandangan pegunungan untuk Release', session_id=session.session_id)
    hits = await muse.search_messages(" rElEaSe ")
    assert {hit.session_id for hit in hits} == {None, session.session_id}
    assert any(hit.role == "user" and "Release" in hit.snippet for hit in hits)
    assert await muse.search_messages('Kata kunci ini tidak ada') == []
    (latest,) = await muse.search_messages("release", session_id=session.session_id, limit=1)
    assert (latest.session_title, latest.seq, latest.role) == ('Persiapan Penerbitan', reply.last_seq, "assistant")
    (file,) = await muse.list_session_files(session.session_id, limit=1)
    assert file.kind == AttachmentKind.IMAGE and file.mime_type == "image/png"
    assert file.url == f"/api/media/{file.filename}" and file.seq == reply.last_seq
    assert (settings.media_dir / file.filename).read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    assert await muse.list_session_files() == []


@dataclass
class _InfoChat:
    router: MessageRouter
    muse: MockMuseGateway
    store: StateStore
    channel: FakeChannel

    async def ask(self, text: str, **sender) -> str:
        previous = len(self.channel.sent)
        await self.router.handle_inbound(inbound(text, **sender))
        return "\n".join(message.text for message in self.channel.sent[previous:])


@pytest.fixture
async def info_chat(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[_InfoChat]:
    settings = isolated_settings(
        tmp_path, TTS_DEFAULT_MODE="off", PROXY_ENABLED=True, PROXY_ONLY=True,
        HTTPS_PROXY="http://127.0.0.1:7890",
    )
    muse = MockMuseGateway(settings)
    store = StateStore(settings.db_path)
    channels = ChannelRegistry()
    channel = FakeChannel(ChannelType.QQ)
    channels.register(channel)
    monkeypatch.setattr(router_module, "utc_now", lambda: _STARTED + timedelta(minutes=72))
    router = MessageRouter(settings, muse, store, channels, started_at=_STARTED)
    await store.initialize()
    try:
        yield _InfoChat(router, muse, store, channel)
    finally:
        await store.close()


async def test_info_preserves_literal_session_and_file_names(info_chat: _InfoChat, monkeypatch):
    name = 'Proyek-_Tahap A_-**Notulen**'
    filenames = ["muse-mock-image-_k80fag_.png", 'Laporan-**Versi Final**.pdf', '[Notulen] Rapat_`8`.txt']
    monkeypatch.setattr(
        info_chat.muse, "list_session_files",
        AsyncMock(return_value=[MuseFileInfo(filename=filename) for filename in filenames]),
    )
    response = await info_chat.ask("/info files")
    assert response.splitlines()[1:] == [f"{i}. {f}" for i, f in enumerate(filenames, 1)]
    await info_chat.muse.update_session("mock-research", "rename", name)
    for command in ("/chats", "/open mock-research", "/info session", "/help"):
        assert name in await info_chat.ask(command)


async def test_admin_private_info_commands_and_aliases(info_chat: _InfoChat):
    assert 'Penelitian Proyek' in await info_chat.ask("/open mock-research")
    reply = await info_chat.muse.send_message('Menggambar ilustrasi daftar rilis', session_id="mock-research")
    info_chat.muse.enqueue_approval('Konfirmasi Penerbitan', 'Memverifikasi Catatan Rilis')
    overview = await info_chat.ask("/info")
    for expected in (
        f"Muse Connect v{__version__}", '1 jam 12 menit', "demo@muse.ai", "vm-mock-01",
        'Sesi: 2', 'Belum dibaca: 1', 'Menunggu persetujuan: 1', "Calm", 'Saluran daring: qq', 'Proxy: Hanya melalui proxy',
        'Mode suara: mati', 'Sesi saat ini: Penelitian Proyek', 'pencarian <kata kunci>',
    ):
        assert expected in overview
    session = await info_chat.ask("/info session")
    for expected in ("qq", 'Pesan pribadi', 'Administrator', 'Penelitian Proyek', "mock-research", 'Mode suara: mati', 'Waktu pembaruan:'):
        assert expected in session
    assert await info_chat.ask('/info Sesi') == session
    filename = reply.attachments[0].filename
    for command, expected in (
        ("files", filename), ('Berkas', filename),
        ("muse", "vm-mock-01"), ('Akun', "demo@muse.ai"),
        ("tasks", 'Ringkasan Berita Pagi Setiap Hari'), ('Tugas', 'Pengingat Ringkasan Laporan Mingguan'),
        ("goals", 'Rangkuman Teknis Mingguan'), ('Tujuan', 'Selesai Muse Connect Rilis v0.2'),
        ("mail", 'Catatan Rilis v0.2 sedang dalam proses verifikasi'), ('Email', "demo@muse.ai"),
        ("connectors", "GitHub"), ('Konektor semua', "Google Calendar"),
        ("activity", 'Berita pagi telah dirangkum'), ('Aktivitas', 'Pencarian Data Proyek'),
        ('search daftar', 'Menggambar ilustrasi daftar rilis'), ('Cari daftar', 'Penelitian Proyek'),
    ):
        assert expected in await info_chat.ask(f"/info {command}")
    connected = await info_chat.ask("/info connectors")
    assert "Gmail" in connected and "Google Calendar" not in connected
    assert 'Google Calendar · Belum terhubung' in await info_chat.ask("/info connectors all")
    assert await info_chat.ask("/info search \t") == 'Cara penggunaan: /info search <kata kunci>'
    assert await info_chat.ask('/info Cari') == 'Cara penggunaan: /info search <kata kunci>'
    assert await info_chat.ask("/info unknown") == overview.splitlines()[-1]
    assert '/info [Sub-item] Pencarian Informasi' in await info_chat.ask("/help")


_ACCOUNT_METHODS = (
    "get_status", "get_overview_info", "list_sessions", "create_session", "send_message",
    "list_tasks", "list_goals", "get_mail_info", "list_connectors", "list_cloud_activity",
    "search_messages",
)


def _guard_muse_calls(muse: MockMuseGateway, monkeypatch: pytest.MonkeyPatch):
    for name in _ACCOUNT_METHODS:
        monkeypatch.setattr(muse, name, AsyncMock(side_effect=AssertionError(f"Unexpected {name}")))


@pytest.mark.parametrize(
    ("scope", "chat_id", "user_id"),
    [(ChatScope.PRIVATE, "12", "12"), (ChatScope.GROUP, "100", "10")],
    ids=["non-admin-private", "admin-group"],
)
async def test_restricted_info_is_local_or_scoped_even_before_a_binding_exists(
    info_chat: _InfoChat, monkeypatch: pytest.MonkeyPatch, scope, chat_id, user_id
):
    sender = {"scope": scope, "chat_id": chat_id, "user_id": user_id}
    session = await info_chat.muse.create_session('Sesi mandiri saat ini')
    reply = await info_chat.muse.send_message('Gambarlah sebuah gambar percakapan', session_id=session.session_id)
    private = await info_chat.muse.send_message('Gambarlah gambar percakapan utama')
    key = info_chat.store.make_conversation_key(ChannelType.QQ, scope, chat_id)
    _guard_muse_calls(info_chat.muse, monkeypatch)
    files_query = AsyncMock(wraps=info_chat.muse.list_session_files)
    monkeypatch.setattr(info_chat.muse, "list_session_files", files_query)

    # Denials must run before session provisioning, including in a brand new chat.
    for command in (
        "muse", 'Akun', "tasks", 'Tugas', "goals", 'Tujuan', "mail", 'Email', "connectors all",
        'Konektor', "activity", 'Aktivitas', 'cari kata kunci', 'Cari kata kunci', "search",
    ):
        assert await info_chat.ask(f"/info {command}", **sender) == 'Pencarian informasi ini hanya diperuntukkan bagi administrator untuk komunikasi pribadi.'
    assert 'Belum terhubung' in await info_chat.ask("/info", **sender)
    assert 'Belum terhubung' in await info_chat.ask('/info Dokumen', **sender)
    assert await info_chat.store.get_binding(key) is None
    files_query.assert_not_awaited()

    assert session.session_id is not None
    binding = SessionBinding(
        conversation_key=key,
        channel=ChannelType.QQ,
        chat_id=chat_id,
        scope=scope,
        muse_session_id=session.session_id,
        muse_session_title=session.title,
        voice_mode="on",
    )
    await info_chat.store.upsert_binding(binding.model_copy(update={"muse_session_id": ""}))
    assert 'Belum terhubung' in await info_chat.ask("/info files", **sender)
    files_query.assert_not_awaited()
    await info_chat.store.upsert_binding(binding)
    overview = await info_chat.ask("/info@DemoBot", **sender)
    assert overview.splitlines() == [
        f"Muse Connect v{__version__}",
        'Sesi saat ini: Sesi mandiri saat ini',
        'Mode suara: aktif',
        'Cara penggunaan: /info [session | files]',
    ]
    details = await info_chat.ask("/info session", **sender)
    assert session.session_id in details and session.title in details and 'Mode suara: aktif' in details
    assert ('Obrolan grup' if scope == ChatScope.GROUP else 'Pesan pribadi') in details
    assert ('Administrator' if user_id == "10" else 'Anggota') in details
    response = await info_chat.ask("/info files different-session-id", **sender)
    assert reply.attachments[0].filename in response
    assert private.attachments[0].filename not in response
    files_query.assert_awaited_once_with(session.session_id)
    assert await info_chat.ask("/info unknown", **sender) == 'Cara penggunaan: /info [session | files]'


async def test_info_does_not_reveal_a_former_admins_linked_session(
    info_chat: _InfoChat, monkeypatch: pytest.MonkeyPatch
):
    assert 'Penelitian Proyek' in await info_chat.ask("/open mock-research")
    info_chat.router.settings.qq_admin_users = "11"
    info_chat.router.settings.qq_allowed_users = "10,12"
    _guard_muse_calls(info_chat.muse, monkeypatch)
    files_query = AsyncMock(side_effect=AssertionError("Former admin files accessed"))
    monkeypatch.setattr(info_chat.muse, "list_session_files", files_query)
    for command in ("/info", "/info session"):
        response = await info_chat.ask(command)
        assert 'Belum terhubung' in response
        assert 'Penelitian Proyek' not in response and "mock-research" not in response
    assert 'Belum terhubung' in await info_chat.ask("/info files")
    files_query.assert_not_awaited()


async def test_info_honors_the_existing_chat_allowlist(
    info_chat: _InfoChat, monkeypatch: pytest.MonkeyPatch
):
    _guard_muse_calls(info_chat.muse, monkeypatch)
    assert not await info_chat.ask("/info", chat_id="999", user_id="999")
    assert not await info_chat.ask("/info mail", chat_id="999", scope=ChatScope.GROUP)
    assert not await info_chat.store.list_bindings()


@pytest.fixture
def info_api(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[TestClient, AppContext]]:
    monkeypatch.setattr(main, "utc_now", lambda: _STARTED)
    monkeypatch.setattr(web_module, "utc_now", lambda: _STARTED + timedelta(seconds=3620))
    settings = isolated_settings(
        tmp_path,
        ADMIN_TOKEN=_TOKEN,
        HTTPS_PROXY="http://sample:test-secret@127.0.0.1:7890",
        PROXY_ENABLED=True,
        PROXY_ONLY=True,
        MUSE_WATCH_INTERVAL_SEC=60,
    )
    app = main.build_runtime(settings)
    with TestClient(app) as client:
        yield client, app.state.context


def test_all_info_endpoints_require_bearer_auth(info_api):
    client, _ = info_api
    for endpoint in ("overview", "tasks", "goals", "mail", "connectors", "activity", "files", "search"):
        response = client.get(f"/api/info/{endpoint}", params={"token": _TOKEN, "q": "release"})
        assert response.status_code == 401, endpoint
        assert response.json() == {"detail": "Token admin tidak valid"}


def test_info_overview_returns_runtime_account_and_bindings(info_api):
    client, context = info_api
    assert context.started_at == context.router.started_at == _STARTED
    context.muse.enqueue_approval('Hasil verifikasi', 'Apakah ingin melanjutkan?')
    binding = SessionBinding(
        conversation_key="qq:private:10", channel=ChannelType.QQ, chat_id="10", scope=ChatScope.PRIVATE
    )
    assert client.portal is not None
    client.portal.call(context.store.upsert_binding, binding)
    expected_binding = client.portal.call(context.store.get_binding, binding.conversation_key)
    response = client.get("/api/info/overview", headers=_HEADERS)
    assert response.status_code == 200
    assert response.json() == {
        "version": __version__,
        "mock_mode": True,
        "started_at": "2026-12-08T00:00:00Z",
        "uptime_sec": 3620,
        "gateway": client.portal.call(context.muse.get_status).model_dump(mode="json"),
        "muse": {
            "identity": "demo@muse.ai", "vm_id": "vm-mock-01", "session_count": 2,
            "unread_count": 1, "pending_approvals_count": 1, "active_voice": "Calm",
        },
        "channels": [
            {"channel": name, "enabled": False, "connected": False, "detail": "Nonaktif", "extra": {}}
            for name in ("qq", "telegram")
        ],
        "proxy": {
            "enabled": True, "proxy_only": True, "source": "env",
            "default_proxy_masked": "http://sample:***@127.0.0.1:7890",
        },
        "media": {
            "stt_configured": False,
            "stt_model": "whisper-1",
            "tts_provider": "edge",
            "tts_configured": True,
            "tts_model": "",
            "tts_voice": "zh-CN-XiaoxiaoNeural",
            "tts_default_mode": "auto",
            "ffmpeg_available": bool(shutil.which("ffmpeg")),
        },
        "active_bindings_count": 1,
        "bindings": [expected_binding.model_dump(mode="json")],
    }


@pytest.mark.parametrize("failure", ["not-authenticated", "transport-error", "expired-cookie"])
def test_info_overview_keeps_runtime_available_when_muse_is_unavailable(
    info_api, monkeypatch: pytest.MonkeyPatch, failure,
):
    client, context = info_api
    if failure == "not-authenticated":
        assert client.portal is not None
        client.portal.call(context.muse.close)
    error = MuseAuthError("expired") if failure == "expired-cookie" else MuseGatewayError("offline")
    overview = AsyncMock(side_effect=error)
    monkeypatch.setattr(context.muse, "get_overview_info", overview)
    response = client.get("/api/info/overview", headers=_HEADERS)
    assert response.status_code == 200
    data = response.json()
    assert data["muse"] == MuseOverviewInfo().model_dump()
    assert data["uptime_sec"] == 3620 and data["version"] == __version__
    assert data["channels"] and data["proxy"]["proxy_only"] and data["media"]["tts_voice"]
    assert data["bindings"] == [] and data["active_bindings_count"] == 0
    if failure == "not-authenticated":
        assert not data["gateway"]["authenticated"]
        overview.assert_not_awaited()
    else:
        overview.assert_awaited_once_with()


def test_info_api_account_list_shapes_and_filters(info_api):
    client, _ = info_api

    def get(endpoint, **params):
        response = client.get(f"/api/info/{endpoint}", params=params, headers=_HEADERS)
        assert response.status_code == 200, response.text
        return response.json()

    tasks = get("tasks")
    assert list(tasks) == ["tasks"] and len(tasks["tasks"]) == 2 and tasks["tasks"][1]["paused"]
    assert set(tasks["tasks"][0]) == {
        "task_id", "title", "schedule", "enabled", "paused", "next_run_at", "last_status"
    }
    goals = get("goals")
    assert list(goals) == ["goals"] and len(goals["goals"]) == 2
    assert set(goals["goals"][0]) == {"goal_id", "title", "status", "summary"}
    mail = get("mail", limit=1)
    assert set(mail) == {"available", "address", "note", "threads"}
    assert mail["available"] and mail["address"] == "demo@muse.ai" and len(mail["threads"]) == 1
    assert set(mail["threads"][0]) == {"thread_id", "subject", "sender", "snippet", "updated_at", "unread"}
    default_connectors = get("connectors")
    assert list(default_connectors) == ["connectors"]
    assert [item["state"] for item in default_connectors["connectors"]] == ["connected", "connected"]
    connectors = get("connectors", connected_only="false")["connectors"]
    assert connectors[-1]["name"] == "Google Calendar" and connectors[-1]["state"] == "disconnected"
    assert set(connectors[-1]) == {"connector_id", "name", "state", "description"}
    activity = get("activity", limit=1)
    assert list(activity) == ["activities"] and len(activity["activities"]) == 1
    assert set(activity["activities"][0]) == {"activity_id", "title", "status", "detail", "created_at"}


def test_info_api_search_and_file_queries_use_the_requested_session(info_api):
    client, _ = info_api

    def query(endpoint, **params):
        response = client.get(f"/api/info/{endpoint}", params=params, headers=_HEADERS)
        assert response.status_code == 200, response.text
        return response.json()

    def draw(session_id):
        response = client.post(
            "/api/chat/send", json={"text": 'Menggambar ilustrasi untuk Release', "session_id": session_id},
            headers=_HEADERS,
        )
        assert response.status_code == 200, response.text
        return response.json()["reply"]["attachments"][0]

    main_file = draw(None)
    side_file = draw("mock-research")
    files = query("files", session_id="", limit=1)
    assert files["session_id"] is None and len(files["files"]) == 1
    assert files["files"][0]["filename"] == main_file["filename"]
    assert query("files") == files
    side = query("files", session_id="mock-research")
    assert side["session_id"] == "mock-research"
    assert set(side["files"][0]) == {"filename", "kind", "mime_type", "source_ref", "seq", "url"}
    assert side["files"][0]["kind"] == "image" and side["files"][0]["url"] == side_file["url"]
    media = client.get(side_file["url"], headers=_HEADERS)
    assert media.status_code == 200 and media.content.startswith(b"\x89PNG\r\n\x1a\n")

    hits = query("search", q="  RELEASE  ", session_id="")
    assert set(hits) == {"query", "session_id", "hits"}
    assert hits["query"] == "RELEASE" and hits["session_id"] is None
    assert {hit["session_id"] for hit in hits["hits"]} == {None, "mock-research"}
    scoped = query("search", q="release", session_id="mock-research", limit=1)
    assert scoped["session_id"] == "mock-research"
    (hit,) = scoped["hits"]
    assert hit["session_id"] == "mock-research"
    assert set(hit) == {"session_id", "session_title", "seq", "role", "snippet", "created_at"}
    assert "Release" in hit["snippet"]


def test_console_session_management_preserves_history_and_active_list(info_api):
    client, context = info_api
    sid = "mock-research"
    path = "/api/chats/action"

    def update(action, **fields):
        response = client.post(
            path, headers=_HEADERS, json={"session_id": sid, "action": action, **fields}
        )
        assert response.status_code == 200, response.text
        return next(row for row in response.json()["sessions"] if row["session_id"] == sid)

    history = f"/api/chats/messages?session_id={sid}"
    original = client.get(history, headers=_HEADERS).json()["messages"]
    assert update("rename", title='  Penilaian Proyek  ')["title"] == 'Penilaian Proyek'
    assert update("pin")["pinned"]
    assert not update("unpin")["pinned"]
    assert update("archive")["archived"]
    active = client.get("/api/chats", headers=_HEADERS).json()["sessions"]
    assert len(active) == 1 and active[0]["is_main"]
    all_rows = client.get("/api/chats?include_archived=true", headers=_HEADERS).json()["sessions"]
    assert all_rows[1]["archived"] and all_rows[1]["title"] == 'Penilaian Proyek'
    stale_send = client.post(
        "/api/chat/send", headers=_HEADERS, json={"session_id": sid, "text": 'Diteruskan dari jendela lain'}
    )
    assert stale_send.status_code == 409
    media_dir = context.settings.media_dir
    before = list(media_dir.glob("*"))
    attachment = client.post(
        "/api/chat/send", headers=_HEADERS, data={"session_id": sid},
        files={"files": ("draft.txt", b"not sent", "text/plain")},
    )
    assert attachment.status_code == 409 and list(media_dir.glob("*")) == before
    assert client.get(history, headers=_HEADERS).json()["messages"] == original
    for action in ("pin", "rename", "archive"):
        body = {"session_id": sid, "action": action, "title": 'Operasi tidak valid'}
        assert client.post(path, headers=_HEADERS, json=body).status_code == 409
    assert not update("unarchive")["archived"]
    restored = client.get("/api/chats", headers=_HEADERS).json()["sessions"]
    assert restored == [*active, {**all_rows[1], "archived": False}]
    events = client.get("/api/activities", headers=_HEADERS).json()["activities"]
    session_events = [event for event in events if event["kind"] == "session"]
    assert len(session_events) == 5 and all(event["session_id"] == sid for event in session_events)


def test_archive_rejects_active_acp_and_compat_sessions(info_api):
    client, _ = info_api
    acp = client.post("/api/acp/sessions", headers=_HEADERS, json={"title": 'Pengembangan'})
    assert acp.status_code == 200
    reply = client.post(
        "/v1/chat/completions", headers=_HEADERS,
        json={"model": "muse", "messages": [{"role": "user", "content": 'Pengujian'}]},
    )
    assert reply.status_code == 200
    compat = client.get("/api/compat/status", headers=_HEADERS).json()["sessions"]
    for sid in [acp.json()["session"]["session_id"], compat[0]["session_id"]]:
        result = client.post(
            "/api/chats/action", headers=_HEADERS, json={"session_id": sid, "action": "archive"}
        )
        assert result.status_code == 409
        assert 'ACP atau API' in result.json()["detail"]


def test_chat_action_guards_and_unconfirmed_write(info_api, monkeypatch):
    client, context = info_api
    path = "/api/chats/action"
    sid = "mock-research"
    body = {"session_id": sid, "action": "archive"}
    assert client.post(path, json=body).status_code == 401
    for override, status in [
        ({"session_id": ""}, 400),
        ({"session_id": "unknown"}, 404),
        ({"action": "rename", "title": "  "}, 400),
        ({"action": "unarchive"}, 409),
        ({"action": "delete"}, 422),
    ]:
        assert client.post(path, headers=_HEADERS, json=body | override).status_code == status
    with monkeypatch.context() as patch:
        patch.setattr(context.router, "session_busy", lambda _sid: True)
        assert client.post(path, headers=_HEADERS, json=body).status_code == 409
    assert client.portal is not None
    binding = SessionBinding(
        conversation_key="qq:private:10",
        channel=ChannelType.QQ,
        chat_id="10",
        scope=ChatScope.PRIVATE,
        muse_session_id=sid,
    )
    client.portal.call(context.store.upsert_binding, binding)
    rename = {**body, "action": "rename", "title": 'Nama baru lintas platform'}
    assert client.post(path, headers=_HEADERS, json=rename).status_code == 200
    linked = client.portal.call(context.store.get_binding, binding.conversation_key)
    assert linked.muse_session_title == rename["title"] and linked.muse_session_id == sid
    update = AsyncMock()
    monkeypatch.setattr(context.muse, "update_session", update)
    assert client.post(path, headers=_HEADERS, json=body).status_code == 409
    update.assert_not_awaited()
    response = client.post(path, headers=_HEADERS, json=body | {"action": "pin"})
    assert response.status_code == 502
    update.assert_awaited_once_with(sid, "pin", "")


def test_history_cursor_pages_from_search_hit_without_crossing_sessions(info_api):
    client, _ = info_api
    for sid in ("mock-research", None, "mock-research"):
        response = client.post(
            "/api/chat/send", json={"session_id": sid, "text": 'Halaman Sejarah Terbalik'}, headers=_HEADERS
        )
        assert response.status_code == 200
    path = "/api/chats/messages"
    params = {"session_id": "mock-research"}
    full = client.get(path, params=params, headers=_HEADERS).json()["messages"]
    newest = client.get(path, params={**params, "limit": 3}, headers=_HEADERS).json()["messages"]
    older = client.get(
        path, params={**params, "before_seq": newest[0]["seq"]}, headers=_HEADERS
    ).json()
    assert older["session_id"] == "mock-research"
    assert older["messages"] and older["messages"] + newest == full
    assert all(row["session_id"] == "mock-research" for row in full)
    hits = client.get(
        "/api/info/search", params={**params, "q": 'Halaman Sejarah Terbalik'}, headers=_HEADERS
    ).json()["hits"]
    hit = hits[-1]
    context = client.get(
        path, params={**params, "before_seq": hit["seq"] + 4, "limit": 7}, headers=_HEADERS
    )
    assert any(
        row["seq"] == hit["seq"] and row["text"] == hit["snippet"]
        for row in context.json()["messages"]
    )
    assert client.get(path, params={"before_seq": 1}, headers=_HEADERS).json() == {
        "session_id": None,
        "messages": [],
    }


def test_info_api_validates_query_text_and_limits_before_calling_muse(info_api, monkeypatch):
    client, context = info_api
    search = AsyncMock(side_effect=AssertionError("Invalid search reached the gateway"))
    monkeypatch.setattr(context.muse, "search_messages", search)
    for params in ({}, {"q": " \t\u3000 "}):
        response = client.get("/api/info/search", params=params, headers=_HEADERS)
        assert response.status_code == 400
        assert response.json() == {"detail": 'Silakan masukkan kata kunci pencarian.'}
    for endpoint, upper in (("mail", 50), ("activity", 50), ("files", 100), ("search", 50)):
        for limit in (0, upper + 1):
            response = client.get(
                f"/api/info/{endpoint}", params={"q": "release", "limit": limit}, headers=_HEADERS
            )
            assert response.status_code == 422, (endpoint, limit, response.text)
    search.assert_not_awaited()


def test_info_upload_files_endpoint_uploads_and_lists_workspace_files(info_api):
    client, _context = info_api

    bad_ct = client.post("/api/info/files/upload", json={"files": []}, headers=_HEADERS)
    assert bad_ct.status_code == 415

    empty = client.post(
        "/api/info/files/upload", files={"note": (None, "none")}, headers=_HEADERS
    )
    assert empty.status_code == 400

    response = client.post(
        "/api/info/files/upload",
        files=[
            ("files", ("report.pdf", b"%PDF-1.7\nupload test\n", "application/pdf")),
            ("files", ("notes.txt", b"hello muse workspace", "text/plain")),
        ],
        headers=_HEADERS,
    )
    assert response.status_code == 200, response.text
    uploaded = response.json()["files"]
    assert [item["filename"] for item in uploaded] == ["report.pdf", "notes.txt"]
    assert all(item["source_ref"].startswith("sandbox://workspace/user/files/") for item in uploaded)
    assert all(item["url"].startswith("/api/media/") for item in uploaded)

    download = client.get(uploaded[0]["url"], headers=_HEADERS)
    assert download.status_code == 200 and download.content == b"%PDF-1.7\nupload test\n"

    listed = client.get("/api/info/files", headers=_HEADERS)
    assert listed.status_code == 200
    listed_names = [item["filename"] for item in listed.json()["files"]]
    assert "report.pdf" in listed_names and "notes.txt" in listed_names


async def test_gateway_transient_502_closes_stale_socket_and_retries_once(settings, monkeypatch):
    from tests.test_muse import Wire

    wires: list[Wire] = []

    def open_wire(*_args, **_kwargs):
        w = Wire()
        w.responses["tasks.list"] = {"schedules": [{"id": "daily", "title": 'Berita Pagi', "enabled": True}]}
        wires.append(w)
        return w

    monkeypatch.setattr(sdk, "Gateway", open_wire)
    settings.cookies_file.parent.mkdir(parents=True, exist_ok=True)
    settings.cookies_file.write_text('{"hatch_sess": "token"}', encoding="utf-8")
    gateway = MuseGateway(settings)
    try:
        await gateway.connect()
        assert len(wires) == 1

        def stale_502(method, **kwargs):
            if method == "tasks.list":
                raise sdk.GatewayError(502, "upstream vm asleep")
            return wires[0].respond(method, **kwargs)

        wires[0].call_json.side_effect = stale_502
        tasks = await gateway.list_tasks()
        assert [t.task_id for t in tasks] == ["daily"]
        assert len(wires) == 2
        wires[0].close.assert_called_once()
        assert (await gateway.get_status()).connected is True

        def persistent_502(method, **kwargs):
            if method == "tasks.list":
                raise sdk.GatewayError(502, "still waking")
            return wires[-1].respond(method, **kwargs)

        wires[1].call_json.side_effect = persistent_502

        def open_failing_wire(*_args, **_kwargs):
            w = open_wire()
            w.call_json.side_effect = persistent_502
            return w

        monkeypatch.setattr(sdk, "Gateway", open_failing_wire)
        with pytest.raises(MuseGatewayError):
            await gateway.list_tasks()
        assert len(wires) == 3
        wires[1].close.assert_called_once()
        wires[2].close.assert_called_once()
        assert gateway._gateway is None
        assert gateway._status.connected is False
    finally:
        await gateway.close()
