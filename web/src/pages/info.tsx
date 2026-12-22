import "@/styles/fonts.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import {
  Activity, ArrowUpRight, BookOpenText, Check, Clock3, Copy, Download, FileText, FolderOpen, KeyRound, Mail,
  MessagesSquare, Network, Plug, RefreshCw, Search, Server, Target, Upload, UserRound,
} from "lucide-react";
import { Badge, Busy, EmptyState, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { writeClipboard } from "@/components/console/copy";
import { ConsoleSelect } from "@/components/console/select";
import { Button, ButtonLink, type ButtonLinkProps } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { sessionKey } from "@/hooks/use-live-activity";
import { useResource, type Resource } from "@/hooks/use-resource";
import { ApiError, errorText, type ConsoleApi } from "@/lib/api";
import type {
  InfoOverview, MuseActivityInfo, MuseConnectorInfo, MuseFileInfo, MuseGoalInfo, MuseMailInfo,
  MuseSearchHit, MuseTaskInfo, SessionId,
} from "@/lib/contracts";
import { channelLabel, sessionTitle, stampLabel } from "@/lib/presentation";
import { m2t } from "@/lib/language";


const tabs = [
  { id: "tasks", label: m2t("scheduledTasks") },
  { id: "goals", label: m2t("personalGoals") },
  { id: "mail", label: "Muse Mail" },
  { id: "connectors", label: m2t("externalConnectors") },
  { id: "activity", label: m2t("cloudUpdates") },
  { id: "files", label: m2t("sessionFiles") },
  { id: "search", label: m2t("searchHistory") },
] as const;
type InfoTab = typeof tabs[number]["id"];
type Destination = "cookie" | "proxy";
type Navigate = (page: Destination) => void;

function ConsoleLink({ page, go, ...props }: Omit<ButtonLinkProps, "href" | "onClick"> & {
  page: Destination; go: Navigate;
}) {
  return <ButtonLink href={`/${page}`} {...props} onClick={(event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(page);
  }} />;
}

function uptimeLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return m2t("s", { 0: Math.floor(seconds) });
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return m2t("daysHoursMinutes", { 0: days, 1: hours % 24, 2: minutes % 60 });
  return hours ? m2t("hoursMinutes", { 0: hours, 1: minutes % 60 }) : m2t("min", { 0: minutes });
}

