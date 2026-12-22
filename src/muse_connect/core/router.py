"""Authorize inbound messages, route conversations, and deliver Muse replies."""

from __future__ import annotations

import asyncio
import re
from collections import OrderedDict, deque
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import datetime
from pathlib import Path
from time import monotonic
from typing import TYPE_CHECKING, Any
from weakref import WeakValueDictionary

from muse_connect import __version__
from muse_connect.channels.base import ChannelAdapter, ChannelRegistry
from muse_connect.config import Settings
from muse_connect.core.auto_approve import is_purchase, trusted_reason
from muse_connect.core.diagnostics import failure_fields
from muse_connect.core.formatter import (
    format_for_channel,
    split_telegram_markdown,
    telegram_approval_text,
)
from muse_connect.core.push import (
    PushConfigManager,
    make_route_id,
    normalize_push_route,
    parse_thread_id_from_conversation_key,
)
from muse_connect.i18n import t
from muse_connect.media.tts import TTSAuthError, TTSError
from muse_connect.models import (
    IM_CHANNELS,
    ApprovalRequest,
    Attachment,
    AttachmentKind,
    ChannelType,
    ChatScope,
    InboundMessage,
    MuseChoiceGroup,
    MuseMessage,
    MuseOverviewInfo,
    MuseReply,
    MuseSession,
    OutboundMessage,
    PollEventsResult,
    PushDeliveryItem,
    PushRoute,
    ReactionEvent,
    SessionBinding,
    VoiceMode,
    utc_now,
)
from muse_connect.muse.approvals import ApprovalMonitor, retry_delay
from muse_connect.muse.base import (
    MuseAuthError,
    MuseClient,
    MuseError,
    MuseGatewayError,
    interjection_scope,
)
from muse_connect.muse.followups import FollowupMessage, FollowupTarget, followup_target
from muse_connect.proxy import (
    ALL_PROXY_SCOPES,
    ProxyManager,
    ProxyRequiredError,
    ProxyValidationError,
    mask_proxy_url,
)
from muse_connect.store import StateStore

if TYPE_CHECKING:
    from muse_connect.core.settings_manager import RuntimeSettingsManager
    from muse_connect.media.stt import STTClient
    from muse_connect.media.tts import TTSClient

_PRIVATE_ADMIN_COMMANDS = {"/main", "/chats", "/thread", "/open", "/use"}
_ADMIN_COMMANDS = _PRIVATE_ADMIN_COMMANDS | {
    "/status",
    "/approve",
    "/proxy",
    "/sync",
    "/push",
    "/yolo",
    "/recall",
    "/kick",
}
_ADMIN_GROUP_COMMANDS = {"/push", "/recall", "/kick"}
_KNOWN_COMMANDS = _ADMIN_COMMANDS | {"/help", "/start", "/info", "/new", "/pick", "/voice"}
_GROUP_CONTEXT_CHANNELS = {ChannelType.QQ, ChannelType.QQ_BOT}
_GROUP_CONTEXT_MAX_CHATS = 200
_MENTION_TOKEN = re.compile(r"^<@!?([^<>\s]+)>$")
_CQ_AT_TOKEN = re.compile(r"^\[CQ:at,[^\]]*qq=(\d+)[^\]]*\]$")
_INFO_ALIASES = {
    "overview": "",
    "ringkasan": "",
    "account": "muse",
    "akun": "muse",
    "emails": "mail",
    "email": "mail",
    "surel": "mail",
    "sesi": "session",
    "percakapan": "session",
    "berkas": "files",
    "dokumen": "files",
    "file": "files",
    "tugas": "tasks",
    "task": "tasks",
    "tujuan": "goals",
    "sasaran": "goals",
    "goal": "goals",
    "konektor": "connectors",
    "connector": "connectors",
    "aktivitas": "activity",
    "cari": "search",
    "pencarian": "search",
    # Legacy Chinese aliases kept hidden for compatibility.
    "会话": "session",
    "文件": "files",
    "账号": "muse",
    "任务": "tasks",
    "目标": "goals",
    "邮件": "mail",
    "连接器": "connectors",
    "动态": "activity",
    "搜索": "search",
}
_INFO_ACCOUNT = {
    "status",
    "muse",
    "memory",
    "tasks",
    "goals",
    "mail",
    "connectors",
    "activity",
    "search",
    "approvals",
    "usage",
}
_INFO_PUBLIC_HINT = "session | files"
def _INFO_ADMIN_HINT() -> str:
    return t('m0281', arg0=_INFO_PUBLIC_HINT)
def _INFO_BUTTONS() -> tuple:
    return (
        ((t('m0800'), "status"), (t('m1086'), "account"), (t('m0355'), "tasks"), (t('m0828'), "goals")),
        ((t('m1116'), "emails"), (t('m0642'), "files"), (t('m0475'), "approvals"), (t('m0414'), "activity")),
    )
_AUDIO_KINDS = {AttachmentKind.VOICE, AttachmentKind.AUDIO}
_DECISIONS = dict.fromkeys(
    ("yes", "y", "ya", "iya", "setuju", "同意", "approve"), "approve"
) | dict.fromkeys(("no", "n", "tidak", "tolak", "menolak", "batal", "拒绝", "deny"), "deny")
_ON_WORDS = {"on", "aktif", "aktifkan", "hidup", "nyala"}
_OFF_WORDS = {"off", "nonaktif", "matikan", "mati"}
_VOICE_ALIASES = {"otomatis": "auto", "aktif": "on", "nonaktif": "off"}
_PUSH_ALIASES = {
    "tes": "test",
    "uji": "test",
    "disini": "here",
    "di-sini": "here",
    "lepas": "unbind",
    "aktif": "on",
    "nonaktif": "off",
}
def _APPROVAL_STATUS() -> dict[str, str]:
    return {
        "approved": t('m0520'),
        "denied": t('m0533'),
        "expired": t('m0559'),
        "pending": t('m0601'),
    }
_APPROVAL_REACTIONS = {"👍", "👌", "🔥", "🎉", "❤", "❤️"}
_REJECTION_REACTIONS = {"👎", "🤬", "😢", "💩"}
_APPROVAL_CARD_LIMIT = 200
def _THINKING() -> str:
    return t('m0138')
def _AUTH_ALERT() -> str:
    return t('m0092')
def _MUSE_FAILURE() -> str:
    return t('m0151')
def _PUSH_PREFIX() -> str:
    return t('m0214')
_LABEL_ESCAPES = str.maketrans({char: "\\" + char for char in "\\`*_[]~"})
def _PUSH_USAGE() -> str:
    return t('m0016')


def _outbound_chunks(text: str, channel: ChannelType) -> list[str]:
    if not text.strip():
        return []
    return format_for_channel(text, channel)


def _uptime_text(started_at: datetime) -> str:
    minutes, seconds = divmod(max(0, int((utc_now() - started_at).total_seconds())), 60)
    if minutes == 0:
        return t('m0285', arg0=seconds)
    hours, minutes = divmod(minutes, 60)
    days, hours = divmod(hours, 24)
    parts = [
        f"{value} {unit}"
        for value, unit in ((days, t('router.day_unit')), (hours, t('m0487')), (minutes, t('m0401')))
        if value
    ]
    return " ".join(parts[:2])


def _literal_label(value: str) -> str:
    """Protect literal names from Markdown parsing in channel message bodies."""
    return value.translate(_LABEL_ESCAPES)


def _voice_mode_label(mode: VoiceMode) -> str:
    return t(f"router.voice_{mode.value}")


def _info_list(label: str, rows: list[str]) -> str:
    if not rows:
        return t('m0671', arg0=label)
    return "\n".join([f"{label}:", *(f"{i}. {row}" for i, row in enumerate(rows, 1))])


def _muse_info_text(info: MuseOverviewInfo) -> str:
    return (
        t('m0155', arg0=info.identity or '—', arg1=info.vm_id or '—', arg2=info.session_count, arg3=info.unread_count, arg4=info.pending_approvals_count, arg5=info.active_voice or '—')
    )


