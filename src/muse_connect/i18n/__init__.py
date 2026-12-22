"""Indonesian-first localization for Muse Connect.

The system language defaults to Indonesian (``id``) and can be switched to
English (``en``). Resolution precedence for a request is:

1. an explicit language (``X-Muse-Connect-Language`` header, the legacy
   ``X-Muse2Gate-Language`` header, or ``lang`` query),
2. the ``Accept-Language`` header (highest q-value wins),
3. the configured system language (``general.language`` runtime setting,
   seeded from ``MUSE_CONNECT_LANGUAGE``, with the legacy
   ``MUSE2GATE_LANGUAGE`` name still accepted),
4. Indonesian.

Protocol identifiers (command names, model ids, headers, error codes, dict
keys) are never localized; only human-facing message text goes through
:func:`t`. Legacy Chinese command aliases and prompt regexes are kept in
their call sites as hidden compatibility input, not as display text.
"""

from __future__ import annotations

import re
from contextvars import ContextVar, Token
from typing import Any

from muse_connect.i18n.catalog import MESSAGES

DISPLAY_NAME = "Muse Connect"
SUPPORTED_LANGUAGES = ("id", "en")
DEFAULT_LANGUAGE = "id"
LANGUAGE_HEADER = "X-Muse-Connect-Language"
# Pre-rebrand header name, still accepted for existing clients.
LEGACY_LANGUAGE_HEADER = "X-Muse2Gate-Language"

_system_language: str = DEFAULT_LANGUAGE
_request_language: ContextVar[str | None] = ContextVar(
    "muse_connect_request_language", default=None
)

_ALIASES = {
    "id": "id",
    "id-id": "id",
    "in": "id",
    "indonesian": "id",
    "bahasa": "id",
    "bahasa-indonesia": "id",
    "en": "en",
    "en-us": "en",
    "en-gb": "en",
    "english": "en",
}


def normalize_language(value: object) -> str | None:
    """Return ``id``/``en`` for a supported language tag, else ``None``."""
    if not isinstance(value, str):
        return None
    tag = value.strip().lower().replace("_", "-")
    if not tag:
        return None
    if tag in _ALIASES:
        return _ALIASES[tag]
    primary = tag.split("-", 1)[0]
    return _ALIASES.get(primary)


def parse_accept_language(header: str | None) -> str | None:
    """Pick the best supported language from an Accept-Language header."""
    if not header:
        return None
    best: tuple[float, int, str] | None = None
    for index, part in enumerate(header.split(",")):
        pieces = [piece.strip() for piece in part.split(";")]
        if not pieces or not pieces[0] or pieces[0] == "*":
            continue
        quality = 1.0
        for param in pieces[1:]:
            if param.startswith("q="):
                try:
                    quality = float(param[2:])
                except ValueError:
                    quality = 0.0
        if quality <= 0:
            continue
        language = normalize_language(pieces[0])
        if language is None:
            continue
        candidate = (quality, -index, language)
        if best is None or candidate > best:
            best = candidate
    return best[2] if best else None


def resolve_language(
    explicit: object = None,
    accept_language: str | None = None,
    system: object = None,
) -> str:
    """Resolve a language by explicit > Accept-Language > system > id."""
    return (
        normalize_language(explicit)
        or parse_accept_language(accept_language)
        or normalize_language(system)
        or normalize_language(_system_language)
        or DEFAULT_LANGUAGE
    )


def set_system_language(value: object) -> str:
    """Set the process-wide system language; returns the effective value."""
    global _system_language
    _system_language = normalize_language(value) or DEFAULT_LANGUAGE
    return _system_language


def system_language() -> str:
    return _system_language


def set_request_language(value: object) -> Token[str | None]:
    return _request_language.set(normalize_language(value))


def reset_request_language(token: Token[str | None]) -> None:
    _request_language.reset(token)


def current_language() -> str:
    return _request_language.get() or _system_language or DEFAULT_LANGUAGE


class LocalizedString(str):
    """A rendered message that also carries its catalog key and params.

    The underlying ``str`` value is the text rendered in the language that
    was current when :func:`t` was called, so JSON/SQLite/f-string use sees
    plain correct text. Activity recording reads ``i18n_key``/``i18n_params``
    to persist a re-renderable reference in event metadata.
    """

    i18n_key: str
    i18n_params: dict[str, Any]

    def __new__(
        cls, rendered: str = "", key: str = "", params: dict[str, Any] | None = None
    ) -> LocalizedString:
        obj = super().__new__(cls, rendered)
        obj.i18n_key = key
        obj.i18n_params = dict(params or {})
        return obj

    def __reduce_ex__(self, protocol: int) -> tuple[Any, ...]:
        return (LocalizedString, (str(self), self.i18n_key, dict(self.i18n_params)))


