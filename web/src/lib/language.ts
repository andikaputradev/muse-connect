// The gate subset ships first; the full dictionary for the active
// language loads with the console after authentication.
const dictionaries: Partial<Record<Language, { messages: Record<string, string>; namespaces: Record<string, Record<string, string>> }>> = {};

export function initLanguage(language: Language, dict: Record<string, string>, ns: Record<string, Record<string, string>>): void {
  dictionaries[language] = { messages: dict, namespaces: ns };
}

function activeDictionary() {
  return dictionaries[current] ?? dictionaries.id;
}

export type Language = "id" | "en";

export const LANGUAGE_STORAGE_KEY = "muse_connect_language";
// Pre-rebrand storage key, read as a fallback so saved choices survive.
const LEGACY_LANGUAGE_STORAGE_KEY = "muse2gate_language";

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/;

export function storedLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY)
      ?? localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY);
    return saved === "en" ? "en" : "id";
  } catch {
    return "id";
  }
}

let current: Language = storedLanguage();

export function getLanguage(): Language {
  return current;
}

/** BCP 47 tag used for Intl formatting and the document language. */
export function localeTag(language: Language = current): string {
  return language === "en" ? "en-US" : "id-ID";
}

export function languageNamespaces() {
  return activeDictionary()?.namespaces ?? {};
}

/**
 * Switches the UI language, persists it, and reloads so module-level label
 * data (navigation, settings fields, channel names) is rebuilt in the new
 * language. The current path, theme, account, and admin token survive the
 * reload because they live in storage or the URL.
 */
export function setLanguage(next: Language, options: { reload?: boolean } = {}): void {
  if (next === current && options.reload !== false) return;
  current = next;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Storage may be blocked; the reload below still applies the choice
    // only when it could be persisted, so keep the in-memory value either way.
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = localeTag(next);
    document.title = next === "en" ? "Muse Connect console" : "Konsol Muse Connect";
  }
  if (options.reload !== false && typeof location !== "undefined") location.reload();
}

/** Translates a label key, substituting {name} / {0} placeholders. */
export function m2t(key: string, values?: Record<string, unknown>): string {
  const template = activeDictionary()?.messages[key] ?? key;
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    if (value === undefined || value === null) return match;
    return typeof value === "number" ? formatNumber(value) : String(value);
  });
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(localeTag()).format(value);
}

export function dateTimeFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(localeTag(), { hourCycle: "h23", ...options });
}

/** Headers every API request carries so the backend can localize replies. */
export function languageHeaders(): Record<string, string> {
  return {
    "Accept-Language": localeTag(),
    "X-Muse-Connect-Language": current,
  };
}

/** Adds the lang query parameter used by SSE/WebSocket endpoints. */
export function withLanguageQuery(url: URL): URL {
  url.searchParams.set("lang", current);
  return url;
}

export function containsHan(text: string): boolean {
  return HAN.test(text);
}

/**
 * A localized generic message for an HTTP status. Used instead of showing a
 * legacy Mandarin backend detail verbatim; details already written in
 * Indonesian or English pass through unchanged.
 */
export function genericErrorMessage(status: number, detail?: string | null): string {
  if (detail && !containsHan(detail)) return detail;
  if (status === 0) return m2t("errorNetwork");
  if (status === 401) return m2t("errorUnauthorized");
  if (status === 403) return m2t("errorForbidden");
  if (status === 404) return m2t("errorNotFound");
  if (status === 409) return m2t("errorConflict");
  if (status === 422 || status === 400) return m2t("errorValidation");
  if (status === 429) return m2t("errorRateLimit");
  if (status === 502 || status === 503 || status === 504) return m2t("errorUnavailable");
  if (status >= 500) return m2t("errorServer");
  return m2t("errorWithHttp", { 0: status });
}

/**
 * Backend-provided error/status text for display: legacy Mandarin text is
 * replaced with a localized generic message, anything else passes through.
 */
export function localizedBackendText(text: string | null | undefined): string {
  if (!text) return "";
  return containsHan(text) ? m2t("errorGeneric") : text;
}
