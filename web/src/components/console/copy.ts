import type { Notify } from "./primitives";
import { m2t } from "../../lib/language";


export async function writeClipboard(value: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(value);
  // On a plain HTTP LAN, keep the temporary input within any dialog focus trap.
  const active = document.activeElement;
  const buffer = document.createElement("textarea");
  buffer.className = "console-copy-buffer";
  buffer.readOnly = true;
  buffer.value = value;
  (active?.closest('[role="dialog"]') ?? document.body).append(buffer);
  try {
    buffer.focus({ preventScroll: true });
    buffer.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
  } finally {
    buffer.remove();
    if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  }
}

export async function copyText(value: string, title: string, notify: Notify) {
  try {
    await writeClipboard(value);
    notify({ title, status: "success" });
    return true;
  } catch {
    notify({ title: m2t("copyFailed"), description: m2t("pleaseCheckYourBrowserSClipboard"), status: "error" });
    return false;
  }
}
