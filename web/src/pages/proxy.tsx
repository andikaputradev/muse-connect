import "@/styles/fonts.css";
import { useEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import {
  Activity, AudioLines, CircleCheck, CircleX, Eye, EyeOff, Image, KeyRound, LoaderCircle,
  LockKeyhole, RefreshCw, RotateCcw, Save, Send, Server, ShieldAlert, ShieldCheck, Volume2, Waypoints,
} from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { AlertDialog } from "radix-ui";
import { Badge, Busy, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { useResource } from "@/hooks/use-resource";
import { ApiError, errorText, type ConsoleApi } from "@/lib/api";
import type { ProxyScope, ProxyServiceRuleView, ProxyTestResponse } from "@/lib/contracts";
import {
  defaultNoProxy, proxyDraft, proxyFieldErrors, proxyPayload, proxyRoutePreview, proxyScopes,
  type ProxyDraft, type ProxyDraftRule,
} from "@/lib/proxy-draft";
import { m2t } from "@/lib/language";


const services = {
  muse: { label: m2t("museAiUpstreamGateway"), detail: m2t("noiseXXWebSocketAndMediaDownloads"), icon: Server },
  telegram: { label: "Telegram Bot API", detail: m2t("longPollingAndFileTransfer"), icon: Send },
  stt: { label: m2t("speechToTextSTT"), detail: m2t("openaiCompatibleSpeechToText"), icon: AudioLines },
  tts: { label: m2t("textToSpeechEdgeTts"), detail: m2t("microsoftOnlineTextToSpeech"), icon: Volume2 },
  onebot_media: { label: m2t("qqMediaDownloads"), detail: m2t("downloadOneBotImageVoiceURL"), icon: Image },
} satisfies Record<ProxyScope, { label: string; detail: string; icon: typeof Server }>;

const modes = [
  { id: "default", label: m2t("followTheBigPicture") }, { id: "direct", label: m2t("directConnection") }, { id: "custom", label: m2t("custom") },
] as const;
const fieldClasses = { label: "proxy-field-label", field: "proxy-input-surface", input: "proxy-input-text" };
const urlPlaceholder = m2t("http1270017890");
const errorTitles = { save: m2t("failedToSaveProxySettings"), reset: m2t("restoringDefaultsFailed"), test: m2t("connectivityTestFailed") };
type Operation = keyof typeof errorTitles;

function fieldId(field: "default_proxy" | ProxyScope) {
  return `proxy-address-${field}`;
}

function ConfirmAction({ trigger, title, description, action, onConfirm }: {
  trigger: ReactElement; title: string; description: string; action: string; onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="proxy-dialog-overlay" />
        <AlertDialog.Content className="panel proxy-dialog">
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          <div className="proxy-dialog-actions">
            <AlertDialog.Cancel asChild><Button variant="outline" className="action-button">{m2t("cancel")}</Button></AlertDialog.Cancel>
            <AlertDialog.Action asChild><Button className="action-button" onClick={onConfirm}>{action}</Button></AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function Reveal({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  const reduce = useReducedMotion();
  return (
    <motion.div inert={!present}
      initial={reduce ? false : { opacity: 0, height: 0, overflow: "hidden" }}
      animate={{ opacity: 1, height: "auto", transitionEnd: { overflow: "visible" } }}
      exit={{ opacity: 0, height: 0, overflow: "hidden" }}
      transition={{ duration: reduce ? 0 : 0.25, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

function ProxyToggle({ label, checked, disabled, locked, describedBy, onChange }: {
  label: string; checked: boolean; disabled: boolean; locked?: boolean; describedBy?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Button role="switch" variant="ghost" className="proxy-toggle-row"
      aria-checked={checked} aria-disabled={locked || undefined} aria-describedby={describedBy}
      title={locked ? m2t("youCanDisableThisFeatureAfter") : undefined}
      disabled={disabled} onClick={() => { if (!locked) onChange(!checked); }}>
      <span>{label}</span>
      <span className="proxy-toggle-control" aria-hidden="true">
        {locked && <LockKeyhole size={14} />}
        <span className="proxy-toggle-track"><span /></span>
      </span>
    </Button>
  );
}

function ProxyUrlField({ id, label, value, masked, hasAuth, busy, error, onChange }: {
  id: string; label: string; value: string; masked: string; hasAuth: boolean; busy: boolean; error?: string;
  onChange: (value: string) => void;
}) {
  const editing = value !== masked;
  const showAuth = !editing && hasAuth;
  const [revealed, setRevealed] = useState(false);
  useEffect(() => { if (!editing) setRevealed(false); }, [editing]);
  const VisibilityIcon = revealed ? EyeOff : Eye;
  const visibilityLabel = `${revealed ? m2t("hide") : m2t("show")}${label}`;

  return (
    <div className="proxy-address">
      <Input id={id} label={label} type={editing && !revealed ? "password" : "text"}
        value={value} onChange={onChange} placeholder={urlPlaceholder} readOnly={busy}
        autoComplete="off" autoCapitalize="off" spellCheck={false} error={error}
        aria-describedby={error ? `${id}-error` : showAuth ? `${id}-auth` : undefined}
        classNames={fieldClasses}
        rightIcon={editing && value ? (
          <Button variant="ghost" size="icon" className="proxy-visibility" disabled={busy}
            aria-label={visibilityLabel} title={visibilityLabel} onClick={() => setRevealed(!revealed)}>
            <VisibilityIcon size={16} aria-hidden="true" />
          </Button>
        ) : undefined} />
      {showAuth && <p className="proxy-auth-note" id={`${id}-auth`}>
        <KeyRound size={13} aria-hidden="true" /><span>{m2t("usernameAndPasswordIncludedIfSubmitted")}</span>
      </p>}
    </div>
  );
}

function ServiceRule({ scope, rule, saved, preview, busy, error, onChange }: {
  scope: ProxyScope; rule: ProxyDraftRule; saved: ProxyServiceRuleView;
  preview: ReturnType<typeof proxyRoutePreview>; busy: boolean; error?: string;
  onChange: (rule: ProxyDraftRule) => void;
}) {
  const { label, detail, icon: Icon } = services[scope];
  return (
    <li>
      <div className="service-rule-row">
        <div className="service-rule-identity">
          <span className="icon-tile service-rule-icon"><Icon size={16} strokeWidth={1.75} aria-hidden="true" /></span>
          <div><h3>{label}</h3><p>{detail}</p></div>
        </div>
        <Tabs value={rule.mode} onValueChange={(mode) => { if (mode !== rule.mode) onChange({ ...rule, mode }); }} variant="segment"
          className="service-rule-tabs" labels={{ scrollLeft: m2t("browseRoutesToTheLeft"), scrollRight: m2t("browseRoutingMethodsToTheRight") }}>
          <TabsList className="service-segments" aria-label={m2t("routing", { 0: label })}>
            {modes.map(({ id, label }) => (
              <TabsTrigger key={id} value={id} className="service-segment" disabled={busy}>{label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="service-rule-preview" title={preview.title}><Badge tone={preview.tone}>{preview.label}</Badge></span>
      </div>
      <AnimatePresence initial={false}>
        {rule.mode === "custom" && <Reveal key="custom">
          <div className="service-rule-address">
            <ProxyUrlField id={fieldId(scope)} label={m2t("customProxyAddress")} value={rule.url}
              masked={saved.url_masked} hasAuth={saved.has_auth} busy={busy} error={error}
              onChange={(url) => onChange({ ...rule, url })} />
          </div>
        </Reveal>}
      </AnimatePresence>
    </li>
  );
}

function ProbeResults({ result, draft }: { result: ProxyTestResponse; draft: boolean }) {
  const reduce = useReducedMotion();
  const summary = useRef<HTMLDivElement>(null);
  const ipProbe = result.results.find((probe) => probe.exit_ip && probe.exit_ip === result.exit_ip);
  const outcome = result.ok ? m2t("upstreamConnectivity") : result.results.some((probe) => probe.ok) ? m2t("someDetectionAttemptsFailed") : m2t("detectionFailed");
  useEffect(() => {
    summary.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [result, reduce]);

  return (
    <motion.section className="panel proxy-panel proxy-results" aria-label={m2t("connectivityTestResults")}
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.25, ease: "easeOut" }}>
      <div className="probe-summary" ref={summary} role="status">
        <Badge tone={result.ok ? "success" : "danger"}>{outcome}</Badge>
        <span className="probe-source">{draft ? m2t("draftCheck") : m2t("configurationValidationUponTakingEffect")}</span>
        {result.exit_ip && <span className="probe-exit">
          {ipProbe?.via_proxy === false ? m2t("directlyConnectedExportIP") : m2t("agentExportIP")} <code>{result.exit_ip}</code>
        </span>}
      </div>
      <ul className="probe-list" aria-label={m2t("detectionDetails")}>
        {result.results.map((probe) => {
          const Icon = probe.ok ? CircleCheck : CircleX;
          // Fail-closed probes return before making a request, with no elapsed time or status.
          const blocked = result.proxy_only && !probe.ok && !probe.via_proxy
            && probe.status_code == null && probe.latency_ms == null;
          const statusPrefix = `HTTP ${probe.status_code}，`;
          // Older gateways use a spaced separator before the detail.
          const message = probe.detail.replace(/^(HTTP \d+) \u00b7 /, "$1，");
          const detail = probe.status_code != null && message.startsWith(statusPrefix)
            ? message.slice(statusPrefix.length) : message;
          return (
            <li className="probe-row" key={`${probe.scope}:${probe.target_url}`}>
              <span className="probe-indicator" data-ok={probe.ok}>
                <Icon size={18} aria-hidden="true" /><span className="sr-only">{probe.ok ? m2t("connected2") : m2t("failure")}</span>
              </span>
              <div className="probe-identity"><h3>{probe.label}</h3>{detail && <p>{detail}</p>}</div>
              <div className="probe-route" title={probe.proxy_masked || undefined}>
                <Badge tone={blocked ? "danger" : probe.via_proxy ? "info" : "neutral"}>
                  {blocked ? m2t("intercepted") : probe.via_proxy ? m2t("throughAnAgent") : m2t("directConnection")}
                </Badge>
              </div>
              <div className="probe-metrics">
                {probe.status_code != null && <span>HTTP {probe.status_code}</span>}
                {probe.latency_ms != null && <span>{probe.latency_ms} ms</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}

export function ProxyPage({ api, notify, onUpdated }: { api: ConsoleApi; notify: Notify; onUpdated: () => void }) {
  const resource = useResource(api.proxy);
  const view = resource.data;
  const [edits, setEdits] = useState<ProxyDraft>();
  const [operation, setOperation] = useState<Operation>();
  const [requestError, setRequestError] = useState("");
  const [showValidation, setShowValidation] = useState(false);
  const [result, setResult] = useState<ProxyTestResponse>();
  const saved = view && proxyDraft(view);
  const draft = edits ?? saved;
  const payload = draft && proxyPayload(draft);
  const dirty = !!(payload && saved) && JSON.stringify(payload) !== JSON.stringify(proxyPayload(saved));
  const busy = resource.loading || !!operation;
  const fieldErrors = view && payload ? proxyFieldErrors(payload, view) : {};

  // A failed read keeps the last view and the draft. A new confirmed view replaces both.
  useEffect(() => {
    setEdits(undefined);
    setRequestError("");
    setShowValidation(false);
    setResult(undefined);
  }, [view]);

  function change(changes: Partial<ProxyDraft>) {
    if (!draft || busy) return;
    setEdits({ ...draft, ...changes });
    setRequestError("");
    setResult(undefined);
  }

  async function run(action: Operation) {
    if (busy || !payload || (action === "save" && !dirty)) return;
    setRequestError("");
    const firstInvalid = Object.keys(fieldErrors)[0] as keyof typeof fieldErrors | undefined;
    if (dirty && action !== "reset" && firstInvalid) {
      setShowValidation(true);
      document.getElementById(fieldId(firstInvalid))?.focus();
      if (action === "save") notify({ title: m2t("pleaseCheckTheProxyAddress"), status: "error" });
      return;
    }
    setOperation(action);
    if (action === "test") setResult(undefined);
    try {
      if (action === "test") {
        // Probe the active policy as-is when there are no edits to validate.
        setResult(await api.testProxy(dirty ? payload : undefined));
      } else {
        const response = action === "save" ? await api.updateProxy(payload) : await api.resetProxy();
        if (!response.ok) throw new Error(errorTitles[action]);
        resource.update(() => response.proxy);
        onUpdated();
        notify({ title: action === "save" ? m2t("theProxySettingsHaveBeenSaved") : m2t("theDefaultEnvironmentVariableSettingsHave"), status: "success" });
      }
    } catch (error) {
      const message = errorText(error, m2t("pleaseTryAgain", { 0: errorTitles[action] }));
      setRequestError(message);
      if (action !== "test") notify({ title: errorTitles[action], description: message, status: "error" });
    } finally {
      setOperation(undefined);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("save");
  }

  const refresh = () => void resource.refresh();
  const refreshButton = (
    <Button variant="outline" size="sm" className="action-button" disabled={busy} onClick={dirty ? undefined : refresh}>
      <RefreshCw size={15} className={resource.loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("refresh")}
    </Button>
  );
  const readError = resource.error instanceof ApiError && resource.error.status === 404
    ? m2t("theCurrentServiceDoesNotYet") : errorText(resource.error, m2t("failedToReadProxySettings"));

  return (
    <div className="page proxy-page">
      <PageHeading title={m2t("networkProxy")}
        accent={m2t("heroProxyAccent")} lead={m2t("heroProxyLead")}>
        {view && <Badge tone={view.source === "runtime" ? "info" : "neutral"}>{view.source === "runtime" ? m2t("runtimeConfiguration") : m2t("defaultEnvironmentVariables")}</Badge>}
        <ConfirmAction title={m2t("restoreDefaultSettings")}
          description={m2t("theDefaultEnvironmentVariableSettingsTake", { 0: view?.proxy_only ? m2t("whetherDirectConnectionsAreAllowedWill") : "", 1: dirty ? m2t("unsavedChangesWillBeDiscarded") : "" })}
          action={m2t("restoreDefaults")} onConfirm={() => void run("reset")}
          trigger={<Button variant="ghost" size="sm" className="action-button" disabled={!view || busy}>
            <RotateCcw size={15} className={operation === "reset" ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("restoreDefaults")}
          </Button>} />
        {dirty
          ? <ConfirmAction trigger={refreshButton} title={m2t("refreshProxySettings")}
            description={m2t("reloadTheCurrentlyActiveConfigurationAnd")} action={m2t("refreshSettings")} onConfirm={refresh} />
          : refreshButton}
      </PageHeading>
      {!!resource.error && <Trouble retry={dirty ? undefined : refresh}>{readError}</Trouble>}
      {!view && resource.loading && <Busy>{m2t("readingProxySettings")}</Busy>}
      {view && draft && payload && (
        <form className="proxy-form" onSubmit={save}>
          <div className="proxy-grid">
            <section className="panel proxy-panel proxy-policy" aria-labelledby="proxy-policy-title">
              <div className="section-heading"><ShieldCheck size={19} aria-hidden="true" /><h2 id="proxy-policy-title">{m2t("coreStrategies")}</h2></div>
              <div className="proxy-toggles">
                <ProxyToggle label={m2t("enableProxy")} checked={draft.enabled} disabled={busy}
                  locked={draft.proxy_only && draft.enabled} describedBy={draft.proxy_only && draft.enabled ? "proxy-only-note" : undefined}
                  onChange={(enabled) => change({ enabled })} />
                <ProxyToggle label={m2t("proxyOnlyDirectConnectionsProhibited")} checked={draft.proxy_only} disabled={busy}
                  describedBy={draft.proxy_only ? "proxy-only-note" : undefined}
                  onChange={(proxy_only) => change({ proxy_only, enabled: proxy_only || draft.enabled })} />
                <AnimatePresence initial={false}>
                  {draft.proxy_only && <Reveal key="strict">
                    <div className="proxy-callout" id="proxy-only-note">
                      <ShieldAlert size={17} aria-hidden="true" />
                      <p>{m2t("onceEnabledExceptFor")} <code>NO_PROXY</code>  {m2t("withTheExceptionOfLocalInternal")}<strong>{m2t("noBacktrackingDirectConnectionOnly")}</strong>{m2t("toPreventTheDeviceSReal")}</p>
                    </div>
                  </Reveal>}
                </AnimatePresence>
              </div>
              <ProxyUrlField id={fieldId("default_proxy")} label={m2t("globalDefaultProxyAddress")} value={draft.default_proxy}
                masked={view.default_proxy_masked} hasAuth={view.default_has_auth} busy={busy}
                error={showValidation ? fieldErrors.default_proxy : undefined} onChange={(default_proxy) => change({ default_proxy })} />
              <div className="proxy-exemptions">
                <Input id="proxy-no-proxy" label={m2t("noPROXYLocalExclusionList")} value={draft.no_proxy} readOnly={busy}
                  placeholder={defaultNoProxy} aria-describedby="proxy-no-proxy-help" classNames={fieldClasses}
                  autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(no_proxy) => change({ no_proxy })} />
                <p id="proxy-no-proxy-help">{m2t("separateWithCommasLocalNapCatAnd")}</p>
              </div>
            </section>
            <section className="panel proxy-panel proxy-services" aria-labelledby="proxy-services-title">
              <header className="proxy-section-header">
                <div className="section-heading"><Waypoints size={19} aria-hidden="true" /><h2 id="proxy-services-title">{m2t("serviceSpecificRoutingPolicies")}</h2></div>
                <span>{dirty ? m2t("draftRoutePreview") : m2t("externalRequestPreview")}</span>
              </header>
              <ul className="service-rule-list">
                {proxyScopes.map((scope) => (
                  <ServiceRule key={scope} scope={scope} rule={draft.services[scope]} saved={view.services[scope]}
                    preview={proxyRoutePreview(view, payload, scope, dirty)} busy={busy}
                    error={showValidation ? fieldErrors[scope] : undefined}
                    onChange={(rule) => change({ services: { ...draft.services, [scope]: rule } })} />
                ))}
              </ul>
            </section>
          </div>
          <section className="panel proxy-panel proxy-action-bar" aria-labelledby="proxy-diagnostics-title">
            <div className="proxy-action-line">
              <div className="proxy-section-header">
                <div className="section-heading"><Activity size={19} aria-hidden="true" /><h2 id="proxy-diagnostics-title">{m2t("connectivityTesting")}</h2></div>
                <span role="status">{dirty && <Badge tone="warning">{m2t("changesNotSaved")}</Badge>}</span>
              </div>
              <div className="proxy-actions">
                <Button variant="outline" className="action-button proxy-test-button" disabled={busy}
                  title={dirty ? m2t("checkForUnsavedDrafts") : m2t("checkForActiveConfigurations")}
                  aria-busy={operation === "test"} onClick={() => void run("test")}>
                  {operation === "test" ? <><LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />{m2t("checking")}</>
                    : m2t("testConnectivityWithTheCurrentConfiguration")}
                </Button>
                <Button type="submit" className="action-button proxy-save-button" disabled={!dirty || busy} aria-busy={operation === "save"}>
                  {operation === "save" ? <><LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />{m2t("saving")}</>
                    : <><Save size={15} aria-hidden="true" />{m2t("saveAndApplyImmediately")}</>}
                </Button>
              </div>
            </div>
            {requestError && <Trouble>{requestError}</Trouble>}
          </section>
          <AnimatePresence>{result && <ProbeResults key="probes" result={result} draft={dirty} />}</AnimatePresence>
        </form>
      )}
    </div>
  );
}
