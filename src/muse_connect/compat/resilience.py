"""Classify upstream failures without returning provider exception text."""

from __future__ import annotations

import re

import httpx

from muse_connect.compat.schema import CompatError
from muse_connect.i18n import t
from muse_connect.muse.base import MuseAuthError, MuseError
from muse_connect.proxy import ProxyRequiredError, ProxyValidationError

_HTTP_STATUS = re.compile(r"\bHTTP[ /]+([1-5][0-9]{2})\b", re.IGNORECASE)
_MISSING_THREAD = re.compile(
    r"\b(?:session|thread|chat)[_ -]+(?:not[_ -]+found|deleted|invalid)\b"
    r"|\b(?:unknown|invalid|deleted|not[_ -]found|no such)[_ -]+(?:session|thread|chat)\b"
    r"|\b(?:session|thread|chat)\b.{0,120}\b(?:not[_ -]found|does not exist|deleted|invalid)\b"
    r"|找不到(?:指定的|该)?(?:Muse )?(?:对话|会话)|(?:对话|会话)(?:已删除|不存在)"
    r"|\b(?:sesi|percakapan|obrolan)\b.{0,80}\b(?:tidak ditemukan|dihapus|tidak valid|tidak ada)\b",
    re.IGNORECASE,
)


def _status(exc: Exception) -> int | None:
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code
    if isinstance(exc, MuseError):
        # The concrete Muse gateway exposes a sanitized operation and HTTP status.
        match = _HTTP_STATUS.search(str(exc))
        if match:
            return int(match[1])
    return None


def gateway_error(exc: Exception) -> CompatError:
    if isinstance(exc, CompatError):
        return exc
    cause = exc.__cause__
    status = _status(exc) or (_status(cause) if isinstance(cause, Exception) else None)
    summary = str(exc) if isinstance(exc, MuseError) else ""
    if isinstance(exc, MuseAuthError) or status == 401:
        return CompatError(t('m0093'), 401, "muse_auth_error")
    proxy = (ProxyRequiredError, ProxyValidationError, httpx.ProxyError)
    if isinstance(exc, proxy) or isinstance(cause, proxy) or status in {403, 407}:
        return CompatError(
            t('m0105'),
            502,
            "muse_proxy_error",
            action="manual",
        )
    if status == 404 or _MISSING_THREAD.search(summary):
        return CompatError(
            t('m0104'),
            502,
            "muse_session_not_found",
            action="new_session",
        )
    if status == 429:
        return CompatError(
            t('m0153'), 429, "muse_rate_limited", retry_after=60
        )
    if (
        isinstance(exc, (TimeoutError, httpx.TimeoutException))
        or status in {408, 504}
        or re.match(r"Muse [^（。]+超时|Muse .*(?:melebihi batas waktu|waktu tunggu.*melebihi batas)|Muse .*timed out", summary, re.I)
    ):
        return CompatError(t('m0847'), 504, "muse_timeout")
    if status == 503:
        return CompatError(t('m0126'), 503, "muse_unavailable")
    if isinstance(exc, (ValueError, httpx.InvalidURL, httpx.UnsupportedProtocol)) or (
        status in {400, 405, 422}
        or re.match(
            r"Muse (?:未配置|未连接|.*未返回.*(?:会话|线程).*(?:ID|编号))"
            r"|Muse (?:belum dikonfigurasi|belum terhubung|tidak mengembalikan.*(?:sesi|percakapan).*ID)"
            r"|Muse (?:is not configured|is not connected|did not return.*(?:session|thread).*ID)",
            summary,
            re.I,
        )
        or summary == "Muse did not return a side thread ID."
    ):
        return CompatError(
            t('m0145'),
            502,
            "muse_configuration_error",
            action="manual",
        )
    return CompatError(t('m0150'), 502, "muse_gateway_error")


def thread_rejected(exc: Exception) -> bool:
    """A session rejection permits a rebuild; reply polling/download failures do not."""
    if isinstance(exc, MuseError):
        summary = str(exc)
        if summary.startswith(
            (
                "Muse 读取回复",
                "Muse 下载附件",
                "Muse 读取对话",
                "Muse Membaca balasan",
                "Muse Unduh lampiran",
                "Muse Membaca percakapan",
                "Muse Read Replies",
                "Muse Download Attachment",
                "Muse Read the dialogue",
            )
        ):
            return False
        return bool(_MISSING_THREAD.search(summary) or _status(exc) == 404)
    return False
