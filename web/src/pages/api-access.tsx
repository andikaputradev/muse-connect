import "@/styles/fonts.css";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import {
  AlertCircle, Braces, ChevronLeft, ChevronRight, Copy, Files, KeyRound, Layers3, LoaderCircle, Plug, RefreshCw,
  SquareTerminal, Trash2, Waypoints,
} from "lucide-react";
import { AlertDialog } from "radix-ui";
import { copyText } from "@/components/console/copy";
import { Badge, Busy, PageHeading, EmptyState, Trouble, type Notify } from "@/components/console/primitives";
import { ConsoleSelect } from "@/components/console/select";
import { Button, ButtonLink } from "@/components/motion/button/base";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { useResource } from "@/hooks/use-resource";
import { ApiError, errorText, type ConsoleApi } from "@/lib/api";
import type { CompatSession, CompatStatus, SettingsView } from "@/lib/contracts";
import { fileSize, stampLabel } from "@/lib/presentation";
import { compatModeLabels } from "@/lib/settings-fields";
import { m2t } from "@/lib/language";


const examples = [
  { id: "claude", label: "Claude Code" },
  { id: "openai", label: m2t("openaiCompatible") },
  { id: "curl", label: "curl" },
  { id: "files", label: m2t("fileUpload") },
  { id: "multipart", label: "Multipart" },
  { id: "conversation", label: m2t("sessionReuse") },
  { id: "tools", label: m2t("toolCalls2") },
] as const;
const tabLabels = { scrollLeft: m2t("scrollLeftToViewTheIntegration"), scrollRight: m2t("scrollRightToViewConnectionExamples") };
const protocolLabels = { openai: "OpenAI", anthropic: "Anthropic", responses: "Responses" };
const keyPlaceholder = "YOUR_API_KEY";
type Example = typeof examples[number]["id"];
type FeatureSettings = Pick<SettingsView["api"], "files_enabled" | "conversations_enabled">;
type SessionAction = { kind: "delete"; key: string } | { kind: "cleanup"; all: boolean };

function ApiStatus({ status }: { status: CompatStatus }) {
  const { stats, files } = status;
  return <section className="info-snapshot api-snapshot" aria-label={m2t("apiStatus")}>
    <dl className="panel info-kpi-grid">
      <div className="info-kpi">
        <dt><Plug size={16} aria-hidden="true" />{m2t("apiStatus2")}</dt>
        <dd>
          <Badge tone={status.enabled ? "success" : "neutral"}>{status.enabled ? m2t("enabled") : m2t("disabled2")}</Badge>
          <p className="info-kpi-detail">{m2t("toolCalls2")}: {status.tools_enabled ? m2t("enabled") : m2t("disabled2")}</p>
        </dd>
      </div>
      <div className="info-kpi">
        <dt><Waypoints size={16} aria-hidden="true" />{m2t("defaultSessionMode")}</dt>
        <dd><Badge tone="info">{compatModeLabels[status.default_mode]}</Badge></dd>
      </div>
      <div className="info-kpi">
        <dt><KeyRound size={16} aria-hidden="true" />{m2t("key")}</dt>
        <dd>
          <Badge tone={status.keys_configured ? "success" : "neutral"}>{status.keys_configured ? m2t("configured") : m2t("notConfigured")}</Badge>
          {!status.keys_configured && <p className="info-kpi-detail">
            {status.admin_token_configured ? <>{m2t("usage")} <code className="technical">ADMIN_TOKEN</code></>
              : <><code className="technical">ADMIN_TOKEN</code> {m2t("notConfiguredEither")}</>}
          </p>}
        </dd>
      </div>
      <div className="info-kpi">
        <dt><Braces size={16} aria-hidden="true" />{m2t("totalNumberOfRequests")}</dt>
        <dd>
          <span className="info-kpi-value">{stats.requests_total}</span>
          <p className="info-kpi-detail info-counts"><span>{m2t("inProgress2")} {stats.active_requests}</span><span>{m2t("error")} {stats.errors_total}</span></p>
          <p className="info-kpi-detail info-counts"><span>{m2t("globalRateLimit")} {stats.rate_limited_total}</span><span>{m2t("statRetried")} {stats.retried_total}</span></p>
        </dd>
      </div>
      <div className="info-kpi api-file-kpi">
        <dt><Files size={16} aria-hidden="true" />{m2t("uploadFile")}</dt>
        <dd><span className="info-kpi-value">{files.count}</span><span className="info-kpi-detail">{fileSize(files.bytes)}</span></dd>
      </div>
    </dl>
  </section>;
}

