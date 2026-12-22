"""Build a support report from approved event fields, never from raw logs or settings."""

from __future__ import annotations

import platform
import re
from collections import Counter
from importlib.metadata import PackageNotFoundError, version
from typing import TYPE_CHECKING, Any

from fastapi import HTTPException

from muse_connect import __version__
from muse_connect.i18n import all_variants, t
from muse_connect.models import ActivityEvent, ChannelType, utc_now
from muse_connect.muse.approvals import READ_TIMEOUT

if TYPE_CHECKING:
    from muse_connect.web.app import AppContext

MAX_EVENTS = 1000  # StateStore retention per account

# Even a title may contain a filename, upstream exception, or a user-supplied
# string. Unknown emitters get a generic label until explicitly reviewed here.


def _TITLES() -> set[str]:
    return {*all_variants('m0154'), 'Muse 读取审批超时', *all_variants('m0114'), 'Muse 审批服务暂不可用', *all_variants('m0116'), 'Muse 审批读取已恢复', *all_variants('m0139'), 'Muse 消息轮询失败', *all_variants('m0140'), 'Muse 消息轮询已恢复', *all_variants('m0112'), 'Muse 子对话轮询失败', *all_variants('m0113'), 'Muse 子对话轮询已恢复', *all_variants('m0211'), 'YOLO 模式已自动批准', *all_variants('m0213'), 'YOLO 正在等待审批确认', *all_variants('m0131'), 'Muse 未提供允许选项', *all_variants('m0129'), 'Muse 未允许此操作', *all_variants('m0115'), 'Muse 审批请求已过期', *all_variants('m0538'), '已提交审批决定', *all_variants('m0152'), 'Muse 请求审批', *all_variants('m0524'), '已开启 YOLO 自动审批模式', *all_variants('m0511'), '已关闭 YOLO 自动审批模式', *all_variants('m0117'), 'Muse 已回复', *all_variants('m0108'), 'Muse 回复超时', *all_variants('m0149'), 'Muse 请求失败', *all_variants('m0530'), '已忽略消息', *all_variants('m0539'), '已插话', *all_variants('m0516'), '已发送 Muse 后续回复', *all_variants('m0124'), 'Muse 新消息', *all_variants('m0102'), 'Muse 主动消息', *all_variants('m0111'), 'Muse 子对话主动消息', *all_variants('m0334'), '主动发送 IM 消息', *all_variants('m0548'), '已更新主动推送配置', *all_variants('m1168'), '频道通知发送失败', *all_variants('m0797'), '渠道启动失败', *all_variants('m1132'), '钉钉回复未确认送达', *all_variants('m0185'), 'Telegram 回复未确认送达', *all_variants('m0791'), '消息发送失败', *all_variants('m0915'), '语音合成测试失败', *all_variants('m0919'), '语音转写失败', *all_variants('m0182'), 'TTS 密钥无效或已失效', *all_variants('m0912'), '语音合成失败', *all_variants('m0512'), '已切换仅走代理模式', *all_variants('m0536'), '已拦截直连请求', *all_variants('m0550'), '已更新网络代理配置', *all_variants('m0531'), '已恢复环境变量代理默认配置', *all_variants('m0549'), '已更新系统设置', *all_variants('m0532'), '已恢复环境变量默认设置', *all_variants('m0095'), 'Muse Cookie 已更新', *all_variants('m0142'), 'Muse 登录已更新', *all_variants('m0505'), '已上传文件至 Muse 工作区', *all_variants('m0545'), '已新建侧边对话', *all_variants('m0486'), '对话已重命名', *all_variants('m0485'), '对话已置顶', *all_variants('m0519'), '已取消置顶', *all_variants('m0483'), '对话已归档', *all_variants('m0484'), '对话已恢复', *all_variants('m0626'), '控制台请求失败', *all_variants('m1173'), '额度读取失败'}


_KINDS = {
    "auth",
    "message",
    "session",
    "push",
    "approval",
    "media",
    "system",
    "network",
    "channel",
    "api",
}
_CODES = {
    "APPROVAL_READ_TIMEOUT",
    "APPROVAL_READ_FAILED",
    "APPROVAL_READ_RECOVERED",
    "YOLO_APPROVED",
    "YOLO_EXPIRED",
    "YOLO_DENIED",
    "YOLO_UNCONFIRMED",
    "YOLO_NO_ALLOW",
    "YOLO_SUBMIT_TIMEOUT",
    "WATCH_POLL_FAILED",
    "WATCH_POLL_RECOVERED",
    "WATCH_SIDE_FAILED",
    "WATCH_SIDE_RECOVERED",
    "MUSE_REPLY_TIMEOUT",
    "MUSE_REPLY_OK",
    "MUSE_REQUEST_FAILED",
    "DELIVERY_FAILED",
    "CHANNEL_START_FAILED",
    "QUOTA_FAILED",
    "APPROVAL_DECIDE_FAILED",
    "CHAT_SEND_FAILED",
    "HISTORY_FAILED",
    "INFO_FAILED",
    "SESSION_FAILED",
}
_COUNTS = (
    "duration_ms",
    "status_code",
    "failures",
    "retry_sec",
    "timeout_sec",
    "count",
    "sent_count",
    "failed_count",
    "input_tokens",
    "output_tokens",
    "seq",
    "last_seq",
)
_STATES = {"approved", "denied", "expired", "pending", "unknown"}
_FAILURES = {"proxy", "timeout", "connection"}
_PROVIDERS = {"edge", "openai", "cartesia", "elevenlabs", "custom"}


