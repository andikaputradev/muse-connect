"""Trusted-rule auto-approval: only what the owner trusts, never purchases."""

from __future__ import annotations

from pathlib import Path

from muse_connect.channels.base import ChannelRegistry
from muse_connect.config import Settings
from muse_connect.core.auto_approve import is_purchase, trusted_reason
from muse_connect.core.router import MessageRouter
from muse_connect.models import ApprovalChoice, ApprovalRequest, ChannelType
from muse_connect.muse.mock import MockMuseGateway
from muse_connect.store import StateStore
from tests.test_yolo_mode import _FakeAdapter, _settings


def _approval(**overrides) -> ApprovalRequest:
    base = {
        "approval_id": "ap-1",
        "title": "Allow access to github.com?",
        "description": "Muse wants to open https://github.com/andikaputradev/muse-connect",
        "category": "website",
        "choices": [
            ApprovalChoice(id="allow_once", label="Allow once", style="primary"),
            ApprovalChoice(id="deny", label="Deny", style="danger"),
        ],
    }
    return ApprovalRequest(**(base | overrides))


def test_trusted_site_action_and_chat_matching():
    approval = _approval(session_id="side-1")
    assert trusted_reason(approval, sites="github.com") == "site"
    assert trusted_reason(approval, sites="threads.com") is None
    assert trusted_reason(approval, actions="website") == "action"
    assert trusted_reason(approval, chats="side-1") == "chat"
    assert trusted_reason(approval, chats="other") is None
    assert trusted_reason(approval) is None


def test_purchase_detection_from_fields_and_text():
    assert is_purchase(_approval(raw={"checkout": {"total": 10}}))
    assert is_purchase(_approval(title="Complete purchase", description=""))
    assert is_purchase(_approval(title="Konfirmasi pembayaran", description=""))
    assert not is_purchase(_approval())


def _github_push_card() -> ApprovalRequest:
    """The real connector card shape: action in a detail row, file body as
    preview content mentioning checkout/pembelian (19 Dec 2026 incident)."""
    return ApprovalRequest(
        approval_id="connector-attempt-x",
        title="Allow Muse to perform this action on your GitHub account?",
        description=(
            "Action: Push files to GitHub\n"
            "Files · 1 · Content: checkout dan pembelian tidak pernah otomatis"
        ),
        category="action",
        raw={
            "display": {
                "request_preview_document": {
                    "blocks": [
                        {
                            "rows": [
                                {"label": "Action", "value": "Push files to GitHub"},
                                {"label": "Account", "value": "kyiov"},
                                {"label": "Branch or ref", "value": "main"},
                                {"label": "Repository", "value": "muse2gate"},
                                {
                                    "label": "Files · 1 · Content",
                                    "value": "checkout serta pembelian tidak pernah otomatis, threads.com",
                                },
                            ]
                        }
                    ]
                }
            }
        },
    )


def test_github_push_card_is_not_a_purchase_and_matches_action_rule():
    card = _github_push_card()
    assert not is_purchase(card)
    assert trusted_reason(card, sites="github.com,threads.com", actions="github") == "action"
    # A hostname inside file content must not match a trusted-site rule.
    assert trusted_reason(card, sites="threads.com") is None
    assert trusted_reason(card, actions="email") is None


def test_github_push_card_purpose_mentioning_checkout_is_not_a_purchase():
    """19 Dec 2026 13:43 card: purpose summary said "deteksi checkout ...",
    which held a trusted GitHub push as if it were a purchase."""
    card = _github_push_card()
    card.raw["display"]["purpose_summary"] = (
        "Waguri ingin menambahkan catatan bahwa deteksi checkout persetujuan "
        "otomatis hanya membaca field kartu, lalu push ke GitHub"
    )
    card.raw["display"]["short_explanation"] = card.raw["display"]["purpose_summary"]
    assert not is_purchase(card)
    assert trusted_reason(card, sites="github.com,threads.com", actions="github") == "action"


def test_checkout_card_with_total_row_still_waits():
    card = ApprovalRequest(
        approval_id="ap-shop",
        title="Allow Muse to perform this action on your Shopify account?",
        description="Action: Complete order\nTotal: Rp50.000",
        category="action",
        raw={
            "display": {
                "detail_rows": [
                    {"label": "Action", "value": "Complete order"},
                    {"label": "Total", "value": "Rp50.000"},
                ]
            }
        },
    )
    assert is_purchase(card)


async def _router(tmp_path: Path, **overrides):
    settings = _settings(tmp_path, **overrides)
    store = StateStore(tmp_path / "state.db")
    await store.initialize()
    muse = MockMuseGateway(settings)
    await muse.connect()
    channels = ChannelRegistry()
    dingtalk = _FakeAdapter(ChannelType.DINGTALK)
    channels.register(dingtalk)
    return settings, store, muse, dingtalk, MessageRouter(settings, muse, store, channels)


async def test_trusted_site_auto_approves_and_logs_reason(tmp_path: Path):
    _, store, muse, dingtalk, router = await _router(
        tmp_path, MUSE_AUTO_APPROVE_TRUSTED_SITES="github.com"
    )
    try:
        approval = muse.enqueue_approval(
            "Allow access to github.com?", "Open https://github.com/x"
        )
        await router.handle_approval_event(approval)
        assert await muse.list_pending_approvals() == []
        assert dingtalk.approvals == []
        activities = await store.list_activities(10)
        assert any(
            event.metadata.get("auto_approve_reason") == "trusted_site"
            for event in activities
        )
    finally:
        await muse.close()
        await store.close()


async def test_untrusted_card_still_notifies_admin(tmp_path: Path):
    _, store, muse, dingtalk, router = await _router(
        tmp_path, MUSE_AUTO_APPROVE_TRUSTED_SITES="threads.com"
    )
    try:
        approval = muse.enqueue_approval(
            "Allow access to github.com?", "Open https://github.com/x"
        )
        await router.handle_approval_event(approval)
        assert len(await muse.list_pending_approvals()) == 1
        assert len(dingtalk.approvals) == 1
    finally:
        await muse.close()
        await store.close()


async def test_yolo_never_auto_approves_purchase(tmp_path: Path):
    _, store, muse, dingtalk, router = await _router(tmp_path, MUSE_YOLO_MODE=True)
    try:
        approval = muse.enqueue_approval(
            "Complete purchase", "Checkout total Rp50.000"
        )
        await router.handle_approval_event(approval)
        assert len(await muse.list_pending_approvals()) == 1
        assert len(dingtalk.approvals) == 1
    finally:
        await muse.close()
        await store.close()


def test_trusted_rules_default_off(tmp_path: Path):
    settings: Settings = _settings(tmp_path)
    assert settings.muse_auto_approve_trusted_sites == ""
    assert settings.muse_auto_approve_trusted_actions == ""
    assert settings.muse_auto_approve_trusted_chats == ""