function ConfigCopy({ label, value, notify }: { label: string; value: string; notify: Notify }) {
  return <Button variant="outline" size="sm" className="action-button" aria-label={m2t("copy2", { 0: label })}
    onClick={() => void copyText(value, m2t("hasBeenCopied", { 0: label }), notify)}>
    <Copy size={14} aria-hidden="true" />{m2t("copy")}
  </Button>;
}

function ApiConfig({ features, notify }: { features?: FeatureSettings; notify: Notify }) {
  const origin = window.location.origin;
  const openai = `${origin}/v1`;
  const chat = `${openai}/chat/completions`;
  const filesNote = features?.files_enabled === false ? m2t("fileUploadsHaveBeenDisabledYou") : undefined;
  const disabledNotes: Partial<Record<Example, string>> = {
    files: filesNote,
    multipart: filesNote,
    conversation: features?.conversations_enabled === false ? m2t("conversationIdHasBeenDisabledYou") : undefined,
  };
  const snippets = {
    claude: [
      { label: "Bash / Zsh", value: `export ANTHROPIC_BASE_URL="${origin}"
export ANTHROPIC_AUTH_TOKEN=${keyPlaceholder}
export ANTHROPIC_MODEL=muse-side
export ANTHROPIC_SMALL_FAST_MODEL=muse-ephemeral
claude` },
      { label: "PowerShell", value: `$env:ANTHROPIC_BASE_URL = "${origin}"
$env:ANTHROPIC_AUTH_TOKEN = "${keyPlaceholder}"
$env:ANTHROPIC_MODEL = "muse-side"
$env:ANTHROPIC_SMALL_FAST_MODEL = "muse-ephemeral"
claude` },
    ],
    openai: [
      { label: "OpenAI Python SDK", value: m2t("fromOpenaiImportOpenAIClientOpenAI", { 0: openai, 1: keyPlaceholder }) },
    ],
    curl: [
      { label: "Chat Completions", value: m2t("curlHAuthorizationBearerHContent", { 0: chat, 1: keyPlaceholder }) },
      { label: "Messages", value: m2t("curlV1MessagesHXApi", { 0: origin, 1: keyPlaceholder }) },
    ],
    files: [
      { label: m2t("uploadAFileAndGetIts"), value: `curl "${openai}/files" \\
  -H 'Authorization: Bearer ${keyPlaceholder}' \\
  -F file=@prompt.md -F purpose=user_data` },
      { label: m2t("quoteInAMessage"), value: m2t("replaceFileXxxxWithTheID", { 0: chat, 1: keyPlaceholder }) },
      { label: m2t("orUseTheMuseFilesExtension"), value: m2t("replaceFileXxxxWithTheID2", { 0: chat, 1: keyPlaceholder }) },
    ],
    multipart: [
      { label: "Chat Completions (multipart/form-data)", value: m2t("toolsJsonStoresAnArrayOf", { 0: chat, 1: keyPlaceholder }) },
    ],
    conversation: [
      { label: m2t("resumeTheConversationUsingConversationId"), value: m2t("useTheConversationIdFromThe", { 0: chat, 1: keyPlaceholder }) },
    ],
    tools: [
      { label: m2t("specifyAToolAndDisableParallel"), value: m2t("curlHAuthorizationBearerHContent2", { 0: chat, 1: keyPlaceholder }) },
    ],
  } satisfies Record<Example, { label: string; value: string }[]>;

  return <section className="panel api-panel api-config" aria-labelledby="api-config-title">
    <Tabs<Example> defaultValue="claude" variant="segment" labels={tabLabels}>
      <header className="api-section-head">
        <div className="section-heading"><SquareTerminal size={19} aria-hidden="true" /><h2 id="api-config-title">{m2t("accessConfiguration")}</h2></div>
        <TabsList className="api-tab-track" wrapperClassName="api-tab-rail" aria-label={m2t("integrationExamples")}>
          {examples.map(({ id, label }) => <TabsTrigger key={id} value={id} className="api-tab">{label}</TabsTrigger>)}
        </TabsList>
      </header>
      <div className="api-url-grid">
        {[[m2t("openaiCompatible"), openai], ["Anthropic / Claude Code", origin]].map(([label, value]) => (
          <div className="api-url" key={label}>
            <div><strong>{label} Base URL</strong><code className="technical">{value}</code></div>
            <ConfigCopy label={`${label} Base URL`} value={value} notify={notify} />
          </div>
        ))}
      </div>
      <p className="api-supporting">{m2t("replace2")} <code>{keyPlaceholder}</code> {m2t("withYourAPIKeyIfNo")} <code>ADMIN_TOKEN</code>.</p>
      {examples.map(({ id }) => <TabsContent key={id} value={id} className="api-snippet-pane">
        {disabledNotes[id] && <p className="api-supporting api-snippet-note">{disabledNotes[id]}</p>}
        <div className="api-snippet-grid" data-pair={snippets[id].length > 1}>
          {snippets[id].map(({ label, value }) => <div className="api-preview" key={label}>
            <div className="api-preview-bar"><span>{label}</span><ConfigCopy label={m2t("example", { 0: label })} value={value} notify={notify} /></div>
            <pre className="api-code"><code>{value}</code></pre>
          </div>)}
        </div>
      </TabsContent>)}
    </Tabs>
  </section>;
}

