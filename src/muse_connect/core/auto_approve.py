"""Trusted-rule matching for automatic approval, inspired by muse-auto-approve.

The gateway already receives approval cards from Muse and can decide them
server-side (egress.approvals / egress.approval.decide). This module only
decides *whether* a card may be approved automatically:

- checkout/purchase cards are never auto-approved, whatever the mode;
- "allow everything" (YOLO) approves the rest;
- trusted rules approve only cards whose site, action, or chat the owner
  listed. Empty rules mean the feature is off.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from muse_connect.models import ApprovalRequest

_PURCHASE_KEY = re.compile(r"checkout|purchase|payment|billing|order_total|amount_due", re.I)
_PURCHASE_TEXT = re.compile(
    r"\b(checkout|purchase|payment|pembelian|pembayaran|place (?:an )?order|"
    r"complete (?:the )?purchase|pay now|buy now|bayar sekarang|beli sekarang)\b",
    re.I,
)
# Purpose explanations describe *why* in free text: "fix checkout detection"
# is not a checkout. Only strong spend phrases count there; bare words like
# checkout/payment in an explanation must not hold a trusted card.
_PURCHASE_STRONG = re.compile(
    r"\b(place (?:an )?order|complete (?:the )?(?:purchase|order|checkout)|"
    r"pay now|buy now|bayar sekarang|beli sekarang|confirm (?:the )?payment|"
    r"konfirmasi pembayaran)\b",
    re.I,
)
_EXPLANATION_KEYS = {"short_explanation", "purpose_summary", "scope_summary"}
_HOST = re.compile(r"(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#\s]|$)", re.I)


def parse_rules(value: str) -> list[str]:
    return [part.strip().casefold() for part in re.split(r"[,\n;]", value or "") if part.strip()]


def _walk(value: Any, key: str = ""):
    yield key, value
    if isinstance(value, dict):
        for child_key, child in value.items():
            yield from _walk(child, str(child_key))
    elif isinstance(value, list):
        for child in value:
            yield from _walk(child, key)


# Display preview subtrees carry the *content* being acted on (file bodies,
# message drafts, ...). Words like "checkout" inside a file being pushed to
# GitHub must not turn that card into a purchase, and a hostname mentioned in
# file content must not match a trusted-site rule. Only the card's own
# structured fields and summaries describe the action itself.
_PREVIEW_KEYS = {"request_preview_document", "detail_rows"}


def _walk_card(value: Any, key: str = ""):
    """Walk raw card data, skipping display-preview content subtrees."""
    yield key, value
    if isinstance(value, dict):
        for child_key, child in value.items():
            if str(child_key).casefold() in _PREVIEW_KEYS:
                continue
            yield from _walk_card(child, str(child_key))
    elif isinstance(value, list):
        for child in value:
            yield from _walk_card(child, key)


def _detail_rows(raw: dict[str, Any]) -> list[tuple[str, str]]:
    display = raw.get("display") if isinstance(raw.get("display"), dict) else {}
    rows: list[tuple[str, str]] = []

    def collect(value: Any) -> None:
        if isinstance(value, dict):
            label, val = value.get("label"), value.get("value")
            if isinstance(label, str) and isinstance(val, str):
                rows.append((label, val))
            for child in value.values():
                collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)

    collect(display.get("request_preview_document"))
    collect(display.get("detail_rows"))
    return rows


# Raw string fields that describe the action itself (not its content).
_SUMMARY_KEYS = {
    "title",
    "summary_title",
    "category",
    "kind",
    "permission_type",
    "permission",
    "action",
    "action_description",
    "action_label",
    "connector",
    "tool",
    "display_name",
    "short_explanation",
    "purpose_summary",
    "scope_summary",
    "host",
    "hostname",
    "site",
    "domain",
    "origin",
    "url",
    "path",
}
_TOTAL_LABEL = re.compile(r"\b(total|amount|harga|bayar|payment|checkout)\b", re.I)
_MONEY_VALUE = re.compile(r"(?:rp|idr|usd|\$|€|£)\s?[\d.,]+|[\d.,]+\s?(?:rp|idr|usd)", re.I)


def is_purchase(approval: ApprovalRequest) -> bool:
    """True when the card spends money; such cards always wait for the owner.

    Only structured purchase fields, the card title/category, its own
    summaries, and total/amount detail rows count. Preview content (for
    example the body of a file being pushed) is never scanned: a changelog
    mentioning "checkout" is not a checkout.
    """
    for key, value in _walk_card(approval.raw):
        if _PURCHASE_KEY.search(key) and value not in (None, "", False, 0, [], {}):
            return True
        if isinstance(value, str) and key.casefold() in _SUMMARY_KEYS:
            pattern = (
                _PURCHASE_STRONG
                if key.casefold() in _EXPLANATION_KEYS
                else _PURCHASE_TEXT
            )
            if pattern.search(value):
                return True
    for label, value in _detail_rows(approval.raw):
        if _PURCHASE_TEXT.search(label):
            return True
        if _TOTAL_LABEL.search(label) and _MONEY_VALUE.search(value):
            return True
    text = f"{approval.category}\n{approval.title}"
    if not _detail_rows(approval.raw):
        # Without preview details the description is the card's own summary.
        text += f"\n{approval.description}"
    return bool(_PURCHASE_TEXT.search(text))


def _hosts(approval: ApprovalRequest) -> set[str]:
    hosts: set[str] = set()
    texts = [approval.title]
    if not _detail_rows(approval.raw):
        texts.append(approval.description)
    for key, value in _walk_card(approval.raw):
        if isinstance(value, str) and key.casefold() in _SUMMARY_KEYS:
            texts.append(value)
            if key.casefold() in {"host", "hostname", "site", "domain", "origin", "url"}:
                host = urlsplit(value if "://" in value else f"//{value}").hostname
                if host:
                    hosts.add(host.casefold())
    for text in texts:
        hosts.update(match.casefold() for match in _HOST.findall(text))
    return hosts


def _site_matches(rule: str, hosts: set[str]) -> bool:
    rule = rule.removeprefix("*.").removeprefix("www.")
    return any(host == rule or host.endswith(f".{rule}") for host in hosts)


def _action_text(approval: ApprovalRequest) -> str:
    parts = [approval.category, approval.title]
    for key, value in _walk_card(approval.raw):
        if isinstance(value, str) and key.casefold() in {
            "category",
            "kind",
            "permission_type",
            "permission",
            "action",
            "action_description",
            "action_label",
            "connector",
            "tool",
            "display_name",
        }:
            parts.append(value)
    # Connector cards name the action in a detail row, e.g.
    # "Action: Push files to GitHub" (other rows carry content, not actions).
    for label, value in _detail_rows(approval.raw):
        if label.strip().casefold() in {"action", "aksi", "tindakan"}:
            parts.append(value)
    return "\n".join(parts).casefold()


def trusted_reason(
    approval: ApprovalRequest,
    *,
    sites: str = "",
    actions: str = "",
    chats: str = "",
) -> str | None:
    """Return which trusted rule matched ("site"/"action"/"chat"), or None."""
    if approval.session_id and approval.session_id.casefold() in parse_rules(chats):
        return "chat"
    site_rules = parse_rules(sites)
    if site_rules and any(_site_matches(rule, _hosts(approval)) for rule in site_rules):
        return "site"
    action_rules = parse_rules(actions)
    if action_rules:
        text = _action_text(approval)
        if any(rule in text for rule in action_rules):
            return "action"
    return None


def auto_approve_enabled(settings: Any) -> bool:
    return bool(
        settings.muse_yolo_mode
        or parse_rules(settings.muse_auto_approve_trusted_sites)
        or parse_rules(settings.muse_auto_approve_trusted_actions)
        or parse_rules(settings.muse_auto_approve_trusted_chats)
    )