def _event(event: ActivityEvent, aliases: dict[str, dict[str, str]]) -> dict[str, Any]:
    kind = event.kind if event.kind in _KINDS else "other"
    title = event.title
    if title not in _TITLES() and not re.fullmatch(
        r"API · (openai|anthropic|responses) · (main|side|ephemeral)", title
    ):
        title = t('m0147') if kind == "auth" else t('m0391')
    row = {
        "id": event.id,
        "at": event.created_at.isoformat(),
        "level": event.level,
        "kind": kind,
        "title": title,
    }
    if event.channel in tuple(ChannelType):
        row["channel"] = event.channel
    meta = event.metadata
    for key in _COUNTS:
        if type(meta.get(key)) is int and 0 <= meta[key] <= 2**53 - 1:
            row[key] = meta[key]
    for key in ("yolo", "yolo_mode"):
        if type(meta.get(key)) is bool:
            row[key] = meta[key]
    for key, options in (
        ("code", _CODES),
        ("status", _STATES),
        ("provider", _PROVIDERS),
        ("failure", _FAILURES),
    ):
        if isinstance(meta.get(key), str) and meta[key] in options:
            row[key] = meta[key]
    # File-local aliases let maintainers follow a sequence without learning real IDs.
    for key, raw in (("session", event.session_id), ("approval", meta.get("approval_id"))):
        if isinstance(raw, str) and raw:
            group = aliases[key]
            row[key] = group.setdefault(raw, f"{key}-{len(group) + 1}")
    if kind == "push" and isinstance(meta.get("targets"), list):
        counts = Counter(
            (item["channel"], item["ok"])
            for item in meta["targets"]
            if isinstance(item, dict)
            and item.get("channel") in tuple(ChannelType)
            and type(item.get("ok")) is bool
        )
        row["delivery"] = [
            {"channel": channel, "ok": ok, "count": count}
            for (channel, ok), count in counts.items()
        ]
    return row


async def support_report(
    events: list[ActivityEvent],
    ids: list[int] | None,
    context: AppContext | None,
    *,
    service: bool,
    mock: bool,
) -> dict[str, Any]:
    if ids is not None:
        selected = set(ids)
        events = [event for event in events if event.id in selected]
        if len(events) != len(selected):
            raise HTTPException(409, t('m0668'))
    now = utc_now()
    try:
        sdk_version = version("muse-cli")
    except PackageNotFoundError:
        sdk_version = None
    runtime: dict[str, Any] = {
        "version": __version__,
        "python": platform.python_version(),
        "os": platform.system(),
        "muse_cli": sdk_version,
        "mock": mock,
        "scope": "service" if service else "profile",
    }
    if context is not None:
        gateway = await context.muse.get_status()
        watcher = context.watcher
        monitor = getattr(watcher, "approvals", None)
        runtime.update(
            uptime_sec=int((now - context.started_at).total_seconds()),
            connected=gateway.connected,
            authenticated=gateway.authenticated,
            yolo=context.settings.muse_yolo_mode,
            approval_timeout_sec=READ_TIMEOUT,
            reply_timeout_sec=context.settings.muse_reply_timeout_sec,
            poll_interval_sec=watcher.poll_interval,
            last_poll_at=getattr(watcher, "last_poll_at", None),
            channels=[
                {"channel": s.channel.value, "enabled": s.enabled, "connected": s.connected}
                for s in context.channels.statuses()
            ],
        )
        if monitor:
            runtime.update(
                last_approval_read_at=monitor.last_success_at,
                approval_read_failures=monitor.failures,
                approval_retry_sec=monitor.retry_in,
            )
        if context.proxy_manager:
            proxy = context.proxy_manager.summary()
            runtime.update(proxy_enabled=proxy.enabled, proxy_only=proxy.proxy_only)
    aliases: dict[str, dict[str, str]] = {"session": {}, "approval": {}}
    return {
        "format": "museconnect-diagnostics-v1",
        "exported_at": now,
        "runtime": runtime,
        "count": len(events),
        "levels": dict(Counter(event.level for event in events)),
        "events": [_event(event, aliases) for event in events],
    }