function ApiModels({ models }: { models: CompatStatus["models"] }) {
  return <section className="panel api-panel api-models" aria-labelledby="api-models-title">
    <div className="section-heading"><Braces size={19} aria-hidden="true" /><h2 id="api-models-title">{m2t("modelAndConversationPatterns")}</h2></div>
    <p className="api-supporting">{m2t("sideConversationsAreIsolatedByClient")}</p>
    {models.length ? <table className="api-model-table" aria-labelledby="api-models-title">
      <thead><tr><th scope="col">{m2t("modelID")}</th><th scope="col">{m2t("mode")}</th><th scope="col">{m2t("note")}</th></tr></thead>
      <tbody>
        {models.map(({ id, mode, description }) => <tr key={id}>
          <th scope="row"><code className="technical">{id}</code></th>
          <td>{mode === "default" ? m2t("useTheDefault") : compatModeLabels[mode]}</td>
          <td>{description}</td>
        </tr>)}
      </tbody>
    </table> : <p className="api-supporting">{m2t("noModelsAreCurrentlyAvailable")}</p>}
    <dl className="api-header-hints api-supporting">
      <div><dt><code>X-Muse-Mode</code></dt><dd>{m2t("overrideSessionMode")}<code>side</code>, <code>main</code>  {m2t("or")} <code>ephemeral</code>.</dd></div>
      <div><dt><code>X-Muse-Session</code></dt><dd>{m2t("enterTheConversationIDToContinue")}</dd></div>
    </dl>
  </section>;
}

function ConfirmRemoval({ trigger, name, onConfirm }: { trigger: ReactElement; name?: string; onConfirm: () => void }) {
  const confirmed = useRef(false);
  return <AlertDialog.Root>
    <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
    <AlertDialog.Portal>
      <AlertDialog.Overlay className="acp-dialog-overlay" />
      <AlertDialog.Content className="panel acp-dialog" onCloseAutoFocus={(event) => {
        if (!confirmed.current) return;
        confirmed.current = false;
        event.preventDefault();
        document.getElementById("api-sessions-title")?.focus({ preventScroll: true });
      }}>
        <AlertDialog.Title>{name ? m2t("deleteAnAPISession") : m2t("clearAllAPISessions")}</AlertDialog.Title>
        <AlertDialog.Description>{name
          ? m2t("theAPISessionForWillBe", { 0: name })
          : m2t("theAPISessionAndExpiredUploaded")}</AlertDialog.Description>
        <div className="acp-dialog-actions">
          <AlertDialog.Cancel asChild><Button variant="outline" className="action-button">{m2t("cancel")}</Button></AlertDialog.Cancel>
          <AlertDialog.Action asChild>
            <Button variant="outline" className="action-button acp-confirm" onClick={() => {
              confirmed.current = true;
              onConfirm();
            }}>{name ? m2t("deleteConversation") : m2t("clearAll")}</Button>
          </AlertDialog.Action>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}

function SessionIdCopy({ id, label, name, notify }: { id: string; label: string; name: string; notify: Notify }) {
  const technical = label === "conversation_id";
  const suffix = technical ? ` ${label}` : label;
  return <Button variant="ghost" size="sm" className="api-session-id" title={id} aria-label={m2t("copyOf", { 0: name, 1: suffix })}
    onClick={() => void copyText(id, m2t("hasBeenCopied2", { 0: suffix }), notify)}>
    <span className={technical ? "technical" : undefined}>{label}</span>
    <code>{id}</code><Copy size={13} aria-hidden="true" />
  </Button>;
}

const sessionPageSizeOptions = [["10", m2t("n10ItemsPerPage")], ["20", m2t("n20ItemsPerPage")], ["50", m2t("n50ItemsPerPage")]] as const;

