import test from "node:test";
import assert from "node:assert/strict";
import {
  channelLabel, cookieStatus, fileSize, sessionTitle, versionLabel,
} from "../src/lib/presentation.ts";

test("formats versions and session titles", () => {
  assert.equal(versionLabel("v0.11.1"), "v0.11.1");
  assert.equal(versionLabel("V1.2.0"), "v1.2.0");
  assert.equal(sessionTitle({ is_main: true, title: "ignored" }), "Chat utama");
  assert.equal(sessionTitle({ is_main: false, title: "项目甲" }), "项目甲");
  assert.equal(sessionTitle({ is_main: false, title: "" }), "Chat tanpa judul");
});

test("describes gateway cookie states", () => {
  assert.deepEqual(cookieStatus(undefined), { label: "Menunggu", tone: "neutral" });
  assert.deepEqual(cookieStatus({ cookie_present: false, authenticated: false }), { label: "Belum dikonfigurasi", tone: "warning" });
  assert.deepEqual(cookieStatus({ cookie_present: true, authenticated: true }), { label: "Verifikasi berhasil", tone: "success" });
  assert.deepEqual(cookieStatus({ cookie_present: true, authenticated: false, last_error: "Cookie expired" }),
    { label: "Kedaluwarsa atau tidak valid", tone: "error" });
  assert.deepEqual(cookieStatus({ cookie_present: true, authenticated: false, last_error: "HTTP 401" }),
    { label: "Verifikasi gagal", tone: "error" });
  assert.deepEqual(cookieStatus({ cookie_present: true, authenticated: false, last_error: "timeout" }),
    { label: "Terkonfigurasi, menunggu verifikasi", tone: "warning" });
});

test("formats file sizes and falls back for invalid dates", () => {
  assert.equal(fileSize(512), "512 B");
  assert.equal(fileSize(1536), "1.5 KB");
  assert.equal(fileSize(1024 * 1024 * 2), "2.0 MB");
  assert.equal(channelLabel("slack"), "Slack");
});
