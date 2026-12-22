import type { ProxyConfigView, ProxyScope, ProxyServiceUpdate, ProxyUpdateRequest } from "./contracts";
import { m2t } from "./language";


export const proxyScopes = ["muse", "telegram", "stt", "tts", "onebot_media"] as const satisfies readonly ProxyScope[];
export const defaultNoProxy = "localhost,127.0.0.1,::1,host.docker.internal";

export type ProxyDraftRule = Required<ProxyServiceUpdate>;
export type ProxyDraft = Required<Omit<ProxyUpdateRequest, "services">> & {
  services: Record<ProxyScope, ProxyDraftRule>;
};
type ProxyField = "default_proxy" | ProxyScope;
type RoutePreview = { label: string; tone: "neutral" | "success" | "warning" | "danger"; title?: string };

function byScope<T>(value: (scope: ProxyScope) => T): Record<ProxyScope, T> {
  return Object.fromEntries(proxyScopes.map((scope) => [scope, value(scope)])) as Record<ProxyScope, T>;
}

export function proxyDraft(view: ProxyConfigView): ProxyDraft {
  return {
    enabled: view.enabled,
    proxy_only: view.proxy_only,
    default_proxy: view.default_proxy_masked,
    no_proxy: view.no_proxy,
    services: byScope((scope) => {
      const rule = view.services[scope];
      return { mode: rule.mode, url: rule.url_masked };
    }),
  };
}

export function proxyPayload(draft: ProxyDraft): ProxyDraft {
  return {
    ...draft,
    default_proxy: draft.default_proxy.trim(),
    no_proxy: draft.no_proxy.trim(),
    services: byScope((scope) => {
      const { mode, url } = draft.services[scope];
      return { mode, url: mode === "custom" ? url.trim() : "" };
    }),
  };
}

function addressIssue(value: string, savedMasked: string) {
  if (!value) return;
  if (/[ \t\r\n]/.test(value) || !/^(https?|socks5h?):\/\/[^/?#]/i.test(value)) {
    return m2t("pleaseEnterAValidHTTPS");
  }
  try {
    const url = new URL(value);
    if (!url.hostname || url.port === "0") return m2t("pleaseCheckTheProxyHostAnd");
    // The server only preserves credentials for an unchanged masked URL.
    if (value !== savedMasked && savedMasked.includes(":***@") && url.password === "***") {
      return m2t("theAddressHasBeenUpdatedPlease");
    }
  } catch {
    return m2t("pleaseCheckTheProxyHostAnd");
  }
}

export function proxyFieldErrors(payload: ProxyDraft, view: ProxyConfigView) {
  const errors: Partial<Record<ProxyField, string>> = {};
  const defaultIssue = addressIssue(payload.default_proxy, view.default_proxy_masked);
  if (defaultIssue) errors.default_proxy = defaultIssue;
  for (const scope of proxyScopes) {
    const rule = payload.services[scope];
    if (rule.mode !== "custom") continue;
    const issue = rule.url ? addressIssue(rule.url, view.services[scope].url_masked) : m2t("pleaseEnterACustomProxyAddress");
    if (issue) errors[scope] = issue;
  }
  return errors;
}

const direct: RoutePreview = { label: m2t("directConnection"), tone: "neutral" };
const blockedMissing: RoutePreview = { label: m2t("interceptedMissingProxy"), tone: "danger" };

export function proxyRoutePreview(
  view: ProxyConfigView, payload: ProxyDraft, scope: ProxyScope, dirty: boolean,
): RoutePreview {
  const saved = view.services[scope];
  const rule = payload.services[scope];
  const forced = payload.proxy_only && rule.mode === "direct";
  const proxied: RoutePreview = forced
    ? { label: m2t("proceedOnlyThroughTheAgentS"), tone: "warning" }
    : { label: m2t("throughAnAgent"), tone: "success" };

  if (!dirty) {
    if (saved.effective_action === "proxy") return { ...proxied, title: saved.effective_proxy_masked };
    if (saved.effective_action === "direct") return direct;
    const hasAddress = (saved.mode === "custom" && saved.url_masked) || view.default_proxy_masked;
    const label = !hasAddress ? m2t("noAgent") : !view.enabled ? m2t("proxyIsNotEnabled") : m2t("proxyInvalid");
    return { label: m2t("blocked", { 0: label }), tone: "danger", title: saved.note };
  }

  // Preview scope-level routing for external destinations, just as ProxyConfigView does.
  if (!payload.proxy_only && (!payload.enabled || rule.mode === "direct")) return direct;
  if (rule.mode === "custom" && !rule.url) {
    return payload.proxy_only && !payload.default_proxy
      ? blockedMissing : { label: m2t("agentToBeFilledIn"), tone: "warning" };
  }
  const custom = rule.mode === "custom";
  const address = custom ? rule.url : payload.default_proxy;
  if (!address) return payload.proxy_only ? blockedMissing : direct;
  const masked = custom ? saved.url_masked : view.default_proxy_masked;
  if (addressIssue(address, masked)) {
    return { label: payload.proxy_only ? m2t("interceptedInvalidProxy") : m2t("invalidProxyAddress"), tone: "danger" };
  }
  return { ...proxied, title: address === masked ? masked : undefined };
}