class MessageRouter:
    def __init__(
        self,
        settings: Settings,
        muse: MuseClient,
        store: StateStore,
        channels: ChannelRegistry,
        *,
        stt: STTClient | None = None,
        tts: TTSClient | None = None,
        proxy_manager: ProxyManager | None = None,
        started_at: datetime | None = None,
        push_manager: PushConfigManager | None = None,
        settings_manager: RuntimeSettingsManager | None = None,
        wake_watcher: Callable[[], None] | None = None,
    ) -> None:
        self.settings = settings
        self.muse = muse
        self.store = store
        self.channels = channels
        self.stt = stt
        self.tts = tts
        self.push_manager = push_manager or PushConfigManager(settings)
        self.settings_manager = settings_manager
        self.config_store = store
        self.group_inbound: Callable[[InboundMessage], Awaitable[bool]] | None = None
        self.im_dispatch: Callable[[InboundMessage | ReactionEvent], Awaitable[bool]] | None = None
        self.owns_channel: Callable[[ChannelType], bool] = lambda _: True
        self.save_yolo: Callable[[bool], Awaitable[None]] | None = None
        self.wake_watcher = wake_watcher
        self.started_at = started_at if started_at is not None else utc_now()
        self._proxy_manager = proxy_manager or ProxyManager(settings)
        self._main_chat_lock = asyncio.Lock()
        self._main_requests = 0
        self._active_sessions: dict[str | None, int] = {}
        self._conversation_locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()
        self._session_lists: dict[str, list[MuseSession]] = {}
        self._session_list_seen: dict[str, float] = {}
        self._approval_messages: dict[tuple[ChannelType, str, str], str] = {}
        self._approval_requests: dict[str, ApprovalRequest] = {}
        self._deciding_approvals: set[str] = set()
        self._settled_approvals: dict[str, str] = {}
        self._notified_approvals: dict[str, None] = {}
        self._yolo_retries: dict[str, tuple[int, float]] = {}
        self.approval_monitor: ApprovalMonitor | None = None
        self._pick_seq = 0
        self._pick_tokens: dict[str, tuple[str, str, str, str]] = {}
        self._chat_choices: dict[str, list[str]] = {}
        self._group_context: OrderedDict[str, deque[tuple[str, str]]] = OrderedDict()

    def _allowlists(self, channel: ChannelType) -> tuple[set[str], set[str], set[str]]:
        if channel not in IM_CHANNELS:
            return set(), set(), set()
        prefix = channel.value
        return (
            getattr(self.settings, f"{prefix}_admins"),
            getattr(self.settings, f"{prefix}_users"),
            getattr(self.settings, f"{prefix}_groups"),
        )

    def _is_admin(self, channel: ChannelType, user_id: str) -> bool:
        return user_id in self._allowlists(channel)[0]

    def _conversation_key(self, message: InboundMessage) -> str:
        thread_id = message.thread_id if message.scope == ChatScope.GROUP else None
        return make_route_id(message.channel, message.scope, message.chat_id, thread_id)

    def _conversation_lock(self, key: str) -> asyncio.Lock:
        lock = self._conversation_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._conversation_locks[key] = lock
        return lock

    _SESSION_CACHE_LIMIT = 32
    _SESSION_CACHE_TTL = 3600.0

    def _remember_sessions(self, key: str, sessions: list[MuseSession]) -> None:
        now = monotonic()
        self._session_list_seen[key] = now
        self._session_lists[key] = sessions
        cutoff = now - self._SESSION_CACHE_TTL
        expired = [k for k, seen in self._session_list_seen.items() if seen < cutoff]
        for stale in expired:
            self._session_list_seen.pop(stale, None)
            self._session_lists.pop(stale, None)
        while len(self._session_lists) > self._SESSION_CACHE_LIMIT:
            oldest = min(self._session_list_seen, key=self._session_list_seen.__getitem__)
            self._session_list_seen.pop(oldest, None)
            self._session_lists.pop(oldest, None)

    def _cached_sessions(self, key: str) -> list[MuseSession] | None:
        seen = self._session_list_seen.get(key)
        if seen is None or monotonic() - seen > self._SESSION_CACHE_TTL:
            self._session_list_seen.pop(key, None)
            self._session_lists.pop(key, None)
            return None
        return self._session_lists.get(key)

    @staticmethod
    async def _react(adapter: ChannelAdapter, message: InboundMessage, emoji: str) -> None:
        if not adapter.supports_reactions:
            return
        with suppress(Exception):
            await adapter.set_reaction(
                message.chat_id, message.message_id, emoji, scope=message.scope
            )

    def _group_trigger_config(self, channel: ChannelType) -> tuple[str, tuple[str, ...], int]:
        if channel == ChannelType.QQ:
            return (
                self.settings.qq_group_trigger_mode,
                self.settings.qq_group_keywords,
                self.settings.qq_group_context_messages,
            )
        if channel == ChannelType.QQ_BOT:
            return (
                self.settings.qq_bot_group_trigger_mode,
                self.settings.qq_bot_group_keywords,
                self.settings.qq_bot_group_context_messages,
            )
        return ("mention_or_keyword", (), 0)

    def _group_triggered(self, channel: ChannelType, text: str) -> bool:
        mode, keywords, _ = self._group_trigger_config(channel)
        if mode.strip().lower() == "all":
            return True
        if not text:
            return False
        lowered = text.casefold()
        return any(keyword.casefold() in lowered for keyword in keywords)

    def _remember_group_context(self, key: str, message: InboundMessage) -> None:
        limit = max(0, int(self._group_trigger_config(message.channel)[2]))
        if limit <= 0:
            return
        snippet = message.text.strip()
        if not snippet and message.attachments:
            snippet = " ".join(t('m0235', arg0=a.filename) for a in message.attachments[:3])
        if not snippet:
            return
        sender = (message.user_name or message.user_id or t('m0864')).strip()
        buf = self._group_context.get(key)
        if buf is None or buf.maxlen != limit:
            buf = deque(buf or (), maxlen=limit)
            self._group_context[key] = buf
        else:
            self._group_context.move_to_end(key)
        buf.append((sender, snippet[:300]))
        while len(self._group_context) > _GROUP_CONTEXT_MAX_CHATS:
            self._group_context.popitem(last=False)

    def _drain_group_context(self, key: str) -> str:
        buf = self._group_context.pop(key, None)
        if not buf:
            return ""
        return "\n".join(f"{sender}: {content}" for sender, content in buf)

    async def handle_inbound(self, message: InboundMessage) -> None:
        admins, users, groups = self._allowlists(message.channel)
        is_admin = message.user_id in admins
        is_group = message.scope == ChatScope.GROUP
        text = message.text.strip()
        command, argument = "", ""
        if text.startswith("/"):
            words = text.split(maxsplit=1)
            candidate = words[0].partition("@")[0].lower()
            if (
                not is_group
                or message.channel not in _GROUP_CONTEXT_CHANNELS
                or message.mentioned_bot
                or candidate in _KNOWN_COMMANDS
            ):
                command = candidate
                argument = words[1] if len(words) > 1 else ""

        ambient_group = (
            is_group
            and message.channel in _GROUP_CONTEXT_CHANNELS
            and message.chat_id in groups
            and not message.mentioned_bot
            and not command
        )
        group_triggered = ambient_group and self._group_triggered(message.channel, text)

        # An administrator can subscribe or moderate a group without allowing conversation in it.
        allowed = (command in _ADMIN_GROUP_COMMANDS and is_admin) or (
            message.chat_id in groups
            and (message.mentioned_bot or bool(command) or group_triggered)
            if is_group
            else message.user_id in users
        )
        key = self._conversation_key(message)
        adapter = self.channels.get(message.channel)
        # Group bindings can accept a prefix or all messages, even without an @mention.
        if adapter and (text or message.attachments) and self.group_inbound:
            if await self.group_inbound(message):
                return
        if ambient_group and not group_triggered:
            self._remember_group_context(key, message)
            return
        if not allowed:
            await self.store.record_activity(
                level="warn",
                kind="channel",
                title=t('m0530'),
                detail=key,
                channel=message.channel.value,
            )
            return
        if adapter is None or not (
            text or message.attachments or message.reply_to_text.strip() or message.is_voice_input
        ):
            return
        if self.im_dispatch and await self.im_dispatch(message):
            return
        # A callback's message_id refers to our own keyboard card, not a user message.
        react = (
            adapter.supports_reactions
            and bool(message.message_id)
            and "callback_query" not in message.raw
        )
        if react:
            await self._react(adapter, message, "👀")
        success = False
        try:
            success = await self._route_message(adapter, message, key, is_admin, command, argument)
        except MuseAuthError as exc:
            await self.handle_auth_error(str(exc))
            await self._say(adapter, message, _AUTH_ALERT())
        except (MuseError, ProxyRequiredError) as exc:
            proxy_error = exc if isinstance(exc, ProxyRequiredError) else exc.__cause__
            if isinstance(proxy_error, ProxyRequiredError):
                await self._record_proxy_block(proxy_error, message.channel)
                await self._say(adapter, message, str(proxy_error))
            else:
                await self.store.record_activity(
                    level="error",
                    kind="message",
                    title=t('m0149'),
                    channel=message.channel.value,
                    metadata={"code": "MUSE_REQUEST_FAILED", **failure_fields(exc)},
                )
                await self._say(adapter, message, _MUSE_FAILURE())
        except asyncio.CancelledError:
            react = False
            raise
        finally:
            if react:
                await self._react(adapter, message, "👍" if success else "😢")

    async def _route_message(
        self,
        adapter: ChannelAdapter,
        message: InboundMessage,
        key: str,
        is_admin: bool,
        command: str,
        argument: str,
    ) -> bool:
        is_group = message.scope == ChatScope.GROUP
        if command in _ADMIN_COMMANDS and (
            not is_admin or (is_group and command in _PRIVATE_ADMIN_COMMANDS)
        ):
            if not is_admin and command in ("/recall", "/kick"):
                await self.store.record_activity(
                    level="warn",
                    kind="moderation",
                    title=t('m0534'),
                    detail=f"{command} ({message.chat_id})",
                    channel=message.channel.value,
                    metadata={
                        "action": command.lstrip("/"),
                        "group_id": message.chat_id,
                        "operator": message.user_id,
                    },
                )
            await self._say(
                adapter,
                message,
                t('m0773') if not is_admin else t('m0958'),
            )
            return False

        # A turn holding the conversation lock may be waiting for this very approval.
        if command == "/approve":
            return await self._approve(adapter, message, argument)
        if command == "/proxy":
            response, ok = await self._proxy_command(argument, message.channel)
            return await self._say(adapter, message, response) and ok
        if command == "/status":
            return await self._say(adapter, message, await self._status_reply())
        if command == "/push":
            return await self._push_command(adapter, message, key, argument)
        if command == "/recall":
            return await self._recall_command(adapter, message, argument)
        if command == "/kick":
            return await self._kick_command(adapter, message, argument)
        if command == "/yolo":
            response, ok = await self._yolo_command(argument, message.channel)
            return await self._say(adapter, message, response) and ok
        if command == "/sync":
            if message.channel != ChannelType.TELEGRAM:
                await self._say(adapter, message, t('m0952'))
                return False
            result = await adapter.sync_commands()
            detail = result["detail"]
            scopes = result["scopes"]
            if is_group:
                # Group feedback should not list the IDs of private admin chats.
                if not result["ok"]:
                    detail = t('m0184')
                scopes = list(
                    dict.fromkeys(t('m0855') if s.startswith("admin:") else s for s in scopes)
                )
            if scopes:
                detail += t('m0006', arg0=', '.join(scopes))
            return await self._say(adapter, message, detail) and bool(
                result["ok"] and result["synced"]
            )

        lock = self._conversation_lock(key)
        prepared = None
        if (
            self.settings.muse_interject_enabled
            and lock.locked()
            and not command
            and "callback_query" not in message.raw
        ):
            current = await self.store.get_binding(key)
            if current is not None and (
                (is_admin and not is_group) or not await self._needs_side_chat(current)
            ):
                prepared = await self._prepare_inbound(adapter, message)
                if prepared is None:
                    return False
                text, attachments = prepared
                if await self._interject_muse(
                    text, current.muse_session_id, attachments or None, message.channel, key
                ):
                    return True

        async with lock:
            binding = await self.store.get_binding(key)
            if command == "/info":
                words = argument.split(maxsplit=1)
                subcommand = words[0].casefold() if words else ""
                value = words[1].strip() if len(words) > 1 else ""
                subcommand = _INFO_ALIASES.get(subcommand, subcommand)
                admin_private = is_admin and not is_group
                if subcommand in _INFO_ACCOUNT and not admin_private:
                    await self._say(adapter, message, t('m0772'))
                    return False
                response = await self._info_reply(
                    message, binding, admin_private, subcommand, value
                )
                buttons = None
                if not subcommand and admin_private and message.channel == ChannelType.TELEGRAM:
                    buttons = [
                        [{"text": title, "callback_data": f"info:{name}"} for title, name in row]
                        for row in _INFO_BUTTONS()
                    ]
                return await self._say(adapter, message, response, buttons=buttons)

            new_binding = binding is None
            if binding is None:
                binding = SessionBinding(
                    conversation_key=key,
                    channel=message.channel,
                    chat_id=message.chat_id,
                    scope=message.scope,
                    voice_mode=self.settings.tts_default_mode,
                )
            if command == "/new":
                session = await self._new_side_chat(binding, argument)
                return await self._say(adapter, message, t('m0515', arg0=_literal_label(session.title)))
            if (is_group or not is_admin) and await self._needs_side_chat(binding):
                label = t('m0868') if is_group else t('m0836')
                title = f"{message.channel.value} {label} {message.chat_id}"
                if is_group and message.thread_id:
                    title += t('m0009', arg0=message.thread_id)
                await self._new_side_chat(binding, title)
            elif new_binding:
                await self.store.upsert_binding(binding)

            if command == "/pick":
                picked, base_text, is_token = self._resolve_pick(key, argument)
                if picked is None:
                    await self._say(
                        adapter, message, t('m0910')
                    )
                    return False
                if (
                    is_token
                    and message.channel == ChannelType.TELEGRAM
                    and "callback_query" in message.raw
                    and message.message_id
                ):
                    settled = t('m0277', arg0=base_text, arg1=picked) if base_text else t('m0313', arg0=picked)
                    await self._edit(
                        adapter,
                        message.chat_id,
                        message.message_id,
                        settled,
                        message.scope,
                        buttons=[],
                    )
                synthetic = message.model_copy(
                    update={
                        "text": picked,
                        "message_id": "" if "callback_query" in message.raw else message.message_id,
                        "reply_to_message_id": None,
                        "reply_to_text": "",
                        "reply_to_sender": "",
                    }
                )
                return await self._relay(adapter, synthetic, binding)

            if command:
                return await self._handle_command(
                    adapter, message, binding, is_admin, command, argument
                )
            return await self._relay(adapter, message, binding, prepared=prepared)

    async def _needs_side_chat(self, binding: SessionBinding) -> bool:
        if binding.muse_session_id is None:
            return True
        if binding.scope == ChatScope.GROUP:
            return False
        # A former admin may still be linked to an externally selected chat.
        return (
            await self.store.get_kv(self._admin_link_key(binding, binding.muse_session_id))
            is not None
        )

    @staticmethod
    def _admin_link_key(binding: SessionBinding, session_id: str) -> str:
        return f"router:admin_link:{binding.conversation_key}:{session_id}"

    async def _bind(self, binding: SessionBinding, session: MuseSession) -> None:
        binding.muse_session_id = session.session_id
        binding.muse_session_title = session.title
        await self.store.upsert_binding(binding)

    def session_busy(self, session_id: str) -> bool:
        return session_id in self._active_sessions

    async def sync_console_session(self, session: MuseSession) -> None:
        # Preserve the slot numbers already shown by /chats, including archived slots.
        for snapshot in self._session_lists.values():
            for index, previous in enumerate(snapshot):
                if previous.session_id == session.session_id:
                    snapshot[index] = session
        if session.archived or not session.session_id:
            return
        for binding in await self.store.list_bindings():
            if binding.muse_session_id != session.session_id or binding.muse_session_title == session.title:
                continue
            key = binding.conversation_key
            async with self._conversation_lock(key):
                # The IM user may have switched conversations or voice mode while we waited.
                current = await self.store.get_binding(key)
                if current and current.muse_session_id == session.session_id:
                    await self._bind(current, session)

    async def _new_side_chat(self, binding: SessionBinding, title: str) -> MuseSession:
        session = await self.muse.create_session(title)
        if not session.session_id:
            raise MuseGatewayError("Muse did not return a side chat ID")
        await self._bind(binding, session)
        return session

    async def _handle_command(
        self,
        adapter: ChannelAdapter,
        message: InboundMessage,
        binding: SessionBinding,
        is_admin: bool,
        command: str,
        argument: str,
    ) -> bool:
        telegram = message.channel == ChannelType.TELEGRAM
        buttons = None
        ok = True
        match command:
            case "/help" | "/start":
                lines = [
                    t('m0011'),
                    t('m0012'),
                ]
                if is_admin:
                    lines.append(t('m0019'))
                    lines.append(t('m0024'))
                    lines.append(t('m0015'))
                    lines.append(t('m0017'))
                    if message.channel in _GROUP_CONTEXT_CHANNELS:
                        member_hint = t('m0607') if message.channel == ChannelType.QQ else t('m0606')
                        lines.append(t('m0018'))
                        lines.append(t('m0013', arg0=member_hint))
                    if telegram:
                        lines.append(t('m0433'))
                    if message.scope == ChatScope.PRIVATE:
                        switch = t('m0023') if telegram else t('m0022')
                        lines.append(t('m0014', arg0=switch))
                lines.extend(
                    (
                        t('m0583', arg0=_literal_label(binding.muse_session_title)),
                        t('m0918', arg0=_voice_mode_label(binding.voice_mode)),
                    )
                )
                response = "\n".join(lines)
            case "/main":
                await self._bind(binding, MuseSession(is_main=True))
                response = t('m0513')
            case "/chats":
                sessions = await self.muse.list_sessions()
                self._remember_sessions(binding.conversation_key, sessions)
                response = (
                    "\n".join(
                        f"{index}. {_literal_label(session.title)}"
                        + (
                            f" [{_literal_label(session.session_id)}]"
                            if session.session_id is not None
                            else t('m0010')
                        )
                        for index, session in enumerate(sessions, 1)
                    )
                    or t('m0672')
                )
                if telegram:
                    recent = sorted(
                        sessions, key=lambda session: session.updated_at_ms, reverse=True
                    )
                    options = [{"text": t('m0010'), "callback_data": "thread:main"}]
                    options.extend(
                        [
                            {"text": session.title, "callback_data": f"thread:{session.session_id}"}
                            for session in recent
                            if session.session_id
                            and not session.archived
                            and len(f"thread:{session.session_id}".encode()) <= 64
                        ][:6]
                    )
                    buttons = [options[i : i + 2] for i in range(0, len(options), 2)]
            case "/thread" | "/open" | "/use":
                response, ok = await self._open_session(binding, argument, by_id=command == "/use")
            case "/voice":
                if argument:
                    try:
                        binding.voice_mode = VoiceMode(_VOICE_ALIASES.get(argument.lower(), argument.lower()))
                    except ValueError:
                        await self._say(adapter, message, t('m0813'))
                        return False
                    await self.store.upsert_binding(binding)
                response = t('m0918', arg0=binding.voice_mode.value)
                if telegram:
                    labels = {VoiceMode.AUTO: t('m0872'), VoiceMode.ON: t('m0571'), VoiceMode.OFF: t('m0389')}
                    buttons = [
                        [
                            {
                                "text": f"✓ {label}" if mode == binding.voice_mode else label,
                                "callback_data": f"voice:{mode.value}",
                            }
                            for mode, label in labels.items()
                        ]
                    ]
            case _:
                response = t('m0704')
                ok = False
        return await self._say(adapter, message, response, buttons=buttons) and ok

    async def _push_command(
        self, adapter: ChannelAdapter, message: InboundMessage, route_id: str, argument: str
    ) -> bool:
        words = argument.split(maxsplit=1)
        subcommand = _PUSH_ALIASES.get(words[0].lower(), words[0].lower()) if words else "status"
        value = words[1] if len(words) > 1 else ""
        manager = self.push_manager
        if subcommand == "status" and not value:
            bindings = await self.store.list_bindings()
            config = manager.config
            subscribed = any(route.route_id == route_id and route.enabled for route in config.routes)
            targets = manager.resolve_targets(self.channels, known_bindings=bindings)
            buttons = None
            if message.channel == ChannelType.TELEGRAM:
                buttons = [
                    [
                        {
                            "text": t('m0390') if config.enabled else t('m0574'),
                            "callback_data": "push:off" if config.enabled else "push:on",
                        },
                        {
                            "text": t('m0424') if subscribed else t('m0893'),
                            "callback_data": "push:unbind" if subscribed else "push:here",
                        },
                        {"text": t('m0421'), "callback_data": "push:test"},
                    ]
                ]
            response = (
                t('m0101', arg0=t('m0522') if config.enabled else t('m0509'), arg1=config.forward_mode, arg2=', '.join(config.channels) or t('m0713'), arg3=len(targets), arg4=t('m0558') if subscribed else t('m0710'))
            )
            if message.channel != ChannelType.TELEGRAM:
                response += f"\n{_PUSH_USAGE()}"
            return await self._say(adapter, message, response, buttons=buttons)

        try:
            if subcommand == "test":
                result = await self.send_proactive_manual(
                    value or t('m0856'),
                    include_prefix=manager.config.include_source_prefix,
                )
                summary = t('m0786', arg0=result['sent_count'], arg1=result['failed_count'])
                errors = [
                    str(item.get("error") or "").strip()
                    for item in result.get("deliveries", [])
                    if not item.get("ok") and item.get("error")
                ]
                if errors:
                    summary += t('m0004') + "; ".join(errors[:2])
                return await self._say(adapter, message, summary) and result["ok"]
            if subcommand in ("on", "off") and not value:
                config = await manager.update(self.config_store, {"enabled": subcommand == "on"})
                response = t('router.push_enabled_state', arg0=t('m0571') if config.enabled else t('m0389'))
            elif subcommand == "here":
                route, created = await manager.add_route(
                    self.config_store,
                    PushRoute(
                        route_id=route_id,
                        channel=message.channel,
                        scope=message.scope,
                        chat_id=message.chat_id,
                        thread_id=parse_thread_id_from_conversation_key(route_id),
                        label=value,
                    ),
                )
                label = f": {route.label}" if route.label else ""
                response = t('m0308', arg0=t('m0558') if created else t('m0547'), arg1=label)
            elif subcommand == "unbind" and not value:
                if not await manager.remove_route(self.config_store, route_id):
                    return await self._say(adapter, message, t('m0598'))
                response = t('m0518')
            elif subcommand == "mode" and value.lower() in ("all", "proactive", "semua", "proaktif"):
                mode = "all_unhandled" if value.lower() in ("all", "semua") else "proactive_only"
                await manager.update(self.config_store, {"forward_mode": mode})
                response = t('m1095', arg0=mode)
            else:
                await self._say(adapter, message, t('m0811', arg0=_PUSH_USAGE()))
                return False
        except ValueError as exc:
            await self._say(adapter, message, str(exc))
            return False

        await self.store.record_activity(
            kind="push", title=t('m0548'), detail=response, channel=message.channel.value
        )
        return await self._say(adapter, message, response)

    @staticmethod
    def _mentioned_member_ids(message: InboundMessage) -> list[str]:
        raw = message.raw if isinstance(message.raw, dict) else {}
        if message.channel == ChannelType.QQ:
            from muse_connect.channels.onebot_v11 import extract_at_targets

            return extract_at_targets(raw)
        data = raw.get("d") if isinstance(raw.get("d"), dict) else {}
        mentions = data.get("mentions")
        if not isinstance(mentions, list):
            return []
        ids: list[str] = []
        for entry in mentions:
            if not isinstance(entry, dict):
                continue
            if entry.get("is_you") is True or entry.get("bot") is True:
                continue
            member_id = entry.get("member_openid") or entry.get("id")
            if isinstance(member_id, str) and member_id.strip():
                ids.append(member_id.strip())
        return list(dict.fromkeys(ids))

    async def _recall_command(
        self, adapter: ChannelAdapter, message: InboundMessage, argument: str
    ) -> bool:
        arg = argument.strip()
        is_group = message.scope == ChatScope.GROUP
        if is_group:
            target_group = message.chat_id
            if arg.lower() == "recent":
                recent = [
                    item
                    for item in adapter.recent_group_messages(target_group, limit=10)
                    if item.get("message_id") and item.get("message_id") != message.message_id
                ][-5:]
                if not recent:
                    await self._say(adapter, message, t('m0594'))
                    return True
                lines = [t('m0596')]
                for idx, item in enumerate(reversed(recent), 1):
                    preview = (item.get("text") or t('m0227')).replace("\n", " ")[:40]
                    if item.get("is_bot"):
                        tag = t('m0309', arg0=item.get('user_name') or t('router.bot_label'))
                    else:
                        sender = item.get("user_name") or item.get("user_id") or t('m0864')
                        uid = item.get("user_id") or ""
                        tag = f"{sender} / {uid}" if uid and uid != sender else sender
                    lines.append(f"{idx}. {item['message_id']} [{tag}]: {preview}")
                return await self._say(adapter, message, "\n".join(lines))
            if arg.lower() == "last":
                recent = [
                    item
                    for item in adapter.recent_group_messages(target_group, limit=10)
                    if item.get("message_id") and item.get("message_id") != message.message_id
                ]
                target_msg = recent[-1]["message_id"] if recent else ""
                if not target_msg:
                    await self._say(
                        adapter,
                        message,
                        t('m0696'),
                    )
                    return False
            elif arg:
                target_msg = arg.split()[0]
            elif message.reply_to_message_id:
                target_msg = message.reply_to_message_id
            else:
                await self._say(
                    adapter,
                    message,
                    t('m0812'),
                )
                return False
        else:
            parts = arg.split()
            if len(parts) < 2:
                group_label = t('m0863') if message.channel == ChannelType.QQ else "group_openid"
                await self._say(adapter, message, t('m0839', arg0=group_label))
                return False
            target_group, target_msg = parts[0], parts[1]

        result = await adapter.recall_message(target_group, target_msg, scope=ChatScope.GROUP)
        ok = bool(result.get("ok"))
        detail = str(result.get("detail") or (t('m0541') if ok else t('m0634')))
        meta: dict[str, Any] = {
            "action": "recall",
            "group_id": target_group,
            "message_id": target_msg,
            "operator": message.user_id,
        }
        for key in ("code", "err_code", "http_status", "trace_id"):
            if result.get(key) is not None and result.get(key) != "":
                meta[key] = result[key]
        await self.store.record_activity(
            level="success" if ok else "error",
            kind="moderation",
            title=t('m0543') if ok else t('m0637'),
            detail=f"{target_group} / {target_msg}: {detail}",
            channel=message.channel.value,
            metadata=meta,
        )
        reply = t('m0540', arg0=target_msg) if ok else t('m0636', arg0=detail)
        return await self._say(adapter, message, reply) and ok

    async def _kick_command(
        self, adapter: ChannelAdapter, message: InboundMessage, argument: str
    ) -> bool:
        arg = argument.strip()
        is_group = message.scope == ChatScope.GROUP
        member_ids: list[str] = []
        if is_group:
            target_group = message.chat_id
            tokens = [tok for tok in re.split(r"[\s,，]+", arg) if tok] if arg else []
            for token in tokens:
                if matched := (_MENTION_TOKEN.fullmatch(token) or _CQ_AT_TOKEN.fullmatch(token)):
                    member_ids.append(matched.group(1))
                elif not token.startswith("@"):
                    member_ids.append(token)
            member_ids.extend(self._mentioned_member_ids(message))
            if not member_ids and message.reply_to_message_id:
                referenced = adapter.lookup_group_message(target_group, message.reply_to_message_id)
                if referenced and not referenced.get("is_bot") and referenced.get("user_id"):
                    member_ids.append(str(referenced["user_id"]))
            if not member_ids:
                id_label = t('m0607') if message.channel == ChannelType.QQ else "member_openid"
                await self._say(
                    adapter,
                    message,
                    t('m0809', arg0=id_label),
                )
                return False
        else:
            tokens = [tok for tok in re.split(r"[\s,，]+", arg) if tok] if arg else []
            if len(tokens) < 2:
                if message.channel == ChannelType.QQ:
                    usage = t('m0838')
                else:
                    usage = t('m0837')
                await self._say(adapter, message, usage)
                return False
            target_group = tokens[0]
            for token in tokens[1:]:
                matched = _MENTION_TOKEN.fullmatch(token) or _CQ_AT_TOKEN.fullmatch(token)
                member_ids.append(matched.group(1) if matched else token)

        unique_members = list(dict.fromkeys(mid.strip() for mid in member_ids if mid.strip()))
        admins, _, _ = self._allowlists(message.channel)
        protected = [mid for mid in unique_members if mid == message.user_id or mid in admins]
        if protected:
            await self._say(adapter, message, t('m0331'))
            return False

        result = await adapter.remove_group_members(target_group, unique_members)
        ok = bool(result.get("ok"))
        detail = str(result.get("detail") or (t('m0555') if ok else t('m0840')))
        meta: dict[str, Any] = {
            "action": "kick",
            "group_id": target_group,
            "member_ids": unique_members,
            "removed": result.get("removed", []),
            "failed": result.get("failed", []),
            "operator": message.user_id,
        }
        for key in ("code", "err_code", "http_status", "trace_id"):
            if result.get(key) is not None and result.get(key) != "":
                meta[key] = result[key]
        await self.store.record_activity(
            level="success" if ok else "error",
            kind="moderation",
            title=t('m0555') if ok else t('m0840'),
            detail=t('m0279', arg0=target_group, arg1=len(unique_members), arg2=detail),
            channel=message.channel.value,
            metadata=meta,
        )
        reply = detail if ok else t('m0842', arg0=detail)
        return await self._say(adapter, message, reply) and ok

    async def _info_reply(
        self,
        message: InboundMessage,
        binding: SessionBinding | None,
        admin_private: bool,
        subcommand: str,
        value: str,
    ) -> str:
        def usage() -> str:
            return t('m0807', arg0=_INFO_ADMIN_HINT() if admin_private else _INFO_PUBLIC_HINT)

        if subcommand in ("", "session", "files"):
            # A read-only query leaves new chats unbound and hides old admin bindings
            # until normal routing gives the caller a dedicated side chat.
            if binding is not None and not admin_private:
                if not (binding.muse_session_id or "").strip() or await self._needs_side_chat(
                    binding
                ):
                    binding = None
            title = (
                _literal_label(binding.muse_session_title)
                if binding
                else ("Main Chat" if admin_private else t('m0708'))
            )
            voice_mode = binding.voice_mode if binding else self.settings.tts_default_mode
            session_id = binding.muse_session_id if binding else None
            if subcommand == "session":
                identifier = _literal_label(session_id) if session_id else (t('m0010') if admin_private else "—")
                updated = binding.updated_at.isoformat(timespec="seconds") if binding else "—"
                scope = t('m0868') if message.scope == ChatScope.GROUP else t('m0836')
                is_admin = self._is_admin(message.channel, message.user_id)
                return (
                    t('m0799', arg0=message.channel.value, arg1=scope, arg2=t('m0853') if is_admin else t('m0604'), arg3=title, arg4=identifier, arg5=_voice_mode_label(voice_mode), arg6=updated)
                )
            if subcommand == "files":
                if not admin_private and session_id is None:
                    return t('m0597')
                files = await self.muse.list_session_files(session_id)
                return _info_list(t('m0375'), [_literal_label(file.filename) for file in files])

            summary = t('m0162', arg0=__version__, arg1=title, arg2=_voice_mode_label(voice_mode))
            if not admin_private:
                return f"{summary}\n{usage()}"

            muse_info = await self.muse.get_overview_info()
            proxy = self._proxy_manager.summary()
            proxy_mode = t('m0340') if proxy.proxy_only else (t('m0522') if proxy.enabled else t('m0830'))
            online = ", ".join(
                status.channel.value
                for status in self.channels.statuses()
                if status.enabled and status.connected
            )
            hint = "" if message.channel == ChannelType.TELEGRAM else f"\n{usage()}"
            return (
                t('m0278', arg0=summary, arg1=_uptime_text(self.started_at), arg2=online or t('m0653'), arg3=proxy_mode, arg4=_muse_info_text(muse_info), arg5=hint)
            )

        match subcommand:
            case "status":
                return await self._status_reply()
            case "muse":
                return _muse_info_text(await self.muse.get_overview_info())
            case "memory":
                return t('m0164')
            case "usage":
                return t('m0163')
            case "approvals":
                approvals = (
                    await self.approval_monitor.read(self.muse)
                    if self.approval_monitor
                    else await self.muse.list_pending_approvals()
                )
                return _info_list(t('m0602'), [f"{a.title} · {a.approval_id}" for a in approvals])
            case "tasks":
                rows = []
                for task in await self.muse.list_tasks():
                    state = t('m0546') if task.paused else (t('m0522') if task.enabled else t('m0509'))
                    fields = (task.title, state, task.schedule, task.next_run_at)
                    rows.append(" · ".join(filter(None, fields)))
                return _info_list(t('m0355'), rows)
            case "goals":
                goals = await self.muse.list_goals()
                return _info_list(
                    t('m0828'),
                    [" · ".join(filter(None, (g.title, g.status, g.summary))) for g in goals],
                )
            case "mail":
                mail = await self.muse.get_mail_info()
                if not mail.available:
                    return mail.note or t('m0099')
                rows = [
                    " · ".join(
                        filter(
                            None,
                            (
                                thread.subject,
                                thread.sender,
                                t('m0711') if thread.unread else "",
                                thread.snippet,
                            ),
                        )
                    )
                    for thread in mail.threads
                ]
                inbox = f"Muse Mail: {mail.address}" if mail.address else "Muse Mail"
                return f"{inbox}\n{_info_list(t('m1116'), rows)}"
            case "connectors":
                connected_only = value.casefold() not in ("all", "semua")
                connectors = await self.muse.list_connectors(connected_only=connected_only)
                states = {"connected": t('m0560'), "disconnected": t('m0708')}
                return _info_list(
                    t('m0562') if connected_only else t('m1111'),
                    [f"{item.name} · {states.get(item.state, item.state)}" for item in connectors],
                )
            case "activity":
                activities = await self.muse.list_cloud_activity()
                return _info_list(
                    t('m0338'),
                    [
                        " · ".join(filter(None, (a.title, a.status, a.detail, a.created_at)))
                        for a in activities
                    ],
                )
            case "search":
                if not value:
                    return t('m0808')
                hits = await self.muse.search_messages(value)
                return _info_list(
                    t('m0633'),
                    [
                        f"{_literal_label(h.session_title or h.session_id or 'Main Chat')} · {h.snippet}"
                        for h in hits
                    ],
                )
            case _:
                return usage()

    async def _status_reply(self) -> str:
        gateway = await self.muse.get_status()
        proxy = self._proxy_manager.summary()
        mode = t('m0340') if proxy.proxy_only else (t('m0522') if proxy.enabled else t('m0830'))
        online = ", ".join(
            status.channel.value
            for status in self.channels.statuses()
            if status.enabled and status.connected
        )
        tts_status = t('m0715')
        if self.tts is not None:
            provider = self.tts.provider_name()
            voice = self.tts.effective_voice()
            tts_status = " · ".join(filter(None, ("" if provider == "edge" else provider, voice)))
        return (
            t('m0146', arg0=t('m0560') if gateway.connected else t('m0708'), arg1=t('router.verified') if gateway.authenticated else t('router.pending_verification'), arg2=gateway.vm_id or '—', arg3=online or t('m0653'), arg4=t('m0563') if self.stt is not None and self.stt.is_configured() else t('m0715'), arg5=tts_status or t('m0715'), arg6=mode)
        )

    async def _proxy_command(self, argument: str, channel: ChannelType) -> tuple[str, bool]:
        parts = argument.lower().split()
        if len(parts) == 2 and parts[0] in ("only", "hanya"):
            parts[0] = "only"
            if parts[1] in _ON_WORDS:
                parts[1] = "on"
            elif parts[1] in _OFF_WORDS:
                parts[1] = "off"
        if parts:
            if parts not in (["only", "on"], ["only", "off"]):
                return t('m0810'), False
            try:
                view = await self._proxy_manager.set_proxy_only(self.config_store, parts[1] == "on")
            except ProxyValidationError as exc:
                return str(exc), False
            await self.store.record_activity(
                kind="network",
                title=t('m0512'),
                detail=t('m0342', arg0=t('m0571') if view.proxy_only else t('m0389')),
                channel=channel.value,
            )

        summary = self._proxy_manager.summary()
        lines = [
            t('m0353', arg0=t('m0571') if summary.enabled else t('m0389')),
            t('m0342', arg0=t('m0571') if summary.proxy_only else t('m0389')),
            t('m0387', arg0=summary.default_proxy_masked or t('m0715')),
            t('m0732', arg0=t('m1101') if summary.source == 'runtime' else t('m0802')),
        ]
        targets = {
            "muse": "https://muse.ai/",
            "telegram": "https://api.telegram.org/",
            "stt": self.settings.stt_api_base_url.strip(),
            "tts": "https://speech.platform.bing.com",
        }
        for scope in ALL_PROXY_SCOPES:
            try:
                proxy = self._proxy_manager.resolve(scope, target_url=targets.get(scope))
            except (ProxyRequiredError, ProxyValidationError):
                route = t('m0535')
            else:
                route = t('m0344', arg0=mask_proxy_url(proxy)) if proxy else t('m0830')
            lines.append(f"{scope}: {route}")
        return "\n".join(lines), True

    async def _record_proxy_block(self, error: ProxyRequiredError, channel: ChannelType) -> None:
        await self.store.record_activity(
            level="warn",
            kind="network",
            title=t('m0536'),
            detail=str(error),
            channel=channel.value,
        )

    async def _open_session(
        self, binding: SessionBinding, argument: str, *, by_id: bool = False
    ) -> tuple[str, bool]:
        if not argument:
            command = t('m0023') if by_id else t('m0021')
            return t('m0815', arg0=command), False
        numeric = not by_id and argument.isascii() and argument.isdecimal() and len(argument) < 10
        sessions = self._cached_sessions(binding.conversation_key) if numeric else None
        if sessions is None:
            sessions = await self.muse.list_sessions()
        index = int(argument) if numeric else 0
        session = (
            sessions[index - 1]
            if 1 <= index <= len(sessions)
            else next((s for s in sessions if s.session_id == argument), None)
        )
        if session is None or session.archived:
            return t('m0701'), False
        if session.session_id is not None:
            await self.store.set_kv(self._admin_link_key(binding, session.session_id), "1")
        await self._bind(binding, session)
        return t('m0514', arg0=_literal_label(session.title)), True

    async def _approve(
        self, adapter: ChannelAdapter, message: InboundMessage, argument: str
    ) -> bool:
        parts = argument.split()
        if len(parts) != 2:
            await self._say(adapter, message, t('m0806'))
            return False
        approval_id, choice = parts
        callback = message if "callback_query" in message.raw else None
        result = await self._resolve_approval(
            approval_id,
            _DECISIONS.get(choice.lower(), choice),
            channel=message.channel,
            source=callback,
        )
        if result is None:
            if callback is None:
                await self._say(adapter, message, t('m0760'))
            return False
        approval, edited = result
        ok = approval.status in ("approved", "denied")
        if edited:
            return ok
        return await self._say(adapter, message, self._approval_result(approval)) and ok

    async def _typing_and_progress(
        self, adapter: ChannelAdapter, message: InboundMessage
    ) -> str | None:
        if not adapter.supports_typing_heartbeat:
            with suppress(Exception):
                await adapter.send_typing(
                    message.chat_id, message.scope, thread_id=message.thread_id
                )
        try:
            return await adapter.send_progress(
                message.chat_id,
                _THINKING(),
                scope=message.scope,
                reply_to_message_id=message.message_id or None,
                thread_id=message.thread_id,
            )
        except Exception:
            return None

    async def _prepare_inbound(
        self, adapter: ChannelAdapter, message: InboundMessage
    ) -> tuple[str, list[Attachment]] | None:
        text = message.text
        attachments = message.attachments
        voice = [a for a in attachments if a.kind in _AUDIO_KINDS]
        if message.is_voice_input and not voice:
            voice = [a for a in attachments if a.mime_type.startswith("audio/")]
        if voice or message.is_voice_input:
            if self.stt is None or not self.stt.is_configured():
                await self._say(
                    adapter,
                    message,
                    t('m0922'),
                )
                return None
            try:
                transcripts = [
                    await self.stt.transcribe(Path(a.local_path)) for a in voice if a.local_path
                ]
                transcript = "\n".join(part.strip() for part in transcripts if part.strip())
                if not transcript:
                    raise ValueError("No audio transcript")
            except ProxyRequiredError:
                raise
            except Exception:
                await self.store.record_activity(
                    level="warn", kind="media", title=t('m0919'), channel=message.channel.value
                )
                await self._say(adapter, message, t('m0921'))
                return None
            text = "\n".join(part for part in (text.strip(), t('m0230', arg0=transcript)) if part)
            attachments = [a for a in attachments if a not in voice]
        if quoted := message.reply_to_text.strip():
            sender = message.reply_to_sender.strip() or t('m0417')
            text = t('m0226', arg0=sender, arg1=quoted[:500], arg2=text)
        if not text.strip() and not attachments:
            return None
        if message.scope == ChatScope.GROUP:
            context = self._drain_group_context(self._conversation_key(message))
            if context:
                sender = (message.user_name or message.user_id or t('m0864')).strip()
                current = f"{sender}: {text.strip()}" if text.strip() else t('m0306', arg0=sender)
                text = t('m0228', arg0=context, arg1=current)
        return text, attachments

    async def _relay(
        self,
        adapter: ChannelAdapter,
        message: InboundMessage,
        binding: SessionBinding,
        *,
        prepared: tuple[str, list[Attachment]] | None = None,
    ) -> bool:
        if prepared is None:
            prepared = await self._prepare_inbound(adapter, message)
            if prepared is None:
                return False
        text, attachments = prepared
        progress_id = await self._typing_and_progress(adapter, message)
        last_edit = float("-inf")
        last_detail = ""
        pending_detail = ""
        flush_task: asyncio.Task[None] | None = None
        min_edit_interval = 0.8

        async def _apply_progress(detail: str) -> None:
            nonlocal last_edit, last_detail
            if not progress_id or not detail or detail == last_detail:
                return
            last_edit, last_detail = monotonic(), detail
            chunks = _outbound_chunks(f"{_THINKING()}\n{detail}", message.channel)
            if chunks:
                await self._edit(adapter, message.chat_id, progress_id, chunks[0], message.scope)

        async def _flush_later(delay: float) -> None:
            nonlocal flush_task
            try:
                await asyncio.sleep(delay)
                if pending_detail and pending_detail != last_detail:
                    await _apply_progress(pending_detail)
            except asyncio.CancelledError:
                return
            finally:
                if flush_task is asyncio.current_task():
                    flush_task = None

        async def on_progress(detail: str) -> None:
            nonlocal pending_detail, flush_task
            detail = detail.strip()
            if not progress_id or not detail or detail == last_detail:
                return
            pending_detail = detail
            elapsed = monotonic() - last_edit
            if elapsed >= min_edit_interval:
                if flush_task is not None:
                    flush_task.cancel()
                    with suppress(asyncio.CancelledError):
                        await flush_task
                    flush_task = None
                await _apply_progress(detail)
            elif flush_task is None:
                flush_task = asyncio.create_task(_flush_later(min_edit_interval - elapsed))

        try:
            try:
                reply = await self._send_to_muse(
                    text,
                    binding.muse_session_id,
                    attachments or None,
                    message.channel,
                    on_progress,
                    message=message,
                    origin=binding.conversation_key,
                )
            finally:
                if flush_task is not None:
                    flush_task.cancel()
                    with suppress(asyncio.CancelledError):
                        await flush_task
        except (Exception, asyncio.CancelledError):
            if progress_id:
                with suppress(Exception):
                    await adapter.delete_message(message.chat_id, progress_id)
            raise

        messages = []
        if adapter.split_assistant_messages:
            messages = sorted(
                (
                    item for item in [*reply.messages, *reply.commentary_messages]
                    if item.role == "assistant"
                ),
                key=lambda item: item.seq,
            )
        last_index = next(
            (i for i in reversed(range(len(messages))) if not messages[i].is_commentary), None
        )
        if last_index is None:
            last_answer = MuseMessage(
                text=reply.text, attachments=reply.attachments, choices=reply.choices
            )
            messages.append(last_answer)
        else:
            # Retain reply-level output for clients that don't attach it to a specific bubble.
            last_answer = messages[last_index].model_copy()
            attachments_in_messages = [file for item in messages for file in item.attachments]
            last_answer.attachments = [
                *last_answer.attachments,
                *(file for file in reply.attachments if file not in attachments_in_messages),
            ]
            if not any(item.choices for item in messages if not item.is_commentary):
                last_answer.choices = reply.choices
            messages[last_index] = last_answer

        ok = not reply.timed_out
        if (
            self.tts is not None
            and reply.text.strip()
            and (
                binding.voice_mode == VoiceMode.ON
                or (binding.voice_mode == VoiceMode.AUTO and message.is_voice_input)
            )
        ):
            fmt = "ogg" if message.channel == ChannelType.TELEGRAM else "mp3"
            try:
                path = await self.tts.synthesize(reply.text, self.settings.media_dir, fmt=fmt)
                last_answer.attachments.append(
                    Attachment(
                        kind=AttachmentKind.VOICE,
                        filename=path.name,
                        local_path=str(path),
                        mime_type={".ogg": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac"}.get(
                            path.suffix.lower(), "audio/mpeg"
                        ),
                    )
                )
            except ProxyRequiredError as exc:
                await self._record_proxy_block(exc, message.channel)
                last_answer.text += t('m0001', arg0=exc)
                ok = False
            except TTSAuthError as exc:
                await self.store.record_activity(
                    level="error",
                    kind="media",
                    title=t('m0182'),
                    detail=str(exc),
                    channel=message.channel.value,
                    metadata={"provider": exc.provider, "status_code": exc.status_code},
                )
                last_answer.text += t('m0001', arg0=exc)
                ok = False
            except TTSError as exc:
                await self.store.record_activity(
                    level="warn",
                    kind="media",
                    title=t('m0912'),
                    detail=str(exc),
                    channel=message.channel.value,
                    metadata={"provider": exc.provider, "status_code": exc.status_code},
                )
            except Exception:
                await self.store.record_activity(
                    level="warn", kind="media", title=t('m0912'), channel=message.channel.value
                )
        if not last_answer.text.strip() and not last_answer.attachments and not last_answer.choices:
            last_answer.text = (
                t('m0110') if reply.timed_out else t('m0128')
            )
        for item in messages:
            reply_text, choice_buttons = self._format_choices_for_channel(
                message.channel,
                binding.conversation_key,
                item.text,
                None if item.is_commentary else item.choices,
            )
            try:
                if not await self._say(
                    adapter,
                    message,
                    reply_text,
                    attachments=item.attachments,
                    progress_id=progress_id,
                    buttons=choice_buttons,
                ):
                    return False
            except Exception as exc:
                if message.channel != ChannelType.DINGTALK:
                    await self.store.record_activity(
                        level="error",
                        kind="channel",
                        title=t('m0791'),
                        channel=message.channel.value,
                        session_id=binding.muse_session_id,
                        metadata={"code": "DELIVERY_FAILED", **failure_fields(exc)},
                    )
                    raise
                await self._report_reply_failure(message.channel, item, exc)
                ok = False
            progress_id = None
        return ok

    def _format_choices_for_channel(
        self,
        channel: ChannelType,
        conversation_key: str,
        text: str,
        choices: list[MuseChoiceGroup] | None,
    ) -> tuple[str, list[list[dict[str, str]]] | None]:
        options: list[str] = []
        for group in choices or []:
            if group.selected:
                continue
            for item in group.options:
                cleaned = item.strip()
                if cleaned and cleaned not in options:
                    options.append(cleaned)
        if not options:
            return text, None

        self._chat_choices.pop(conversation_key, None)
        self._chat_choices[conversation_key] = options
        if len(self._chat_choices) > _APPROVAL_CARD_LIMIT:
            self._chat_choices.pop(next(iter(self._chat_choices)))

        base_text = text.strip() or t('m1027')
        if channel == ChannelType.TELEGRAM:
            self._pick_seq += 1
            batch_id = f"b{self._pick_seq}"
            buttons: list[list[dict[str, str]]] = []
            for idx, option in enumerate(options, 1):
                token = f"{batch_id}_{idx}"
                self._pick_tokens[token] = (conversation_key, batch_id, option, base_text)
                if len(self._pick_tokens) > _APPROVAL_CARD_LIMIT * 2:
                    self._pick_tokens.pop(next(iter(self._pick_tokens)))
                buttons.append([{"text": option, "callback_data": f"pick:{token}"}])
            return base_text, buttons

        numbered = "\n".join(f"{idx}. {option}" for idx, option in enumerate(options, 1))
        suffix = t('m0429', arg0=numbered)
        return f"{base_text}\n\n{suffix}", None

    def _resolve_pick(self, conversation_key: str, argument: str) -> tuple[str | None, str, bool]:
        raw = argument.strip()
        if not raw:
            return None, "", False
        entry = self._pick_tokens.get(raw)
        if entry is not None:
            owner_key, batch_id, option, base_text = entry
            if owner_key != conversation_key:
                return None, "", True
            for token in [k for k, v in self._pick_tokens.items() if v[1] == batch_id]:
                self._pick_tokens.pop(token, None)
            return option, base_text, True
        if raw.isascii() and raw.isdecimal():
            index = int(raw)
            options = self._chat_choices.get(conversation_key) or []
            if 1 <= index <= len(options):
                return options[index - 1], "", False
        return None, "", False

    @staticmethod
    async def _edit(
        adapter: ChannelAdapter,
        chat_id: str,
        progress_id: str,
        text: str,
        scope: ChatScope,
        *,
        buttons: list[list[dict[str, str]]] | None = None,
    ) -> bool:
        try:
            if buttons is not None:
                return await adapter.edit_progress(
                    chat_id, progress_id, text, scope=scope, buttons=buttons
                )
            return await adapter.edit_progress(chat_id, progress_id, text, scope=scope)
        except Exception:
            return False

    async def _say(
        self,
        adapter: ChannelAdapter,
        message: InboundMessage,
        text: str,
        *,
        attachments: list[Attachment] | None = None,
        progress_id: str | None = None,
        buttons: list[list[dict[str, str]]] | None = None,
    ) -> bool:
        try:
            await self._deliver(
                adapter,
                message.chat_id,
                text,
                attachments,
                scope=message.scope,
                thread_id=message.thread_id,
                reply_to=message.message_id or None,
                progress_id=progress_id,
                buttons=buttons,
            )
        except Exception as exc:
            proxy_error = exc if isinstance(exc, ProxyRequiredError) else exc.__cause__
            if not isinstance(proxy_error, ProxyRequiredError):
                raise
            await self._record_proxy_block(proxy_error, message.channel)
            return False
        return True

    async def _deliver(
        self,
        adapter: ChannelAdapter,
        chat_id: str,
        text: str,
        attachments: list[Attachment] | None = None,
        *,
        scope: ChatScope = ChatScope.PRIVATE,
        thread_id: str | None = None,
        reply_to: str | None = None,
        progress_id: str | None = None,
        buttons: list[list[dict[str, str]]] | None = None,
    ) -> None:
        chunks = _outbound_chunks(text, adapter.channel_type)
        if progress_id:
            if (
                not attachments
                and chunks
                and await self._edit(
                    adapter,
                    chat_id,
                    progress_id,
                    chunks[0],
                    scope,
                    buttons=buttons if len(chunks) == 1 else None,
                )
            ):
                chunks = chunks[1:]
            else:
                with suppress(Exception):
                    await adapter.delete_message(chat_id, progress_id)
        if not chunks and attachments:
            chunks = [""]
        for index, chunk in enumerate(chunks):
            await adapter.send(
                OutboundMessage(
                    channel=adapter.channel_type,
                    chat_id=chat_id,
                    scope=scope,
                    thread_id=thread_id,
                    text=chunk,
                    attachments=(attachments or []) if index == 0 else [],
                    buttons=(buttons or []) if index == len(chunks) - 1 else [],
                    reply_to_message_id=reply_to,
                )
            )

    @staticmethod
    async def _typing_heartbeat(adapter: ChannelAdapter, message: InboundMessage) -> None:
        while True:
            with suppress(Exception):
                await adapter.send_chat_action(
                    message.chat_id, "typing", scope=message.scope, thread_id=message.thread_id
                )
            await asyncio.sleep(4.0)

    async def _send_to_muse(
        self,
        text: str,
        session_id: str | None,
        attachments: list[Attachment] | None,
        channel: ChannelType,
        on_progress: Callable[[str], Awaitable[None]] | None = None,
        *,
        message: InboundMessage | None = None,
        origin: str | None = None,
    ) -> MuseReply:
        async def send_and_attribute() -> MuseReply:
            target = None
            if origin and channel in (ChannelType.DINGTALK, ChannelType.TELEGRAM):
                target = FollowupTarget(origin, links_only=channel == ChannelType.TELEGRAM)
            direct = followup_target.set(target)
            try:
                with interjection_scope(origin):
                    reply = await self.muse.send_message(
                        text, session_id=session_id, attachments=attachments, on_progress=on_progress
                    )
            finally:
                followup_target.reset(direct)
            seqs = {
                item.seq
                for item in [*reply.messages, *reply.commentary_messages]
                if item.role == "assistant" and item.seq > 0
            }
            if session_id is None and reply.last_seq:
                seqs.add(reply.last_seq)
            prefix = "main" if session_id is None else f"session:{session_id}"
            for seq in sorted(seqs):
                await self.store.mark_event_handled(
                    f"{prefix}:seq:{seq}", origin_channel=channel.value
                )
            return reply

        started = monotonic()
        heartbeat = None
        adapter = self.channels.get(channel)
        if (
            message is not None
            and adapter is not None
            and adapter.supports_typing_heartbeat
        ):
            heartbeat = asyncio.create_task(self._typing_heartbeat(adapter, message))
        self._active_sessions[session_id] = self._active_sessions.get(session_id, 0) + 1
        if session_id is None:
            self._main_requests += 1
        try:
            if session_id is None:
                async with self._main_chat_lock:
                    reply = await send_and_attribute()
            else:
                reply = await send_and_attribute()
        finally:
            if session_id is None:
                self._main_requests -= 1
            if remaining := self._active_sessions[session_id] - 1:
                self._active_sessions[session_id] = remaining
            else:
                del self._active_sessions[session_id]
            if heartbeat is not None:
                heartbeat.cancel()
                with suppress(asyncio.CancelledError):
                    await heartbeat
        await self.store.record_activity(
            level="warn" if reply.timed_out else "success",
            kind="message",
            title=t('m0108') if reply.timed_out else t('m0117'),
            channel=channel.value,
            session_id=session_id,
            metadata={
                "last_seq": reply.last_seq,
                "duration_ms": round((monotonic() - started) * 1000),
                "code": "MUSE_REPLY_TIMEOUT" if reply.timed_out else "MUSE_REPLY_OK",
            },
        )
        return reply

    async def poll_main_for_watcher(self, after_seq: int) -> list[MuseMessage]:
        return (await self.poll_session_for_watcher(None, after_seq, include_quoted=False)).messages

    async def poll_session_for_watcher(
        self, session_id: str | None, after_seq: int, *, include_quoted: bool = True
    ) -> PollEventsResult:
        # Hold Main Chat reads until the router has attributed every reply sequence.
        # The watcher can still poll approvals during an outstanding chat request.
        if session_id is None:
            if self._main_requests:
                return PollEventsResult(messages=[], safe_cursor=after_seq)
            async with self._main_chat_lock:
                return await self.muse.poll_session_events(
                    None, after_seq, include_quoted=include_quoted
                )
        if self._active_sessions.get(session_id, 0):
            return PollEventsResult(messages=[], safe_cursor=after_seq)
        result = await self.muse.poll_session_events(
            session_id, after_seq, include_quoted=include_quoted
        )
        # A turn can start while the side-chat poll awaits the gateway response.
        if self._active_sessions.get(session_id, 0):
            return PollEventsResult(messages=[], safe_cursor=after_seq)
        return result

    async def _interject_muse(
        self,
        text: str,
        session_id: str | None,
        attachments: list[Attachment] | None,
        channel: ChannelType,
        origin: str,
    ) -> bool:
        if not self.settings.muse_interject_enabled:
            return False
        with interjection_scope(origin):
            if not await self.muse.interject(text, session_id=session_id, attachments=attachments):
                return False
        await self.store.record_activity(
            level="success",
            kind="message",
            title=t('m0539'),
            channel=channel.value,
            session_id=session_id,
        )
        return True

    async def send_from_web(
        self,
        text: str,
        *,
        session_id: str | None = None,
        attachments: list[Attachment] | None = None,
        interject: bool = False,
    ) -> MuseReply:
        session_id = session_id or None
        origin = ChannelType.WEB.value if interject else None
        if origin and await self._interject_muse(
            text, session_id, attachments, ChannelType.WEB, origin
        ):
            return MuseReply(session_id=session_id, interjected=True)
        return await self._send_to_muse(text, session_id, attachments, ChannelType.WEB, origin=origin)

    async def decide_approval(
        self, approval_id: str, decision: str, *, channel: ChannelType
    ) -> ApprovalRequest:
        approval = await self.muse.decide_approval(approval_id, decision)
        if approval.status != "pending":
            if self.approval_monitor:
                self.approval_monitor.resolved(approval_id)
            self._settled_approvals[approval_id] = approval.status
            if len(self._settled_approvals) > _APPROVAL_CARD_LIMIT:
                del self._settled_approvals[next(iter(self._settled_approvals))]
        await self.store.record_activity(
            kind="approval",
            title=t('m0538'),
            detail=approval.title,
            channel=channel.value,
            session_id=approval.session_id,
            metadata={"approval_id": approval.approval_id, "status": approval.status},
        )
        return approval

    @staticmethod
    def _approval_result(approval: ApprovalRequest) -> str:
        return t('m0476', arg0=approval.approval_id, arg1=_APPROVAL_STATUS()[approval.status])

    @staticmethod
    def _settled_card_text(approval: ApprovalRequest, status: str) -> str:
        body = split_telegram_markdown(telegram_approval_text(approval))[-1]
        return f"{body.rstrip()}\n\n**{_APPROVAL_STATUS()[status]}**"

    async def _resolve_approval(
        self,
        approval_id: str,
        decision: str,
        *,
        channel: ChannelType,
        source: InboundMessage | ReactionEvent | None,
    ) -> tuple[ApprovalRequest, bool] | None:
        if approval_id in self._deciding_approvals:
            return None
        source_key = (source.channel, source.chat_id, source.message_id) if source else None
        if source_key is not None:
            if approval_id in self._settled_approvals:
                return None  # A callback already queued before the keyboard was removed.
            if self._approval_messages.get(source_key, approval_id) != approval_id:
                return None
        self._deciding_approvals.add(approval_id)
        try:
            approval = await self.decide_approval(approval_id, decision, channel=channel)
            if approval.status == "pending":
                return approval, False
            cards = (
                {source_key: source.scope} if source is not None and source_key is not None else {}
            )
            for key, pending in tuple(self._approval_messages.items()):
                if pending == approval_id:
                    del self._approval_messages[key]
                    if key[0] == ChannelType.TELEGRAM:
                        cards.setdefault(key, ChatScope.PRIVATE)
            original = self._approval_requests.pop(approval_id, None)
            edited = False
            result = self._settled_card_text(original or approval, approval.status)
            for (card_channel, chat_id, msg_id), scope in cards.items():
                if adapter := self.channels.get(card_channel):
                    card_edited = await self._edit(
                        adapter, chat_id, msg_id, result, scope, buttons=[]
                    )
                    if (card_channel, chat_id, msg_id) == source_key:
                        edited = card_edited
            return approval, edited
        finally:
            self._deciding_approvals.discard(approval_id)

    @staticmethod
    def _reaction_choice(approval: ApprovalRequest | None, approve: bool) -> str:
        if approval:
            # Prefer a one-time approval; a reaction does not choose a standing permission.
            candidates = []
            for choice in approval.choices:
                kind = choice.id.partition(":")[0].partition("@")[0].casefold()
                if approve:
                    if choice.style != "danger" and kind in ("allow_once", "approve", "yes"):
                        return choice.id
                    if choice.style == "primary" and "always" not in kind:
                        candidates.append(choice.id)
                elif choice.style == "danger" or kind in ("deny", "reject", "no"):
                    return choice.id
            if candidates:
                return candidates[0]
        return "yes" if approve else "no"

    async def handle_reaction(self, reaction: ReactionEvent) -> None:
        adapter = self.channels.get(reaction.channel)
        if (
            not adapter
            or not adapter.supports_reactions
            or (reaction.channel == ChannelType.TELEGRAM and not self.settings.telegram_reaction_approvals)
            or not reaction.added_emojis
            or not self._is_admin(reaction.channel, reaction.user_id)
        ):
            return
        if self.im_dispatch and await self.im_dispatch(reaction):
            return
        key = (reaction.channel, reaction.chat_id, reaction.message_id)
        if not (approval_id := self._approval_messages.get(key)):
            return
        emojis = set(reaction.added_emojis)
        approve = bool(emojis & _APPROVAL_REACTIONS)
        if approve == bool(emojis & _REJECTION_REACTIONS):
            return  # No decision emoji, or conflicting decisions in the same update.

        decision = self._reaction_choice(self._approval_requests.get(approval_id), approve)
        try:
            result = await self._resolve_approval(
                approval_id, decision, channel=reaction.channel, source=reaction
            )
        except MuseAuthError as exc:
            await self.handle_auth_error(str(exc))
            return
        except (MuseError, ProxyRequiredError) as exc:
            proxy_error = exc if isinstance(exc, ProxyRequiredError) else exc.__cause__
            if isinstance(proxy_error, ProxyRequiredError):
                await self._record_proxy_block(proxy_error, reaction.channel)
                feedback = str(proxy_error)
            else:
                feedback = t('m0478')
        else:
            if result is None or result[1]:
                return
            feedback = self._approval_result(result[0])

        if adapter := self.channels.get(reaction.channel):
            with suppress(Exception):
                await self._deliver(
                    adapter,
                    reaction.chat_id,
                    feedback,
                    scope=reaction.scope,
                    thread_id=reaction.thread_id,
                    reply_to=reaction.message_id,
                )

    async def _notify_admins(
        self,
        deliver: Callable[[ChannelAdapter, str], Awaitable[object]],
    ) -> None:
        for adapter in self.channels.all():
            channel = adapter.channel_type
            if not self.owns_channel(channel):
                continue
            status = adapter.status()
            if not status.enabled or not status.connected:
                continue
            admins, _, _ = self._allowlists(channel)
            for chat_id in sorted(admins):
                if not self.owns_channel(channel):
                    break
                try:
                    await deliver(adapter, chat_id)
                except Exception as exc:
                    await self.store.record_activity(
                        level="warn",
                        kind="channel",
                        title=t('m1168'),
                        channel=channel.value,
                        metadata={"code": "DELIVERY_FAILED", **failure_fields(exc)},
                    )

    def _connected_adapter(self, channel: ChannelType) -> ChannelAdapter | None:
        if adapter := self.channels.get(channel):
            status = adapter.status()
            if status.enabled and status.connected:
                return adapter
        return None

    async def deliver_to_target(
        self,
        channel: ChannelType,
        scope: ChatScope,
        chat_id: str,
        text: str,
        attachments: list[Attachment] | None = None,
        *,
        thread_id: str | None = None,
    ) -> None:
        adapter = self._connected_adapter(channel)
        if adapter is None:
            raise ValueError(t('m0300', arg0=channel))
        await self._deliver(adapter, chat_id, text, attachments, scope=scope, thread_id=thread_id)

    async def _deliver_push(
        self,
        targets: list[dict[str, Any]],
        text: str,
        attachments: list[Attachment] | None = None,
        *,
        choices: list[MuseChoiceGroup] | None = None,
        manual: bool = False,
    ) -> dict[str, Any]:
        async def deliver(target: dict[str, Any]) -> PushDeliveryItem:
            error = None
            try:
                adapter = self._connected_adapter(target["channel"])
                if adapter is None:
                    raise ValueError(t('m0300', arg0=target['channel']))
                target_thread = target["thread_id"] if target["scope"] == ChatScope.GROUP else None
                target_key = make_route_id(
                    target["channel"], target["scope"], target["chat_id"], target_thread
                )
                delivery_text, choice_buttons = self._format_choices_for_channel(
                    target["channel"], target_key, text, choices
                )
                await self._deliver(
                    adapter,
                    target["chat_id"],
                    delivery_text,
                    attachments,
                    scope=target["scope"],
                    thread_id=target["thread_id"],
                    buttons=choice_buttons,
                )
            except Exception as exc:
                error = str(exc) or type(exc).__name__
            return PushDeliveryItem(**target, ok=error is None, error=error)

        eligible = [
            target
            for target in targets
            if manual or self.owns_channel(target["channel"])
        ]
        deliveries: list[PushDeliveryItem] = list(
            await asyncio.gather(*(deliver(target) for target in eligible))
        )
        sent = sum(item.ok for item in deliveries)
        failed = len(deliveries) - sent
        return {
            "ok": sent > 0 and failed == 0,
            "sent_count": sent,
            "failed_count": failed,
            "deliveries": [item.model_dump(mode="json") for item in deliveries],
        }

    async def _record_push(
        self,
        title: str,
        result: dict[str, Any],
        *,
        message: MuseMessage | None = None,
        binding: SessionBinding | None = None,
    ) -> None:
        sent, failed = result["sent_count"], result["failed_count"]
        detail = (
            t('m0517', arg0=sent, arg1=failed)
            if result["deliveries"]
            else t('m0698')
        )
        metadata = {"sent_count": sent, "failed_count": failed, "targets": result["deliveries"]}
        if message is not None:
            metadata.update(seq=message.seq, message_id=message.message_id)
            if message.text:
                preview = message.text[:200]
                detail = preview if result["ok"] else f"{detail} {preview}"
        session_id = message.session_id if message is not None else None
        await self.store.record_activity(
            level="info" if result["ok"] else "warn",
            kind="push",
            title=title,
            detail=detail,
            channel=binding.channel.value if binding else None,
            session_id=binding.muse_session_id if binding else session_id,
            metadata=metadata,
        )

    async def _report_reply_failure(
        self, channel: ChannelType, item: MuseMessage, exc: Exception
    ) -> None:
        # A transport timeout can follow a successful write. Never replay the bubble
        # (or expose its signed webhook URL); keep the other replies deliverable.
        await self.store.record_activity(
            level="error",
            kind="message",
            channel=channel.value,
            title=t('m1132')
            if channel == ChannelType.DINGTALK
            else t('m0185'),
            detail=t('m0956'),
            session_id=item.session_id,
            metadata={
                "seq": item.seq,
                "error": type(exc).__name__,
                "code": "DELIVERY_FAILED",
                **failure_fields(exc),
            },
        )

    async def deliver_followup(self, message: FollowupMessage) -> bool:
        """Deliver a continuation as a reply, never as a broadcast. False defers it."""
        binding = await self.store.get_binding(message.origin)
        if not binding or binding.muse_session_id != message.session_id:
            return True
        channel = binding.channel
        if not self.owns_channel(channel):
            return True
        admins, users, groups = self._allowlists(channel)
        if binding.scope == ChatScope.GROUP:
            allowed = binding.chat_id in groups
        else:
            allowed = binding.chat_id in users and (
                binding.chat_id in admins or not await self._needs_side_chat(binding)
            )
        if not allowed:
            return True
        adapter = self._connected_adapter(channel)
        lock = self._conversation_locks.get(binding.conversation_key)
        if not adapter or (lock and lock.locked()):
            return False
        text, buttons = self._format_choices_for_channel(
            channel, binding.conversation_key, message.text, message.choices
        )
        try:
            await self._deliver(
                adapter,
                binding.chat_id,
                text,
                message.attachments,
                scope=binding.scope,
                thread_id=parse_thread_id_from_conversation_key(binding.conversation_key),
                buttons=buttons,
            )
        except Exception as exc:
            await self._report_reply_failure(channel, message, exc)
            return True
        await self.store.record_activity(
            kind="message",
            title=t('m0516'),
            channel=channel.value,
            session_id=message.session_id,
            metadata={"seq": message.seq},
        )
        return True

    async def handle_proactive_message(self, message: MuseMessage) -> None:
        if not self.push_manager.config.enabled:
            return
        bindings = await self.store.list_bindings()
        config = self.push_manager.config
        if not config.enabled:
            return
        targets = self.push_manager.resolve_targets(self.channels, known_bindings=bindings)
        if not any(self.owns_channel(c) for c in IM_CHANNELS):
            return
        text = message.text
        if config.include_source_prefix and text:
            text = f"{_PUSH_PREFIX()}\n{text}"
        result = await self._deliver_push(
            targets, text, message.attachments, choices=message.choices
        )
        await self._record_push(t('m0102'), result, message=message)

    async def handle_bound_session_message(self, binding: SessionBinding, message: MuseMessage) -> None:
        config = self.push_manager.config
        if (
            not config.enabled
            or not self.owns_channel(binding.channel)
            or binding.channel.value not in config.channels
            or self._connected_adapter(binding.channel) is None
        ):
            return
        target = dict(
            channel=binding.channel,
            scope=binding.scope,
            chat_id=binding.chat_id,
            thread_id=parse_thread_id_from_conversation_key(binding.conversation_key),
            label=binding.muse_session_title,
            source="binding",
        )
        text = message.text
        if config.include_source_prefix and text:
            text = t('m0216', arg0=_literal_label(binding.muse_session_title), arg1=text)
        result = await self._deliver_push(
            [target], text, message.attachments, choices=message.choices
        )
        await self._record_push(t('m0111'), result, message=message, binding=binding)

    async def send_proactive_manual(
        self,
        text: str,
        *,
        channels: list[str] | None = None,
        route_ids: list[str] | None = None,
        include_prefix: bool = False,
        target: dict[str, Any] | None = None,
        known_bindings: list[SessionBinding] | None = None,
    ) -> dict[str, Any]:
        if not text.strip():
            raise ValueError(t('m1023'))
        if target is not None:
            fields = ("channel", "scope", "chat_id", "thread_id")
            destination = normalize_push_route(
                {key: target[key] for key in fields if key in target}
            )
            if self._connected_adapter(destination.channel) is None:
                raise ValueError(t('m0301', arg0=destination.channel.value))
            targets = [
                destination.model_dump(include={"channel", "scope", "chat_id", "thread_id"})
                | {"label": "", "source": "manual"}
            ]
        else:
            targets = self.push_manager.resolve_targets(
                self.channels,
                only_channels=channels,
                only_route_ids=route_ids,
                known_bindings=known_bindings
                if known_bindings is not None
                else await self.store.list_bindings(),
            )
        if not targets:
            raise ValueError(
                t('m0699')
            )
        if include_prefix:
            text = f"{_PUSH_PREFIX()}\n{text}"
        result = await self._deliver_push(targets, text, manual=True)
        await self._record_push(t('m0334'), result)
        return result

    async def _yolo_command(self, argument: str, channel: ChannelType) -> tuple[str, bool]:
        arg = argument.strip().lower()
        if arg in _ON_WORDS:
            arg = "on"
        elif arg in _OFF_WORDS:
            arg = "off"
        if arg in ("", "status"):
            state = t('m0528') if self.settings.muse_yolo_mode else t('m0509')
            return t('m0212', arg0=state), True
        if arg not in ("on", "off"):
            return t('m0814'), False
        enabled = arg == "on"
        if self.save_yolo is not None:
            await self.save_yolo(enabled)
        elif self.settings_manager is not None:
            await self.settings_manager.update(self.store, {"muse": {"yolo_mode": enabled}})
        else:
            self.settings.muse_yolo_mode = enabled
        if enabled and self.wake_watcher is not None:
            self.wake_watcher()
        await self.store.record_activity(
            kind="approval",
            title=t('m0504', arg0=t('m0571') if enabled else t('m0389')),
            channel=channel.value,
            metadata={"yolo_mode": enabled},
        )
        return (
            t('m0210')
            if enabled
            else t('m0209'),
            True,
        )

    @staticmethod
    def _yolo_choice(approval: ApprovalRequest) -> str | None:
        # Prefer allowing this request, so switching YOLO off still takes effect.
        allowed = {}
        for item in approval.choices:
            if item.style != "danger":
                kind = item.id.partition(":")[0].partition("@")[0].casefold()
                allowed.setdefault(kind, item.id)
        for kind in ("allow_once", "approve", "yes", "allow", "allow_session", "allow_always"):
            if kind in allowed:
                return allowed[kind]
        return "yes" if not approval.choices else None

    async def _auto_approve(self, approval: ApprovalRequest, reason: str = "yolo") -> None:
        aid = approval.approval_id
        failures, due = self._yolo_retries.get(aid, (0, 0))
        if aid in self._deciding_approvals or monotonic() < due:
            return
        decision = self._yolo_choice(approval)
        started = monotonic()
        result = None
        failure_code = "YOLO_UNCONFIRMED" if decision else "YOLO_NO_ALLOW"
        failure = {}
        if decision:
            try:
                result = await self._resolve_approval(
                    aid, decision, channel=ChannelType.WEB, source=None
                )
            except MuseAuthError as exc:
                await self.handle_auth_error(str(exc))
                return
            except (MuseError, ProxyRequiredError, TimeoutError) as exc:
                failure = failure_fields(exc)
                if failure.get("failure") == "timeout":
                    failure_code = "YOLO_SUBMIT_TIMEOUT"
                proxy_error = exc if isinstance(exc, ProxyRequiredError) else exc.__cause__
                if isinstance(proxy_error, ProxyRequiredError) and not failures:
                    await self._record_proxy_block(proxy_error, ChannelType.WEB)

        status = result[0].status if result else "unknown"
        meta = {
            "approval_id": aid,
            "yolo": True,
            "auto_approve_reason": reason,
            "status": status,
            "duration_ms": round((monotonic() - started) * 1000),
        }
        if status in ("approved", "denied", "expired"):
            self._yolo_retries.pop(aid, None)
            await self.store.record_activity(
                kind="approval",
                level="success" if status == "approved" else "warn",
                title={
                    "approved": t('m0211'),
                    "denied": t('m0129'),
                    "expired": t('m0115'),
                }[status],
                detail=approval.title,
                session_id=approval.session_id,
                metadata={**meta, "code": "YOLO_" + status.upper(), "failures": failures},
            )
            return

        # A timeout may follow a successful write. Only a fresh list AND a fresh
        # detail read showing the same pending ID can trigger another decision.
        failures += 1
        delay = retry_delay(failures)
        self._yolo_retries[aid] = (failures, monotonic() + delay)
        if len(self._yolo_retries) > _APPROVAL_CARD_LIMIT:
            self._yolo_retries.pop(next(iter(self._yolo_retries)))
        if failures & (failures - 1) == 0:
            await self.store.record_activity(
                level="warn",
                kind="approval",
                title=t('m0213') if decision else t('m0131'),
                detail=t('m0326'),
                session_id=approval.session_id,
                metadata={
                    **meta,
                    "code": failure_code,
                    **failure,
                    "failures": failures,
                    "retry_sec": delay,
                },
            )

    async def handle_approval_event(self, approval: ApprovalRequest) -> None:
        if approval.approval_id in self._settled_approvals:
            if self.approval_monitor:
                self.approval_monitor.resolved(approval.approval_id)
            return
        # Checkout/purchase cards always wait for the owner, even in YOLO.
        purchase = is_purchase(approval)
        if not purchase:
            if self.settings.muse_yolo_mode:
                await self._auto_approve(approval, "yolo")
                return
            reason = trusted_reason(
                approval,
                sites=self.settings.muse_auto_approve_trusted_sites,
                actions=self.settings.muse_auto_approve_trusted_actions,
                chats=self.settings.muse_auto_approve_trusted_chats,
            )
            if reason:
                await self._auto_approve(approval, f"trusted_{reason}")
                return

        self._yolo_retries.pop(approval.approval_id, None)

        if approval.approval_id in self._notified_approvals:
            return
        self._notified_approvals[approval.approval_id] = None
        if len(self._notified_approvals) > _APPROVAL_CARD_LIMIT:
            del self._notified_approvals[next(iter(self._notified_approvals))]

        async def send_card(adapter: ChannelAdapter, chat_id: str) -> None:
            if approval.approval_id in self._settled_approvals:
                return
            # Watcher approvals are private admin notifications, without an inbound topic.
            message_id = await adapter.send_approval(chat_id, approval, thread_id=None)
            if message_id is None:
                return
            if status := self._settled_approvals.get(approval.approval_id):
                # Another admin can decide while this copy is still being delivered.
                if adapter.channel_type == ChannelType.TELEGRAM:
                    await self._edit(
                        adapter,
                        chat_id,
                        message_id,
                        self._settled_card_text(approval, status),
                        ChatScope.PRIVATE,
                        buttons=[],
                    )
                return
            key = (adapter.channel_type, chat_id, message_id)
            evicted = self._approval_messages.pop(key, None)
            self._approval_messages[key] = approval.approval_id
            self._approval_requests[approval.approval_id] = approval
            if len(self._approval_messages) > _APPROVAL_CARD_LIMIT:
                evicted = self._approval_messages.pop(next(iter(self._approval_messages)))
            if evicted and evicted not in self._approval_messages.values():
                self._approval_requests.pop(evicted, None)

        await self._notify_admins(send_card)
        await self.store.record_activity(
            kind="approval",
            title=t('m0152'),
            detail=approval.title,
            session_id=approval.session_id,
            metadata={
                "approval_id": approval.approval_id,
                "held_reason": "purchase" if purchase else "untrusted",
            },
        )

    async def handle_auth_error(self, error_detail: str) -> None:
        await self._notify_admins(
            lambda adapter, chat_id: self._deliver(adapter, chat_id, _AUTH_ALERT())
        )
        await self.store.record_activity(
            level="error", kind="auth", title=_AUTH_ALERT(), detail=error_detail
        )