function ApiSessions({ sessions, total, page, pageSize, totalPages, busy, operation, notify, onRun, onPage, onPageSize }: {
  sessions: CompatSession[]; total: number; page: number; pageSize: number; totalPages: number;
  busy: boolean; operation?: SessionAction; notify: Notify;
  onRun: (action: SessionAction) => void; onPage: (page: number) => void; onPageSize: (size: number) => void;
}) {
  const cleaningIdle = operation?.kind === "cleanup" && !operation.all;
  const cleaningAll = operation?.kind === "cleanup" && operation.all;
  const CleanupIcon = cleaningAll ? LoaderCircle : Trash2;
  return <section className="panel api-panel api-sessions" aria-labelledby="api-sessions-title">
    <header className="api-section-head">
      <div className="section-heading">
        <Layers3 size={19} aria-hidden="true" />
        <h2 id="api-sessions-title" tabIndex={-1}>{m2t("apiSideConversations")}</h2>
        {total > 0 && <Badge tone="neutral">{total}  {m2t("items2")}</Badge>}
      </div>
      <div className="page-actions">
        <Button variant="outline" size="sm" className="action-button" disabled={busy} aria-busy={cleaningIdle}
          onClick={() => onRun({ kind: "cleanup", all: false })}>
          {cleaningIdle && <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />}{m2t("cleanUpIdle")}
        </Button>
        <ConfirmRemoval onConfirm={() => onRun({ kind: "cleanup", all: true })}
          trigger={<Button variant="outline" size="sm" className="action-button" disabled={busy || !total} aria-busy={cleaningAll}>
            <CleanupIcon size={15} className={cleaningAll ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("clearAll")}
          </Button>} />
      </div>
    </header>
    {sessions.length ? <>
      <ul className="api-session-list">
        {sessions.map((session) => {
          const { conversation_key: key, conversation_id: conversationId, session_id: id,
            title, mode, protocol, model, client, turns, last_used_at: used } = session;
          const name = title || m2t("untitledChat");
          const removing = operation?.kind === "delete" && operation.key === key;
          return <li className="api-session-row" key={key}>
            <div className="api-session-name">
              <h3>{name}</h3>
              <div className="api-session-key"><span>{m2t("sessionKey")}</span><code title={key}>{key}</code></div>
              {(id || conversationId) && <div className="api-session-ids">
                {id && <SessionIdCopy id={id} label={m2t("sessionID")} name={name} notify={notify} />}
                {conversationId && <SessionIdCopy id={conversationId} label="conversation_id" name={name} notify={notify} />}
              </div>}
            </div>
            <dl className="api-session-meta">
              <div><dt>{m2t("mode")}</dt><dd>{compatModeLabels[mode]}</dd></div>
              <div><dt>{m2t("client")}</dt><dd>{client || "—"}</dd></div>
              <div><dt>{m2t("model")}</dt><dd><code>{model}</code></dd></div>
              <div><dt>{m2t("protocol")}</dt><dd>{protocolLabels[protocol]}</dd></div>
              <div><dt>{m2t("numberOfRounds")}</dt><dd>{turns}</dd></div>
              <div><dt>{m2t("recentlyUsed")}</dt><dd><time dateTime={used}>{stampLabel(used)}</time></dd></div>
            </dl>
            <ConfirmRemoval name={name} onConfirm={() => onRun({ kind: "delete", key })}
              trigger={<Button variant="outline" size="sm" className="action-button api-session-delete"
                disabled={busy} aria-busy={removing} aria-label={m2t("delete3", { 0: name })}>
                {removing && <LoaderCircle size={14} className="motion-safe:animate-spin" aria-hidden="true" />}{m2t("delete2")}
              </Button>} />
          </li>;
        })}
      </ul>
      {total > 0 && <nav className="pagination-bar" aria-label={m2t("apiSideBranchConversationPagination")}>
        <span className="pagination-info">{m2t("page")} {page} / {totalPages}  {m2t("of")} {total}  {m2t("items")}</span>
        <div className="pagination-controls">
          <ConsoleSelect label={m2t("itemsPerPage")} value={String(pageSize)} options={sessionPageSizeOptions}
            disabled={busy} onChange={(value) => onPageSize(Number(value))} />
          <Button variant="outline" size="sm" className="action-button" disabled={busy || page <= 1}
            onClick={() => onPage(page - 1)} aria-label={m2t("previousPage")}>
            <ChevronLeft size={14} aria-hidden="true" />{m2t("previousPage")}
          </Button>
          <Button variant="outline" size="sm" className="action-button" disabled={busy || page >= totalPages}
            onClick={() => onPage(page + 1)} aria-label={m2t("nextPage")}>

            {m2t("nextPage")}<ChevronRight size={14} aria-hidden="true" />
          </Button>
        </div>
      </nav>}
    </> : <EmptyState title={m2t("noAPISessionsAtThisTime")} icon={<Layers3 size={22} aria-hidden="true" />}>

      {m2t("afterInitiatingAConversationThroughThe")}
    </EmptyState>}
  </section>;
}