function Metric({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="info-kpi">
      <dt>{icon}{title}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function InfoSnapshot({ data, canQuery, go }: { data: InfoOverview; canQuery: boolean; go: Navigate }) {
  const { muse, proxy, media } = data;
  const proxyMode = proxy.proxy_only ? m2t("availableOnlyThroughDistributors") : proxy.enabled ? m2t("enabled") : m2t("directConnection");
  const voice = muse.active_voice || media.tts_voice;
  return (
    <section className="info-snapshot" aria-label={m2t("operationalOverview")}>
      <dl className="panel info-kpi-grid">
        <Metric title={m2t("operatingStatus")} icon={<Server size={16} aria-hidden="true" />}>
          <div className="info-kpi-line">
            <span className="info-kpi-value info-version">v{data.version}</span>
            {data.mock_mode && <Badge>Mock</Badge>}
          </div>
          <p className="info-kpi-detail" title={m2t("startAt", { 0: stampLabel(data.started_at) })}>{m2t("runningFor")} {uptimeLabel(data.uptime_sec)}</p>
        </Metric>
        <Metric title={m2t("museAccount")} icon={<UserRound size={16} aria-hidden="true" />}>
          {canQuery ? <>
            <p className="info-kpi-value info-identity">{muse.identity || muse.vm_id || "—"}</p>
            {muse.identity && muse.vm_id && <p className="info-kpi-detail technical">{muse.vm_id}</p>}
          </> : (
            <ConsoleLink page="cookie" go={go} size="sm" variant="ghost" className="info-inline-link info-kpi-value"
              aria-label={m2t("museIsNotVerifiedOpenAccount")}>

              {m2t("notVerified")}<ArrowUpRight size={14} aria-hidden="true" />
            </ConsoleLink>
          )}
        </Metric>
        <Metric title={m2t("conversationsAndUnreadMessages")} icon={<MessagesSquare size={16} aria-hidden="true" />}>
          <div className="info-kpi-line">
            <span className="info-kpi-value">{canQuery ? muse.session_count : data.active_bindings_count}</span>{" "}
            <span className="info-kpi-detail">{canQuery ? m2t("aSession") : m2t("channelBinding")}</span>
          </div>
          {canQuery && <p className="info-kpi-detail info-counts">
            <span>{muse.unread_count}  {m2t("unread")}</span>
            <span>{data.active_bindings_count}  {m2t("channelBinding")}</span>
          </p>}
        </Metric>
        <Metric title={m2t("proxyAndVoice")} icon={<Network size={16} aria-hidden="true" />}>
          <ConsoleLink page="proxy" go={go} variant="ghost" size="sm" className="info-inline-link info-kpi-value"
            aria-label={m2t("enableTheNetworkProxy", { 0: proxyMode })}>
            {proxyMode}<ArrowUpRight size={14} aria-hidden="true" />
          </ConsoleLink>
          <p className="info-kpi-detail">{voice || "—"}</p>
        </Metric>
      </dl>
      {!!data.channels.length && (
        <ul className="info-channels" aria-label={m2t("channelStatus")}>
          {data.channels.map((channel) => (
            <li key={channel.channel} data-state={!channel.enabled ? "disabled" : channel.connected ? "online" : "offline"}>
              <span className="info-channel-dot" aria-hidden="true" />
              <span><b>{channelLabel(channel.channel)}</b> {!channel.enabled ? m2t("disabled") : channel.connected ? m2t("online") : m2t("offline2")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const statusLabels: Record<string, [string, ComponentProps<typeof Badge>["tone"]]> = {
  active: [m2t("inProgress2"), "info"],
  pending: [m2t("pending2"), "warning"],
  running: [m2t("running"), "info"],
  paused: [m2t("suspended"), "warning"],
  completed: [m2t("completed"), "success"],
  success: [m2t("succeeded"), "success"],
  succeeded: [m2t("succeeded"), "success"],
  failed: [m2t("failure"), "danger"],
  error: [m2t("error2"), "danger"],
};

function StatusTag({ value }: { value: string }) {
  const status = statusLabels[value.trim().toLowerCase()];
  return <Badge tone={status?.[1]}>{status?.[0] ?? (value || "—")}</Badge>;
}

function InfoTime({ value }: { value: string }) {
  return value ? <time dateTime={value}>{stampLabel(value)}</time> : <span>—</span>;
}

function InfoResults<T>({ resource, name, progress, children }: {
  resource: Pick<Resource<T>, "data" | "error" | "loading" | "refresh">;
  name: string; progress?: string; children: (data: T) => ReactNode;
}) {
  const { data, error, loading, refresh } = resource;
  return <>
    {!!error && <Trouble retry={() => void refresh()}>{errorText(error, m2t("failedToRead", { 0: name }))}</Trouble>}
    {data === undefined
      ? !error && <Busy>{progress ?? m2t("reading", { 0: name })}</Busy>
      : <div aria-busy={loading}>{children(data)}</div>}
  </>;
}

function TaskCards({ items }: { items: MuseTaskInfo[] }) {
  if (!items.length) return <EmptyState icon={<Clock3 size={22} />} title={m2t("noScheduledTasksAtThisTime")} />;
  return (
    <ul className="info-list info-card-grid">
      {items.map((task) => (
        <li className="panel info-card" key={task.task_id}>
          <div className="info-card-head">
            <h2>{task.title}</h2>
            <Badge tone={task.paused ? "warning" : !task.enabled ? "neutral" : "success"}>
              {task.paused ? m2t("suspended") : !task.enabled ? m2t("disabled2") : m2t("running")}
            </Badge>
          </div>
          {task.schedule && <code className="info-schedule technical">{task.schedule}</code>}
          <dl className="info-task-times">
            <div><dt>{m2t("nextTime")}</dt><dd><InfoTime value={task.next_run_at} /></dd></div>
            <div><dt>{m2t("lastTimeSResults")}</dt><dd>
              {task.last_status ? <StatusTag value={task.last_status} /> : <span className="data-subtle">—</span>}
            </dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function GoalCards({ items }: { items: MuseGoalInfo[] }) {
  if (!items.length) return <EmptyState icon={<Target size={22} />} title={m2t("noPersonalGoalsAtThisTime")} />;
  return (
    <ul className="info-list info-card-grid">
      {items.map((goal) => (
        <li className="panel info-card" key={goal.goal_id}>
          <div className="info-card-head"><h2>{goal.title}</h2><StatusTag value={goal.status} /></div>
          {goal.summary && <p className="info-detail">{goal.summary}</p>}
        </li>
      ))}
    </ul>
  );
}

function MailInbox({ mail }: { mail: MuseMailInfo }) {
  if (!mail.available) {
    return <EmptyState icon={<Mail size={22} />} title={mail.note || m2t("museMailIsNotEnabledOn")} />;
  }
  return (
    <>
      {mail.address && <div className="info-toolbar">
        <span className="info-mailbox"><Mail size={15} aria-hidden="true" />{mail.address}</span>
      </div>}
      {mail.threads.length ? (
        <ul className="panel info-list info-record-list" aria-label={m2t("emailConversations")}>
          {mail.threads.map((thread) => (
            <li className="info-mail-row" key={thread.thread_id} data-unread={thread.unread}>
              <span className="info-mail-dot" aria-hidden="true" />
              <div className="info-record">
                <h2>{thread.subject || m2t("noSubject")}{thread.unread && <span className="sr-only">{m2t("unread2")}</span>}</h2>
                {thread.sender && <p className="info-mail-sender">{thread.sender}</p>}
                {thread.snippet && <p className="info-detail">{thread.snippet}</p>}
              </div>
              {thread.updated_at && <InfoTime value={thread.updated_at} />}
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={<Mail size={22} />} title={m2t("noEmailsAtThisTime")} />}
    </>
  );
}

function ConnectorCards({ items, connectedOnly }: { items: MuseConnectorInfo[]; connectedOnly: boolean }) {
  if (!items.length) return <EmptyState icon={<Plug size={22} />}
    title={connectedOnly ? m2t("noConnectorsAreCurrentlyConnected") : m2t("noExternalConnectorsAvailable")} />;
  return (
    <ul className="info-list info-card-grid">
      {items.map((item) => {
        const connected = item.state.toLowerCase() === "connected";
        return (
          <li className="panel info-card" key={item.connector_id}>
            <div className="info-card-head">
              <h2>{item.name}</h2>
              <Badge tone={connected ? "success" : "neutral"}>{connected ? m2t("connected") : m2t("notConnected")}</Badge>
            </div>
            {item.description && <p className="info-detail">{item.description}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function ActivityTimeline({ items }: { items: MuseActivityInfo[] }) {
  if (!items.length) return <EmptyState icon={<Activity size={22} />} title={m2t("noCloudUpdatesAtThisTime")} />;
  return (
    <ol className="panel info-list info-record-list info-timeline">
      {items.map((item, index) => (
        <li key={item.activity_id || `${item.created_at}:${index}`}>
          <div className="info-record-head">
            <div className="info-record-title"><h2>{item.title}</h2><StatusTag value={item.status} /></div>
            {item.created_at && <InfoTime value={item.created_at} />}
          </div>
          {item.detail && <p className="info-detail">{item.detail}</p>}
        </li>
      ))}
    </ol>
  );
}

const fileKinds = { image: m2t("image"), file: m2t("documents"), voice: m2t("voice2"), audio: m2t("audio"), video: m2t("video") };

function FileAction({ file, api }: { file: MuseFileInfo; api: ConsoleApi }) {
  if (!file.url) return null;
  const mediaUrl = api.mediaUrl(file.url);
  if (mediaUrl) {
    return <ButtonLink href={mediaUrl} download={file.filename} rel="noreferrer" aria-label={m2t("download2", { 0: file.filename })}
      size="sm" variant="outline" className="action-button">
      <Download size={14} aria-hidden="true" />{m2t("download")}
    </ButtonLink>;
  }
  let url: URL;
  try { url = new URL(file.url, location.origin); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return <ButtonLink href={url.href} target="_blank" rel="noreferrer" aria-label={m2t("open2", { 0: file.filename })}
    size="sm" variant="outline" className="action-button">

    {m2t("open3")}<ArrowUpRight size={14} aria-hidden="true" />
  </ButtonLink>;
}

function CopyValue({ text, path = false }: { text: string; path?: boolean }) {
  const [result, setResult] = useState<"done" | "failed">();
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), 1800);
    return () => clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await writeClipboard(text);
      setResult("done");
    } catch {
      setResult("failed");
    }
  }
  return (
    <Button size="sm" variant={path ? "ghost" : "outline"} className="action-button" onClick={() => void copy()}
      aria-label={path ? m2t("copyPath", { 0: text }) : undefined} title={path ? text : undefined}>
      {result === "done" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span aria-live="polite">{result === "done" ? m2t("copied") : result === "failed" ? m2t("copyFailedRetrying") : path ? m2t("copyPath2") : m2t("copyTheOriginalText")}</span>
    </Button>
  );
}

function SessionFiles({ items, api }: { items: MuseFileInfo[]; api: ConsoleApi }) {
  if (!items.length) return <EmptyState icon={<FolderOpen size={22} />} title={m2t("thereAreCurrentlyNoFilesFor")}>{m2t("clickUploadFileAboveToUpload")}</EmptyState>;
  return (
    <ul className="panel info-list info-record-list">
      {items.map((file, index) => (
        <li className="info-file-row" key={`${file.seq}:${file.source_ref || file.filename}:${index}`}>
          <span className="icon-tile info-file-icon"><FileText size={17} aria-hidden="true" /></span>
          <div className="info-record">
            <h2>{file.filename}</h2>
            <div className="info-file-meta">
              <Badge>{fileKinds[file.kind]}</Badge>
              {file.seq > 0
                ? <span className="technical">#{file.seq}</span>
                : <span className="technical" title={file.source_ref}>{file.source_ref || m2t("theWorkspaceHasBeenUploaded")}</span>}
            </div>
          </div>
          <div className="info-file-actions">
            {file.source_ref && <CopyValue text={file.source_ref} path />}
            <FileAction file={file} api={api} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export type HistorySearch = { scope: string; query: string; limit: number };

function speaker(role: string) {
  return role === "user" ? m2t("you") : role === "assistant" ? "Muse" : role === "system" ? m2t("system") : role || "—";
}

function excerpt(text: string, match: RegExp) {
  if (text.length <= 180) return text;
  const start = Math.max(0, Math.min(text.search(match) - 60, text.length - 180));
  return (start ? "…" : "") + text.slice(start, start + 180) + (start + 180 < text.length ? "…" : "");
}

function MessageContext({ hit, api, match, openChat }: {
  hit: MuseSearchHit; api: ConsoleApi; match: RegExp; openChat: (id: SessionId) => void;
}) {
  // The cursor is exclusive. Reserve room for up to three events after the match.
  const context = useResource(useCallback((signal: AbortSignal) =>
    api.messages(hit.session_id, signal, { beforeSeq: hit.seq + 4, limit: 7 }), [api, hit.session_id, hit.seq]));
  const target = useRef<HTMLLIElement>(null);
  const rows = context.data ?? [];
  const index = rows.findIndex((item) => item.seq === hit.seq && item.session_id === hit.session_id);
  useLayoutEffect(() => {
    const row = target.current;
    if (!row?.parentElement) return;
    const tall = row.clientHeight > row.parentElement.clientHeight;
    const keyword = tall && row.querySelector("mark");
    if (keyword) keyword.scrollIntoView({ block: "center" });
    else row.scrollIntoView({ block: tall ? "start" : "center" });
  }, [context.data]);
  if (context.error) return <Trouble retry={() => void context.refresh()}>{errorText(context.error, m2t("failedToLoadTheOriginalText"))}</Trouble>;
  if (!context.data) return <Busy>{m2t("readingMessage")}</Busy>;
  if (index < 0) return <Trouble retry={() => void context.refresh()}>{m2t("thisMessageWasNotFoundPlease")}</Trouble>;
  const text = rows[index].text;
  const keyword = text.matchAll(match).next().value;
  return <>
    <ol className="context-messages">
      {rows.slice(Math.max(0, index - 3), index + 4).map((item) => {
        const matched = item === rows[index];
        return <li key={item.seq} aria-current={matched || undefined} ref={matched ? target : undefined}>
          <div className="info-record-head">
            <strong>{speaker(item.role)}{item.is_commentary && m2t("process2")}</strong>
            <InfoTime value={item.created_at} />
          </div>
          {item.text && <p>{matched && keyword
            ? <>{text.slice(0, keyword.index)}<mark>{keyword[0]}</mark>{text.slice(keyword.index + keyword[0].length)}</>
            : item.text}</p>}
          {item.attachments.map((file, i) => <span className="context-file" key={i}><FileText size={14} />{file.filename}</span>)}
        </li>;
      })}
    </ol>
    <div className="context-actions">
      {text && <CopyValue text={text} />}
      <Button onClick={() => openChat(hit.session_id)}>{m2t("enterTheConversation")}<ArrowUpRight size={16} /></Button>
    </div>
  </>;
}

function SearchMatches({ hits, query, api, openChat, more, loading, onMore }: {
  api: ConsoleApi; openChat: (id: SessionId) => void;
  hits: MuseSearchHit[]; query: string; more: boolean; loading: boolean; onMore: () => void;
}) {
  if (!hits.length) return <EmptyState icon={<Search size={22} />} title={m2t("noMatchingMessagesFound")}>“{query}”</EmptyState>;
  const match = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "giu");
  return (
    <>
      <div className="info-toolbar info-search-summary">
        <p role="status">“{query}{m2t("showing")} <b>{hits.length}</b>  {m2t("items")}</p>
      </div>
      <ul className="info-list info-search-results">
        {hits.map((hit, index) => {
          const title = hit.session_id === null ? m2t("mainChat") : hit.session_title || m2t("untitledChat");
          return (
            <li className="panel info-card" key={`${hit.session_id}:${hit.seq}:${index}`}>
              <div className="info-record-head">
                <div className="info-record-title">
                  <span className="info-session-badge" title={title}>{title}</span>
                  <span className="info-role">{speaker(hit.role)}</span>
                </div>
                {hit.created_at && <InfoTime value={hit.created_at} />}
              </div>
              <p className="info-snippet">
                {excerpt(hit.snippet.trim(), match).split(match).map((text, part) => part % 2 ? <mark key={part}>{text}</mark> : text)}
              </p>
              <div className="search-hit-actions">
                {hit.seq > 0 && <Sheet>
                  <SheetTrigger asChild>
                    <Button size="sm" variant="ghost"><BookOpenText size={15} />{m2t("viewOriginalPost")}</Button>
                  </SheetTrigger>
                  <SheetContent className="context-sheet" aria-describedby={undefined}>
                    <SheetTitle>{title}</SheetTitle>
                    <MessageContext hit={hit} api={api} match={match} openChat={openChat} />
                  </SheetContent>
                </Sheet>}
                <Button size="sm" variant="ghost" onClick={() => openChat(hit.session_id)}>

                  {m2t("enterTheConversation")}<ArrowUpRight size={15} />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {more && <Button size="sm" variant="outline" className="search-more" disabled={loading} onClick={onMore}>
        {loading ? m2t("loading") : m2t("showMoreResults")}
      </Button>}
    </>
  );
}

export function InfoPage({ api, go, notify, openChat, initialSearch, sessionRevision }: {
  api: ConsoleApi; go: Navigate; notify: Notify; initialSearch?: HistorySearch; sessionRevision: number;
  openChat: (id: SessionId, search: HistorySearch) => void;
}) {
  const overview = useResource(api.infoOverview);
  const [tab, setTab] = useState<InfoTab>(initialSearch ? "search" : "tasks");
  const [visited, setVisited] = useState(() => new Set<InfoTab>([tab]));
  const [connectedOnly, setConnectedOnly] = useState(true);
  const [fileKey, setFileKey] = useState(sessionKey(null));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadedFiles, setUploadedFiles] = useState<MuseFileInfo[]>([]);
  const filePicker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(initialSearch?.query ?? "");
  const [query, setQuery] = useState(initialSearch?.query ?? "");
  const [searchKey, setSearchKey] = useState(initialSearch?.scope ?? "all");
  const [searchLimit, setSearchLimit] = useState(initialSearch?.limit ?? 15);
  const [searchError, setSearchError] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  const data = overview.data;
  const canQuery = !!data && (data.mock_mode || data.gateway.authenticated);
  useLayoutEffect(() => {
    if (tab !== "search" || !canQuery || !initialSearch) return;
    const input = searchField.current;
    if (window.matchMedia("(pointer: fine)").matches) input?.focus({ preventScroll: true });
    input?.form?.scrollIntoView({ block: "nearest" });
  }, [tab, canQuery, initialSearch]);
  const enabled = (id: InfoTab) => canQuery && visited.has(id);

  const tasks = useResource(api.infoTasks, enabled("tasks"));
  const goals = useResource(api.infoGoals, enabled("goals"));
  const mail = useResource(useCallback((signal: AbortSignal) => api.infoMail(undefined, signal), [api]), enabled("mail"));
  const connectors = useResource(useCallback(async (signal: AbortSignal) => ({
    connectedOnly, items: await api.infoConnectors(connectedOnly, signal),
  }), [api, connectedOnly]), enabled("connectors"));
  const activity = useResource(useCallback((signal: AbortSignal) => api.infoActivity(undefined, signal), [api]), enabled("activity"));
  const sessions = useResource(useCallback((signal: AbortSignal) => api.chats(signal), [api, sessionRevision]),
    enabled("files") || enabled("search"));
  const sideSessions = sessions.data?.filter((session) => !session.is_main && session.session_id !== null) ?? [];
  const sessionOptions = sideSessions.map((session) => [
    sessionKey(session.session_id), sessionTitle(session) + (session.archived ? m2t("archived2") : ""),
  ] as const);
  const fileSession = sideSessions.find((session) => sessionKey(session.session_id) === fileKey)?.session_id ?? null;
  // After an upload, refresh the currently selected session, even if it changed in flight.
  const files = useResource(useCallback((signal: AbortSignal) => api.infoFiles(fileSession, undefined, signal),
    [api, fileSession, uploadedFiles]), enabled("files"));
  const searchSession = searchKey === "all" ? null : sideSessions.find((session) => sessionKey(session.session_id) === searchKey)?.session_id;
  const search = useResource(useCallback(async (signal: AbortSignal) => {
    const result = await api.infoSearch(query, searchSession, Math.min(searchLimit + 1, 50), signal);
    return { ...result, limit: searchLimit };
  }, [api, query, searchSession, searchLimit]), enabled("search") && !!query && searchSession !== undefined);
  const active = { tasks, goals, mail, connectors, activity, files, search }[tab];
  const busy = overview.loading || active.loading || ((tab === "files" || tab === "search") && sessions.loading);

  function selectTab(next: InfoTab) {
    setTab(next);
    setVisited((previous) => previous.has(next) ? previous : new Set(previous).add(next));
  }

  function refresh() {
    void overview.refresh();
    if (!canQuery) return;
    void active.refresh();
    if (tab === "files" || tab === "search") void sessions.refresh();
  }

  async function handleUploadFiles(selected: File[]) {
    if (!selected.length || uploading) return;
    setUploading(true);
    setUploadError("");
    try {
      const { files: added } = await api.uploadFiles(selected);
      setUploadedFiles((previous) => {
        const seen = new Set(added.map((item) => item.source_ref || item.filename));
        return [...added, ...previous.filter((item) => !seen.has(item.source_ref || item.filename))];
      });
      notify({
        title: m2t("filesHaveBeenUploadedToThe", { 0: added.length }),
        description: added.map((item) => item.filename).slice(0, 3).join(", "),
        status: "success",
      });
    } catch (error) {
      setUploadError(errorText(error, m2t("fileUploadFailedPleaseTryAgain")));
    } finally {
      setUploading(false);
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const keyword = draft.trim();
    if (!keyword) {
      setSearchError(m2t("pleaseEnterASearchTerm"));
      searchField.current?.focus();
      return;
    }
    setSearchError("");
    if (keyword !== query) { setSearchLimit(15); setQuery(keyword); }
    else if (!search.loading) void search.refresh();
  }

  function renderActiveTab() {
    switch (tab) {
      case "tasks":
        return <InfoResults resource={tasks} name={m2t("scheduledTasks")}>{(items) => <TaskCards items={items} />}</InfoResults>;
      case "goals":
        return <InfoResults resource={goals} name={m2t("personalGoals")}>{(items) => <GoalCards items={items} />}</InfoResults>;
      case "mail":
        return <InfoResults resource={mail} name="Muse Mail">{(inbox) => <MailInbox mail={inbox} />}</InfoResults>;
      case "connectors": {
        const result = connectors.data?.connectedOnly === connectedOnly ? connectors.data : undefined;
        return <>
          <div className="info-toolbar">
            <div className="info-toggle" role="group" aria-label={m2t("connectorScreening")}>
              <Button size="sm" variant="ghost" aria-pressed={connectedOnly}
                onClick={() => setConnectedOnly(true)}>{m2t("showOnlyConnectedUsers")}</Button>
              <Button size="sm" variant="ghost" aria-pressed={!connectedOnly}
                onClick={() => setConnectedOnly(false)}>{m2t("showAll")}</Button>
            </div>
          </div>
          <InfoResults resource={{ ...connectors, data: result }} name={m2t("externalConnectors")}>
            {({ items }) => <ConnectorCards items={items} connectedOnly={connectedOnly} />}
          </InfoResults>
        </>;
      }
      case "activity":
        return <InfoResults resource={activity} name={m2t("cloudUpdates")}>{(items) => <ActivityTimeline items={items} />}</InfoResults>;
      case "files": {
        const result = files.data?.session_id === fileSession ? files.data : undefined;
        return <>
          <div className="info-toolbar info-files-toolbar">
            <ConsoleSelect label={m2t("conversation")} value={sessionKey(fileSession)} onChange={setFileKey}
              disabled={!sessions.data} options={[[sessionKey(null), m2t("mainChat")], ...sessionOptions]} />
            <input ref={filePicker} type="file" multiple hidden aria-label={m2t("uploadFilesToTheMuseWorkspace")}
              onChange={(event) => {
                const picked = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (picked.length) void handleUploadFiles(picked);
              }} />
            <Button size="sm" variant="outline" className="action-button info-upload-btn"
              disabled={uploading} aria-busy={uploading} onClick={() => filePicker.current?.click()}>
              <Upload size={14} aria-hidden="true" />
              {uploading ? m2t("uploading") : m2t("uploadFile")}
            </Button>
          </div>
          {uploadError && <Trouble>{uploadError}</Trouble>}
          {!!sessions.error && <Trouble retry={() => void sessions.refresh()}>
            {errorText(sessions.error, m2t("failedToReadTheSessionList"))}
          </Trouble>}
          <InfoResults resource={{ ...files, data: result }} name={m2t("sessionFiles")}>
            {({ files: items }) => {
              const existingRefs = new Set(items.map((item) => item.source_ref).filter(Boolean));
              const merged = [
                ...uploadedFiles.filter((item) => !item.source_ref || !existingRefs.has(item.source_ref)),
                ...items,
              ];
              return <SessionFiles items={merged} api={api} />;
            }}
          </InfoResults>
        </>;
      }
      case "search": {
        const result = search.data?.query === query && search.data.session_id === searchSession ? search.data : undefined;
        return <>
          <form className="info-search-bar" role="search" onSubmit={submitSearch} noValidate>
            <ConsoleSelect label={m2t("searchRange")} value={searchKey} disabled={!sessions.data}
              options={[["all", m2t("allConversations")], ...sessionOptions]}
              onChange={(next) => { setSearchKey(next); setSearchLimit(15); }} />
            <Input ref={searchField} type="search" label={m2t("searchKeywords")} placeholder={m2t("searchConversationContent")}
              autoComplete="off" required value={draft} error={searchError}
              leftIcon={<Search size={16} aria-hidden="true" />} classNames={{ field: "info-search-field" }}
              onChange={(value) => { setDraft(value); setSearchError(""); if (!value) setQuery(""); }} />
            <Button type="submit" className="action-button" disabled={searchSession === undefined || search.loading && draft.trim() === query}>{m2t("search")}</Button>
          </form>
          {!!sessions.error && <Trouble retry={() => void sessions.refresh()}>{m2t("failedToReadTheConversationList")}</Trouble>}
          {sessions.data && searchSession === undefined && <Trouble>{m2t("thisConversationIsNoLongerIn2")}</Trouble>}
          {query && searchSession !== undefined && <InfoResults resource={{ ...search, data: result }} name={m2t("searchResults")} progress={m2t("searching")}>
            {(matches) => matches ? <SearchMatches api={api} query={matches.query}
              openChat={(id) => openChat(id, { scope: searchKey, query, limit: matches.limit })}
              hits={matches.hits.slice(0, matches.limit)} more={matches.hits.length > matches.limit}
              loading={search.loading} onMore={() => search.error ? void search.refresh() : setSearchLimit(Math.min(50, matches.limit + 15))} /> : null}
          </InfoResults>}
        </>;
      }
    }
  }

  return (
    <div className="page info-page">
      <PageHeading title={m2t("info")}
        accent={m2t("heroInfoAccent")} lead={m2t("heroInfoLead")}>
        <Button size="sm" variant="outline" className="action-button" onClick={refresh} disabled={busy} aria-busy={busy}>
          <RefreshCw size={15} aria-hidden="true" className={busy ? "motion-safe:animate-spin" : ""} />{m2t("refresh")}
        </Button>
      </PageHeading>
      {!!overview.error && <Trouble retry={() => void overview.refresh()}>
        {overview.error instanceof ApiError && overview.error.status === 404
          ? m2t("thisServiceDoesNotCurrentlyProvide") : errorText(overview.error, m2t("failedToRetrieveTheInformationSummary"))}
      </Trouble>}
      {!data && overview.loading && <Busy>{m2t("loadingProfileInformation")}</Busy>}
      {data && !canQuery && (
        <aside className="info-auth" aria-label={m2t("museCertification")}>
          <KeyRound size={18} aria-hidden="true" />
          <span>{m2t("museHasNotYetBeenVerified")}</span>
          <ConsoleLink page="cookie" go={go} size="sm" variant="outline" className="action-button">

            {m2t("goToCookieSettings")}<ArrowUpRight size={14} aria-hidden="true" />
          </ConsoleLink>
        </aside>
      )}
      {data && <InfoSnapshot data={data} canQuery={canQuery} go={go} />}
      {canQuery && (
        <Tabs value={tab} onValueChange={selectTab} variant="segment" className="view-tabs info-tabs"
          labels={{ scrollLeft: m2t("scrollLeftToBrowseQueryCategories"), scrollRight: m2t("scrollRightToBrowseQueryCategories") }}>
          <TabsList aria-label={m2t("searchCategories")} wrapperClassName="info-tab-scroll" className="info-tab-track">
            {tabs.map(({ id, label }) => <TabsTrigger key={id} value={id} className="info-tab">{label}</TabsTrigger>)}
          </TabsList>
          {tabs.map(({ id }) => (
            <TabsContent className="info-tab-body" value={id} key={id}>
              {id === tab && renderActiveTab()}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}
