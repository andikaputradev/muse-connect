import type { GatewayStatus, MuseSession } from "./contracts";
import { dateTimeFormat, m2t } from "./language";

export { channelLabel } from "./channels";

function displayDate(options: Intl.DateTimeFormatOptions, value: string | number | Date) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormat(options).format(date);
}

export const timeLabel = (value: string | number | Date) =>
  displayDate({ hour: "2-digit", minute: "2-digit", second: "2-digit" }, value);
export const stampLabel = (value: string | number | Date) =>
  displayDate({
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }, value);
export const dayLabel = (value: string | number | Date) =>
  displayDate({ year: "numeric", month: "long", day: "numeric" }, value);
export const versionLabel = (version: string) => `v${version.replace(/^v/i, "")}`;
export const sessionTitle = (session: MuseSession) => session.is_main ? m2t("mainChat") : session.title || m2t("untitledChat");

export function cookieStatus(gateway: GatewayStatus | undefined) {
  if (!gateway) return { label: m2t("pending"), tone: "neutral" } as const;
  if (!gateway.cookie_present) return { label: m2t("notConfigured"), tone: "warning" } as const;
  if (gateway.authenticated) return { label: m2t("verificationPassed"), tone: "success" } as const;
  // Allowlist: matches legacy Mandarin backend error text, never displayed.
  if (/expired|过期|失效/i.test(gateway.last_error ?? "")) return { label: m2t("expiredOrInvalid"), tone: "error" } as const;
  if (/401|unauthorized|invalid.{0,16}cookie|鉴权失败|认证失败/i.test(gateway.last_error ?? "")) {
    return { label: m2t("verificationFailed"), tone: "error" } as const;
  }
  return { label: m2t("configuredAwaitingVerification"), tone: "warning" } as const;
}

export function fileSize(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
