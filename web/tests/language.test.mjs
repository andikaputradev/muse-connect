import test from "node:test";
import assert from "node:assert/strict";
import {
  formatNumber, genericErrorMessage, getLanguage, languageHeaders,
  localizedBackendText, localeTag, m2t, setLanguage, withLanguageQuery,
} from "../src/lib/language.ts";
import { enMessages, enNamespaces } from "../src/lib/messages-en.ts";
import { idMessages, idNamespaces } from "../src/lib/messages-id.ts";
import { channelState } from "../src/lib/channels.ts";
import { dayLabel, sessionTitle, timeLabel } from "../src/lib/presentation.ts";

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/;
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("defaults to Indonesian and switches to English", () => {
  assert.equal(getLanguage(), "id");
  assert.equal(localeTag(), "id-ID");
  assert.equal(m2t("home"), "Beranda");
  assert.equal(channelState({ enabled: true, connected: true }).label, "Terhubung");
  assert.equal(sessionTitle({ is_main: true, title: "x" }), "Chat utama");

  setLanguage("en", { reload: false });
  try {
    assert.equal(getLanguage(), "en");
    assert.equal(localeTag(), "en-US");
    assert.equal(m2t("home"), "Home");
    assert.equal(channelState({ enabled: true, connected: true }).label, "Connected");
    assert.equal(sessionTitle({ is_main: true, title: "x" }), "Main chat");
  } finally {
    setLanguage("id", { reload: false });
  }
});

test("Indonesian and English dictionaries have identical keys and placeholders", () => {
  assert.deepEqual(Object.keys(idMessages).sort(), Object.keys(enMessages).sort());
  for (const key of Object.keys(idMessages)) {
    assert.deepEqual(placeholders(idMessages[key]), placeholders(enMessages[key]), key);
    assert.equal(HAN.test(idMessages[key]), false, `id ${key}`);
    assert.equal(HAN.test(enMessages[key]), false, `en ${key}`);
  }
  assert.deepEqual(Object.keys(idNamespaces).sort(), Object.keys(enNamespaces).sort());
  for (const ns of Object.keys(idNamespaces)) {
    assert.deepEqual(Object.keys(idNamespaces[ns]).sort(), Object.keys(enNamespaces[ns]).sort(), ns);
  }
});

test("sends language headers and lang query for streams", () => {
  assert.deepEqual(languageHeaders(), {
    "Accept-Language": "id-ID",
    "X-Muse-Connect-Language": "id",
  });
  const url = withLanguageQuery(new URL("http://localhost/api/events?token=x"));
  assert.equal(url.searchParams.get("lang"), "id");
  setLanguage("en", { reload: false });
  try {
    assert.equal(languageHeaders()["X-Muse-Connect-Language"], "en");
    assert.equal(withLanguageQuery(new URL("http://localhost/api/events")).searchParams.get("lang"), "en");
  } finally {
    setLanguage("id", { reload: false });
  }
});

test("replaces legacy Mandarin backend errors with localized generics", () => {
  const legacy = "请求失败，请重试。";
  assert.equal(genericErrorMessage(401, legacy), m2t("errorUnauthorized"));
  assert.equal(genericErrorMessage(503, legacy), m2t("errorUnavailable"));
  assert.equal(genericErrorMessage(500, null), m2t("errorServer"));
  assert.equal(genericErrorMessage(400, "Kolom nama wajib diisi."), "Kolom nama wajib diisi.");
  assert.equal(localizedBackendText(legacy), m2t("errorGeneric"));
  assert.equal(localizedBackendText("Quota exceeded"), "Quota exceeded");
  setLanguage("en", { reload: false });
  try {
    assert.equal(genericErrorMessage(401, legacy), "Your session is invalid or has expired. Please sign in again.");
  } finally {
    setLanguage("id", { reload: false });
  }
});

test("formats numbers and dates per language with a 24-hour clock", () => {
  assert.equal(formatNumber(1234567.89), "1.234.567,89");
  assert.equal(dayLabel("2026-12-19T13:05:09"), "19 Desember 2026");
  assert.match(timeLabel("2026-12-19T13:05:09"), /^13\.05\.09$/);
  setLanguage("en", { reload: false });
  try {
    assert.equal(formatNumber(1234567.89), "1,234,567.89");
    assert.equal(dayLabel("2026-12-19T13:05:09"), "December 19, 2026");
    assert.match(timeLabel("2026-12-19T13:05:09"), /^13:05:09$/);
  } finally {
    setLanguage("id", { reload: false });
  }
});
