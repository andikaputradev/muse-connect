"""Indonesian-default / English-selectable localization coverage."""

from __future__ import annotations

import pytest
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.testclient import TestClient

from muse_connect.config import Settings
from muse_connect.core.router import _DECISIONS, _INFO_ALIASES
from muse_connect.core.settings_manager import RuntimeSettingsManager
from muse_connect.i18n import (
    normalize_language,
    parse_accept_language,
    placeholder_names,
    resolve_language,
    set_system_language,
    t,
    translate,
)
from muse_connect.i18n.catalog import MESSAGES
from muse_connect.store import StateStore
from muse_connect.web.app import LanguageMiddleware


@pytest.fixture(autouse=True)
def _reset_language():
    set_system_language("id")
    yield
    set_system_language("id")


def test_catalog_parity_and_placeholders() -> None:
    assert MESSAGES
    for key, entry in MESSAGES.items():
        assert set(entry) == {"id", "en"}, key
        assert entry["id"].strip() and entry["en"].strip(), key
        assert placeholder_names(entry["id"]) == placeholder_names(entry["en"]), key


def test_normalize_and_accept_language_q_values() -> None:
    assert normalize_language("id-ID") == "id"
    assert normalize_language("EN_us") == "en"
    assert normalize_language("fr") is None
    assert parse_accept_language("fr-FR, en;q=0.8, id;q=0.9") == "id"
    assert parse_accept_language("id;q=0, en;q=0.5") == "en"
    assert parse_accept_language("*") is None


def test_precedence_header_accept_system_default() -> None:
    assert resolve_language("en", "id", "id") == "en"
    assert resolve_language(None, "en-US,en;q=0.9", "id") == "en"
    assert resolve_language(None, "fr", "en") == "en"
    assert resolve_language(None, None, None) == "id"
    assert resolve_language("xx", None, "yy") == "id"


def test_config_language_env_aliases(monkeypatch) -> None:
    monkeypatch.delenv("MUSE2GATE_LANGUAGE", raising=False)
    monkeypatch.delenv("MUSE_CONNECT_LANGUAGE", raising=False)
    assert Settings(_env_file=None).language == "id"
    monkeypatch.setenv("MUSE_CONNECT_LANGUAGE", "en")
    assert Settings(_env_file=None).language == "en"
    # The new name wins when both are set; the legacy name alone still works.
    monkeypatch.setenv("MUSE2GATE_LANGUAGE", "id")
    assert Settings(_env_file=None).language == "en"
    monkeypatch.delenv("MUSE_CONNECT_LANGUAGE", raising=False)
    assert Settings(_env_file=None).language == "id"


def test_new_install_voice_defaults_are_indonesian() -> None:
    settings = Settings(_env_file=None)
    assert settings.stt_language == "id"
    assert settings.tts_language == "id"
    assert settings.tts_voice == "id-ID-GadisNeural"
    assert settings.update_check_repo == "andikaputradev/muse-connect"


async def test_runtime_general_language_switch_keeps_voice(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        MUSE_CONNECT_DATA_DIR=tmp_path,
        TTS_VOICE="custom-voice",
        STT_LANGUAGE="zh",
    )
    manager = RuntimeSettingsManager(settings)
    store = StateStore(tmp_path / "state.db")
    await store.initialize()
    try:
        view, changed = await manager.update(store, {"general": {"language": "en"}})
        assert changed == ["general"]
        assert view["general"] == {"language": "en"}
        assert settings.language == "en"
        # Switching UI language never rewrites a custom voice/STT override.
        assert settings.tts_voice == "custom-voice"
        assert settings.stt_language == "zh"
        assert str(t("general.language")) == "Language"
        with pytest.raises(ValueError):
            await manager.update(store, {"general": {"language": "fr"}})
    finally:
        await store.close()


async def test_activity_i18n_metadata_rerenders_and_legacy_stays(tmp_path) -> None:
    store = StateStore(tmp_path / "state.db")
    await store.initialize()
    try:
        await store.record_activity(kind="system", title=t("general.language"), channel="web")
        await store.record_activity(kind="system", title="旧事件标题", channel="web")
        set_system_language("en")
        events = await store.list_activities()
        assert [event.title for event in events] == ["Language", "旧事件标题"]
        assert events[0].metadata["i18n"]["title_key"] == "general.language"
    finally:
        await store.close()


def _language_client(settings: Settings) -> TestClient:
    app = FastAPI()
    app.add_middleware(LanguageMiddleware, settings=settings)

    @app.get("/boom")
    async def boom() -> None:
        raise HTTPException(400, t("language.invalid"))

    @app.websocket("/ws")
    async def ws(socket: WebSocket) -> None:
        await socket.accept()
        await socket.send_text(socket.scope.get("muse_connect_language", ""))
        await socket.close()

    return TestClient(app, raise_server_exceptions=False)


def test_http_language_negotiation_headers() -> None:
    settings = Settings(_env_file=None)
    with _language_client(settings) as client:
        response = client.get("/boom")
        assert response.json()["detail"].startswith("Bahasa tidak didukung")
        assert response.headers["content-language"] == "id"
        assert "Accept-Language" in response.headers["vary"]

        response = client.get("/boom", headers={"Accept-Language": "en-US,en;q=0.9"})
        assert response.json()["detail"].startswith("Unsupported language")
        assert response.headers["content-language"] == "en"

        # Explicit header beats Accept-Language and the system setting.
        response = client.get(
            "/boom",
            headers={"X-Muse-Connect-Language": "id", "Accept-Language": "en"},
        )
        assert response.headers["content-language"] == "id"

        # The pre-rebrand header name is still accepted.
        response = client.get(
            "/boom",
            headers={"X-Muse2Gate-Language": "en", "Accept-Language": "id"},
        )
        assert response.headers["content-language"] == "en"

        # Validated lang query (SSE/WebSocket style) and rejection.
        assert client.get("/boom?lang=en").headers["content-language"] == "en"
        invalid = client.get("/boom?lang=fr")
        assert invalid.status_code == 400
        assert "lang" in invalid.json()["detail"]


def test_websocket_lang_query_validated() -> None:
    settings = Settings(_env_file=None)
    with _language_client(settings) as client:
        with client.websocket_connect("/ws?lang=en") as socket:
            assert socket.receive_text() == "en"
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/ws?lang=fr"):
                pass


def test_bot_aliases_id_en_and_hidden_legacy() -> None:
    assert _INFO_ALIASES["aktivitas"] == "activity"
    assert _INFO_ALIASES["berkas"] == "files"
    assert _INFO_ALIASES["动态"] == "activity"  # hidden legacy alias
    assert _DECISIONS["ya"] == "approve"
    assert _DECISIONS["tidak"] == "deny"
    assert _DECISIONS["同意"] == "approve"  # hidden legacy alias


def test_translate_explicit_language() -> None:
    assert translate("general.language", "id") == "Bahasa"
    assert translate("general.language", "en") == "Language"