export function ApiAccessPage({ api, notify, go }: { api: ConsoleApi; notify: Notify; go: (page: "settings" | "cookie") => void }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const loadCompat = useCallback(
    (signal: AbortSignal) => api.compatStatus(signal, { page, pageSize }),
    [api, page, pageSize],
  );
  const { data, error, loading, refresh, update } = useResource(loadCompat);
  const { data: settings, refresh: refreshSettings } = useResource(api.getSettings);
  const [operation, setOperation] = useState<SessionAction>();
  const busy = loading || !!operation;
  const manageDisabled = busy || !!error;
  const total = data?.sessions_total ?? data?.sessions.length ?? 0;
  const totalPages = data?.sessions_total_pages ?? Math.max(1, Math.ceil(total / pageSize));
  const activePage = Math.min(page, totalPages);

  useEffect(() => {
    if (!loading && data?.sessions_total_pages && page > data.sessions_total_pages) {
      setPage(data.sessions_total_pages);
    }
  }, [loading, data?.sessions_total_pages, page]);

  async function run(action: SessionAction) {
    if (manageDisabled) return;
    setOperation(action);
    try {
      if (action.kind === "delete") {
        const result = await api.deleteCompatSession(action.key);
        if (!result.ok || result.conversation_key !== action.key) throw new ApiError(0, m2t("theServiceHasNotBeenConfirmed"));
        const remainingOnPage = (data?.sessions.length ?? 1) - 1;
        update((status) => status && {
          ...status,
          sessions: status.sessions.filter(({ conversation_key }) => conversation_key !== action.key),
          sessions_total: Math.max(0, (status.sessions_total ?? status.sessions.length) - (result.removed ? 1 : 0)),
        });
        notify({ title: result.removed ? m2t("deletedAPISession") : m2t("thisAPISessionNoLongerExists"), status: "success" });
        if (remainingOnPage <= 0 && page > 1) {
          setPage((current) => Math.max(1, current - 1));
          return;
        }
      } else {
        const result = await api.cleanupCompat(action.all);
        if (!result.ok) throw new ApiError(0, m2t("theServiceHasNotBeenConfirmed2"));
        notify({ title: m2t("apiCleanupComplete"), description: m2t("sessionsAndFilesHaveBeenCleared", { 0: result.removed, 1: result.files_removed }), status: "success" });
        if (page !== 1) {
          setPage(1);
          return;
        }
      }
      await refresh();
    } catch (failure) {
      notify({ title: action.kind === "delete" ? m2t("failedToDeleteTheAPISession") : m2t("failedToClearTheAPISession"),
        description: errorText(failure), status: "error" });
    } finally {
      setOperation(undefined);
    }
  }

  return <div className="page api-access-page">
    <PageHeading title={m2t("apiIntegration")} accent={m2t("heroApiAccent")} lead={m2t("heroApiLead")}>
      <Button variant="outline" size="sm" className="action-button" onClick={() => go("cookie")}>
        <Waypoints size={15} />{m2t("accounts")}
      </Button>
      <Button variant="outline" size="sm" className="action-button" disabled={busy} aria-busy={loading}
        onClick={() => { void refresh(); void refreshSettings(); }}>
        <RefreshCw size={15} className={loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("refreshStatus")}
      </Button>
    </PageHeading>
    <div className="api-sections">
      {!!error && <Trouble retry={() => void refresh()}>{errorText(error, m2t("failedToReadTheAPIStatus"))}</Trouble>}
      {!data && loading && <Busy>{m2t("readingAPIStatus")}</Busy>}
      {data && <ApiStatus status={data} />}
      {data && !data.enabled && <div className="api-disabled">
        <AlertCircle size={18} aria-hidden="true" />
        <p>{m2t("onceYouEnableItUnderAPI")}</p>
        <ButtonLink href="/settings" variant="outline" size="sm" className="action-button" onClick={(event) => {
          if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          go("settings");
        }}>{m2t("goToSettings")}</ButtonLink>
      </div>}
      <ApiConfig features={settings?.api} notify={notify} />
      {data && <>
        <ApiModels models={data.models} />
        <ApiSessions sessions={data.sessions} total={total} page={activePage} pageSize={pageSize} totalPages={totalPages}
          busy={manageDisabled} operation={operation} notify={notify} onRun={(action) => void run(action)}
          onPage={setPage} onPageSize={(next) => { setPageSize(next); setPage(1); }} />
      </>}
    </div>
  </div>;
}