def _render(template: str, params: dict[str, Any]) -> str:
    if not params:
        # An f-string template with escaped literal braces but no values
        # still needs its braces unescaped; a plain template carrying
        # {placeholders} for a later .format() call passes through as-is.
        if ("{{" in template or "}}" in template) and not placeholder_names(
            template.replace("{{", "").replace("}}", "")
        ):
            return template.replace("{{", "{").replace("}}", "}")
        return template
    try:
        return template.format(**params)
    except (KeyError, IndexError, ValueError):
        # A template whose placeholders are filled later (e.g. via .format()
        # by the caller) must pass through untouched.
        return template


def t(key: str, /, **params: Any) -> LocalizedString:
    """Translate ``key`` into the current language, formatting ``params``."""
    entry = MESSAGES.get(key)
    if entry is None:
        return LocalizedString(key, key, params)
    template = entry.get(current_language()) or entry[DEFAULT_LANGUAGE]
    return LocalizedString(_render(template, params), key, params)


def translate(key: str, language: object = None, /, **params: Any) -> str:
    """Translate ``key`` into an explicit language (default: current)."""
    entry = MESSAGES.get(key)
    if entry is None:
        return key
    lang = normalize_language(language) or current_language()
    return _render(entry.get(lang) or entry[DEFAULT_LANGUAGE], params)


def all_variants(key: str) -> tuple[str, ...]:
    """Every language rendering of ``key`` (for matching stored titles)."""
    entry = MESSAGES.get(key)
    if entry is None:
        return (key,)
    seen: list[str] = []
    for lang in SUPPORTED_LANGUAGES:
        text = entry.get(lang)
        if text and text not in seen:
            seen.append(text)
    return tuple(seen)


def placeholder_names(template: str) -> set[str]:
    return {
        match.group(1)
        for match in re.finditer(r"\{([A-Za-z_][A-Za-z0-9_]*)(?:![rsa])?(?::[^{}]*)?\}", template)
    }


class LocalizedError(ValueError):
    """An error whose message renders in the language current at str() time."""

    def __init__(self, key: str, /, **params: Any) -> None:
        self.i18n_key = key
        self.i18n_params = params
        super().__init__(translate(key, None, **params))

    def __str__(self) -> str:
        return translate(self.i18n_key, None, **self.i18n_params)


def activity_i18n_metadata(title: object, detail: object) -> dict[str, Any]:
    """Build re-renderable i18n metadata from localized title/detail."""
    meta: dict[str, Any] = {}
    for field, value in (("title", title), ("detail", detail)):
        if isinstance(value, LocalizedString):
            meta[f"{field}_key"] = value.i18n_key
            meta[f"{field}_params"] = {
                name: param if isinstance(param, (str, int, float, bool)) or param is None
                else str(param)
                for name, param in value.i18n_params.items()
            }
    return {"i18n": meta} if meta else {}


def render_activity_fields(
    title: str, detail: str, metadata: dict[str, Any] | None
) -> tuple[str, str]:
    """Re-render a stored activity title/detail in the current language.

    Events recorded before i18n metadata existed keep their stored text.
    """
    meta = (metadata or {}).get("i18n")
    if not isinstance(meta, dict):
        return title, detail
    rendered = []
    for field, stored in (("title", title), ("detail", detail)):
        key = meta.get(f"{field}_key")
        params = meta.get(f"{field}_params")
        if isinstance(key, str) and key in MESSAGES and isinstance(params, dict):
            rendered.append(translate(key, None, **params))
        else:
            rendered.append(stored)
    return rendered[0], rendered[1]


__all__ = [
    "DEFAULT_LANGUAGE",
    "DISPLAY_NAME",
    "LANGUAGE_HEADER",
    "LEGACY_LANGUAGE_HEADER",
    "SUPPORTED_LANGUAGES",
    "LocalizedError",
    "LocalizedString",
    "activity_i18n_metadata",
    "all_variants",
    "current_language",
    "normalize_language",
    "parse_accept_language",
    "placeholder_names",
    "render_activity_fields",
    "reset_request_language",
    "resolve_language",
    "set_request_language",
    "set_system_language",
    "system_language",
    "t",
    "translate",
]
