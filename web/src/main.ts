import "./styles/gate.css";
import {
  ACCOUNT_KEY, ApiError, errorText, health, initialConsoleData, TOKEN_KEY, verify, type InitialConsoleData,
} from "./lib/gate-api";
import { gateMessagesEn, gateMessagesId } from "./lib/gate-messages";
import { getLanguage, initLanguage, m2t, setLanguage, storedLanguage, type Language } from "./lib/language";
import type { Health } from "./lib/contracts";
import type { AccountDrafts } from "./pages/chat";

const language = storedLanguage();
initLanguage(language, language === "en" ? gateMessagesEn : gateMessagesId, {});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing root element");
const root: HTMLElement = rootElement;

const drafts: AccountDrafts = new Map();
let healthInfo: Health | undefined;
let unmountConsole: (() => void) | undefined;
let consoleLoad: Promise<typeof import("./console-entry")> | undefined;

function storageGet(kind: "localStorage" | "sessionStorage", key: string): string | null {
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}

function storageSet(kind: "localStorage" | "sessionStorage", key: string, value: string): void {
  try {
    window[kind].setItem(key, value);
  } catch {
    return;
  }
}

function storageRemove(kind: "localStorage" | "sessionStorage", key: string): void {
  try {
    window[kind].removeItem(key);
  } catch {
    return;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

type IconNode = Array<[string, Record<string, string>]>;

const ICONS: Record<string, IconNode> = {
  keyRound: [
    ["path", { d: "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" }],
    ["circle", { cx: "16.5", cy: "7.5", r: ".5", fill: "currentColor" }],
  ],
  arrowRight: [
    ["path", { d: "M5 12h14" }],
    ["path", { d: "m12 5 7 7-7 7" }],
  ],
  loader: [["path", { d: "M21 12a9 9 0 1 1-6.219-8.56" }]],
  refresh: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
    ["path", { d: "M21 3v5h-5" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
    ["path", { d: "M8 16H3v5" }],
  ],
  alert: [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["line", { x1: "12", x2: "12", y1: "8", y2: "12" }],
    ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16" }],
  ],
  languages: [
    ["path", { d: "m5 8 6 6" }],
    ["path", { d: "m4 14 6-6 2-3" }],
    ["path", { d: "M2 5h12" }],
    ["path", { d: "M7 2h1" }],
    ["path", { d: "m22 22-5-10-5 10" }],
    ["path", { d: "M14 18h6" }],
  ],
};

function icon(name: string, size: number, className?: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  for (const [tag, attrs] of ICONS[name] ?? []) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    svg.append(node);
  }
  return svg;
}

function languageSwitcher(): HTMLElement {
  const current = getLanguage();
  const group = el("div", "language-switcher");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", m2t("languageLabel"));
  group.append(icon("languages", 16));
  for (const id of ["id", "en"] as Language[]) {
    const label = id.toUpperCase();
    const button = el("button", undefined, label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(current === id));
    button.setAttribute("aria-label", `${m2t("languageLabel")}: ${label}`);
    button.dataset.active = String(current === id);
    button.addEventListener("click", () => setLanguage(id));
    group.append(button);
  }
  return group;
}

function renderGate(panel: HTMLElement): void {
  const layout = el("main", "gate-layout");
  const card = el("section", "gate-card");
  card.setAttribute("aria-labelledby", "gate-title");
  const brand = el("div", "gate-brand");
  const brandTop = el("div", "gate-brand-top");
  const mark = el("img", "brand-mark gate-mark");
  mark.src = "/muse-connect-logo.svg";
  mark.width = 36;
  mark.height = 36;
  mark.alt = m2t("logoAlt");
  brandTop.append(mark, languageSwitcher());
  const title = el("h1");
  title.id = "gate-title";
  title.append(document.createTextNode("Muse"), el("span", "gate-title-accent", " Connect"));
  const features = el("ul", "gate-features");
  for (const key of ["gateFeatureOps", "gateFeatureConn", "gateFeatureLang"]) {
    features.append(el("li", undefined, m2t(key)));
  }
  brand.append(brandTop, el("p", "gate-eyebrow", m2t("brandTagline")), title, features);
  const panelWrap = el("div", "gate-panel");
  panelWrap.append(panel);
  card.append(brand, panelWrap);
  layout.append(card);
  root.replaceChildren(layout);
}

function busyPanel(text: string): HTMLElement {
  const busy = el("div", "busy-state");
  busy.setAttribute("role", "status");
  busy.append(icon("loader", 18, "gate-spin"), document.createTextNode(text));
  return busy;
}

function troublePanel(text: string, retry?: () => void): HTMLElement {
  const wrap = el("div");
  const trouble = el("div", "trouble");
  trouble.setAttribute("role", "alert");
  trouble.append(icon("alert", 17), el("span", undefined, text));
  wrap.append(trouble);
  if (retry) {
    const button = el("button", "gate-retry");
    button.type = "button";
    button.append(icon("refresh", 16), document.createTextNode(m2t("retry")));
    button.addEventListener("click", retry);
    wrap.append(button);
  }
  return wrap;
}

function startConsoleLoad(): Promise<typeof import("./console-entry")> {
  consoleLoad ??= (async () => {
    const dictPromise = language === "en"
      ? import("./lib/messages-en").then((m) => ({ messages: m.enMessages, namespaces: m.enNamespaces }))
      : import("./lib/messages-id").then((m) => ({ messages: m.idMessages, namespaces: m.idNamespaces }));
    // Register the dictionary before the console modules run: some label tables
    // call m2t() while loading and would otherwise show raw keys.
    const dict = await dictPromise;
    initLanguage(language, dict.messages, dict.namespaces);
    return import("./console-entry");
  })();
  return consoleLoad;
}

function leaveConsole(signInError: string): void {
  unmountConsole?.();
  unmountConsole = undefined;
  drafts.clear();
  storageRemove("sessionStorage", ACCOUNT_KEY);
  storageRemove("localStorage", TOKEN_KEY);
  renderSignIn(signInError);
}

async function enterConsole(token: string, initial?: Promise<InitialConsoleData>): Promise<void> {
  if (!healthInfo) return;
  renderGate(busyPanel(m2t("loadingPage")));
  try {
    const [entry, initialData] = await Promise.all([startConsoleLoad(), initial?.catch(() => undefined)]);
    unmountConsole = entry.mountConsole(root, {
      initialStatus: initialData?.status,
      initialAccounts: initialData?.accounts,
      healthInfo,
      token,
      drafts,
      onLogout: () => leaveConsole(""),
      onExpired: () => leaveConsole(m2t("theAdministratorTokenHasExpiredPlease")),
    });
  } catch (error) {
    renderGate(troublePanel(errorText(error, m2t("loadingPage")), () => void enterConsole(token)));
  }
}

function renderSignIn(initialError: string): void {
  const wrap = el("div");
  const form = el("form", "gate-form");
  const label = el("label", undefined, m2t("adminToken"));
  label.htmlFor = "admin-token";
  const field = el("div", "token-field");
  const input = el("input");
  input.id = "admin-token";
  input.type = "password";
  input.autocomplete = "current-password";
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.required = true;
  input.autofocus = true;
  field.append(icon("keyRound", 18), input);
  const errorSlot = el("div");
  const submit = el("button", "gate-submit bg-primary");
  submit.type = "submit";
  submit.disabled = true;
  const submitText = el("span", undefined, m2t("enterConsole"));
  submit.append(submitText, icon("arrowRight", 17));
  form.append(label, field, errorSlot, submit, el("p", "gate-note", m2t("loginNote")));

  let busy = false;
  const showError = (message: string) => {
    errorSlot.replaceChildren();
    input.setAttribute("aria-invalid", String(Boolean(message)));
    if (message) {
      const error = el("p", "field-error", message);
      error.id = "token-error";
      error.setAttribute("role", "alert");
      errorSlot.append(error);
      input.setAttribute("aria-describedby", "token-error");
    } else {
      input.removeAttribute("aria-describedby");
    }
  };
  showError(initialError);
  input.addEventListener("input", () => {
    showError("");
    submit.disabled = busy || !input.value.trim();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const candidate = input.value.trim();
    if (!candidate || busy) return;
    busy = true;
    showError("");
    input.readOnly = true;
    submit.disabled = true;
    submitText.textContent = m2t("verifying");
    submit.replaceChildren(submitText, icon("loader", 16, "gate-spin"));
    void startConsoleLoad().catch(() => undefined);
    const initial = initialConsoleData(candidate);
    void (async () => {
      try {
        const result = await verify(candidate);
        if (!result.ok) throw new ApiError(401, m2t("theAdministratorTokenIsInvalid"));
        storageSet("localStorage", TOKEN_KEY, candidate);
        await enterConsole(candidate, initial);
      } catch (failure) {
        busy = false;
        input.readOnly = false;
        submit.disabled = !input.value.trim();
        submitText.textContent = m2t("enterConsole");
        submit.replaceChildren(submitText, icon("arrowRight", 17));
        showError(failure instanceof ApiError && failure.status === 401
          ? m2t("theAdministratorTokenIsInvalidPlease")
          : errorText(failure, m2t("verificationFailedPleaseTryAgain")));
        input.focus();
      }
    })();
  });

  const head = el("div", "gate-panel-head");
  const tile = el("span", "gate-icon-tile");
  tile.append(icon("keyRound", 20));
  head.append(tile, el("h2", "gate-heading", m2t("loginTitle")));
  wrap.className = "gate-signin";
  wrap.append(head, el("p", "gate-subtitle", m2t("loginSubtitle")), form);
  renderGate(wrap);
  input.focus();
}

async function boot(): Promise<void> {
  renderGate(busyPanel(m2t("checkingServiceStatus")));
  try {
    const result = await health();
    if (!result.ok) throw new ApiError(503, m2t("theMuseConnectServiceIsNotReady"));
    healthInfo = result;
    const saved = result.auth_required ? storageGet("localStorage", TOKEN_KEY) : null;
    if (!result.auth_required) {
      await enterConsole("");
      return;
    }
    if (saved) {
      void startConsoleLoad().catch(() => undefined);
      const initial = initialConsoleData(saved);
      try {
        if (!(await verify(saved)).ok) throw new ApiError(401, m2t("theAdministratorTokenIsInvalid"));
        await enterConsole(saved, initial);
        return;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        storageRemove("localStorage", TOKEN_KEY);
        renderSignIn(m2t("theSavedTokenHasExpiredPlease"));
        return;
      }
    }
    renderSignIn("");
  } catch (error) {
    renderGate(troublePanel(
      errorText(error, m2t("failedToCheckTheServiceStatus")),
      () => void boot(),
    ));
  }
}

void boot();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
