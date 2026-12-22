import "@/styles/fonts.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AudioLines, ChevronLeft, ChevronRight, CircleAlert, Download, Globe, KeyRound,
  LoaderCircle, MessageSquare, Pause, Play, RadioTower, RefreshCw, Search, ShieldCheck,
  SquareTerminal, Waypoints,
} from "lucide-react";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity";
import { Button } from "@/components/motion/button/base";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Busy, EmptyState, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { ConsoleSelect } from "@/components/console/select";
import { activityKey, type useLiveActivity } from "@/hooks/use-live-activity";
import { errorText, type ConsoleApi } from "@/lib/api";
import { imChannels } from "@/lib/channels";
import type { ActivityEvent, ActivityPage as ActivityPageData } from "@/lib/contracts";
import { channelLabel, dayLabel, stampLabel, timeLabel } from "@/lib/presentation";
import { formatNumber, m2t } from "@/lib/language";


const kinds = {
  message: { label: m2t("message"), icon: MessageSquare },
  approval: { label: m2t("approval"), icon: ShieldCheck },
  push: { label: m2t("pushNotification"), icon: RadioTower },
  auth: { label: m2t("authentication"), icon: KeyRound },
  network: { label: m2t("network"), icon: Globe },
  channel: { label: m2t("channel"), icon: Waypoints },
  api: { label: "API", icon: SquareTerminal },
  media: { label: m2t("media"), icon: AudioLines },
  session: { label: m2t("dialogue"), icon: MessageSquare },
  system: { label: m2t("system"), icon: Activity },
} as const;
const levels: Record<ActivityEvent["level"], string> = { info: m2t("information"), warn: m2t("warning"), error: m2t("error"), success: m2t("succeeded") };
const filters = [{ id: "all", name: m2t("all") }, { id: "error", name: m2t("error") },
  ...Object.entries(kinds).map(([id, kind]) => ({ id, name: kind.label }))];
const levelOptions = [["all", m2t("allLevels")], ["issues", m2t("warningsAndErrors")], ["error", m2t("error")], ["warn", m2t("warning")],
  ["success", m2t("succeeded")], ["info", m2t("information")]] as const;
const ranges = [["all", m2t("allTimes")], ["1", m2t("inTheLastHour")], ["24", m2t("last24Hours")], ["168", m2t("last7Days")]] as const;
const channels = [["all", m2t("allChannels")], ["web", m2t("web")], ...imChannels.map((ch) => [ch, channelLabel(ch)] as const)] as const;
const pageSizeOptions = [["20", m2t("n20ItemsPerPage")], ["30", m2t("n30ItemsPerPage")], ["50", m2t("n50ItemsPerPage")], ["100", m2t("n100ItemsPerPage")]] as const;

function diagnostics(event: ActivityEvent) {
  const meta = event.metadata;
  if (!meta) return [];
  const yolo = meta.yolo ?? meta.yolo_mode;
  return [
    meta.code && meta.code !== "MUSE_REPLY_OK" && meta.code,
    meta.failure && ({ timeout: m2t("requestTimedOut"), connection: m2t("connectionFailed"), proxy: m2t("proxyInterception") })[meta.failure],
    meta.status_code && meta.status_code > 0 ? `HTTP ${meta.status_code}` : "",
    typeof meta.duration_ms === "number" && `${formatNumber(meta.duration_ms)} ms`,
    typeof yolo === "boolean" && !event.title.includes("YOLO") && (yolo ? m2t("yoloEnabled") : m2t("yoloOff")),
    meta.failures ? m2t("times", { 0: event.level === "success" ? m2t("previousFailure") : m2t("aSeriesOfFailures"), 1: meta.failures }) : "",
    meta.retry_sec ? m2t("pleaseTryAgainInSeconds", { 0: meta.retry_sec }) : "",
    typeof meta.sent_count === "number" && m2t("sentFailed", { 0: meta.sent_count, 1: meta.failed_count ?? 0 }),
  ].filter(Boolean);
}

function matchesFilter(
  e: ActivityEvent,
  { filter, level, channel, query }: { filter: string; level: string; channel: string; query: string },
) {
  if (filter !== "all" && (filter === "error" ? e.level !== "error" : e.kind !== filter)) return false;
  if (level !== "all" && (level === "issues" ? e.level !== "error" && e.level !== "warn" : level !== e.level)) return false;
  if (channel !== "all" && e.channel !== channel && !e.metadata?.targets?.some((t) => t.channel === channel)) return false;
  const needle = query.trim().toLowerCase();
  return !needle || [e.title, e.detail, e.channel, e.session_id, e.metadata?.code, levels[e.level], ...diagnostics(e)]
    .join(" ").toLowerCase().includes(needle);
}

function LogEntry({ event }: { event: ActivityEvent }) {
  const kind = kinds[event.kind as keyof typeof kinds];
  const Icon = event.level === "error" ? CircleAlert : kind?.icon ?? Activity;
  const date = dayLabel(event.created_at);
  const extra = diagnostics(event);
  return (
    <article className="log-entry">
      <span className="event-icon" data-level={event.level}><Icon size={17} aria-hidden="true" /></span>
      <div className="event-content">
        <h3>{event.title}</h3>
        {event.detail && <p>{event.detail}</p>}
        {extra.length > 0 && <div className="event-diagnostics">
          {extra.map((label) => <span key={String(label)}>{label}</span>)}
        </div>}
      </div>
      <div className="event-meta">
        <span className="event-kind">{kind?.label ?? event.kind}{event.channel ? ` / ${channelLabel(event.channel)}` : ""}</span>
        <span className="event-level" data-level={event.level}>{levels[event.level]}</span>
      </div>
      <time dateTime={event.created_at} title={stampLabel(event.created_at)}>
        {timeLabel(event.created_at)}
        {date !== dayLabel(new Date()) && <small>{date}</small>}
      </time>
    </article>
  );
}

export function ActivityPage({ live, api, notify }: {
  live: ReturnType<typeof useLiveActivity>; api: ConsoleApi; notify: Notify;
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [level, setLevel] = useState("all");
  const [channel, setChannel] = useState("all");
  const [range, setRange] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [paused, setPaused] = useState(false);
  const [pageData, setPageData] = useState<ActivityPageData>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exportError, setExportError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const download = useRef<AbortController>(null);
  const seenLiveKey = useRef("");

  useEffect(() => () => download.current?.abort(), []);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 240);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    setPage(1);
    setExportError("");
  }, [filter, level, debouncedQuery, channel, range, pageSize]);

  const sinceHours = range === "all" ? undefined : Number(range);

  const fetchPage = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setLoadError("");
    void api.activitiesPage({
      page,
      pageSize,
      kind: filter,
      level,
      channel,
      q: debouncedQuery,
      sinceHours,
    }, signal).then(
      (result) => {
        if (signal?.aborted) return;
        setPageData(result);
        if (result.page !== page) setPage(result.page);
      },
      (error: unknown) => {
        if (!signal?.aborted) setLoadError(errorText(error, m2t("failedToReadTheLog")));
      },
    ).finally(() => {
      if (!signal?.aborted) setLoading(false);
    });
  }, [api, page, pageSize, filter, level, channel, debouncedQuery, sinceHours]);

  useEffect(() => {
    const controller = new AbortController();
    fetchPage(controller.signal);
    return () => controller.abort();
  }, [fetchPage, reloadTick, live.reconnects]);

  // Prepend matching real-time SSE events only on Page 1 while unpaused.
  const latestEvent = live.events[0];
  useEffect(() => {
    if (!latestEvent) return;
    const key = activityKey(latestEvent);
    if (seenLiveKey.current === key) return;
    seenLiveKey.current = key;
    if (paused || page !== 1 || loading) return;
    if (!matchesFilter(latestEvent, { filter, level, channel, query: debouncedQuery })) return;
    setPageData((prev) => {
      if (!prev) return prev;
      if (prev.activities.some((item) => activityKey(item) === key)) return prev;
      const nextTotal = prev.total + 1;
      return {
        ...prev,
        activities: [latestEvent, ...prev.activities].slice(0, prev.page_size),
        total: nextTotal,
        total_pages: Math.max(1, Math.ceil(nextTotal / prev.page_size)),
        has_more: nextTotal > prev.page_size,
        errors: prev.errors + (latestEvent.level === "error" ? 1 : 0),
        warnings: prev.warnings + (latestEvent.level === "warn" ? 1 : 0),
      };
    });
  }, [latestEvent, paused, page, loading, filter, level, channel, debouncedQuery]);

  const rows = pageData?.activities ?? [];
  const total = pageData?.total ?? 0;
  const totalPages = pageData?.total_pages ?? 1;
  const errors = pageData?.errors ?? 0;
  const warnings = pageData?.warnings ?? 0;
  const filtered = !!debouncedQuery.trim() || [level, channel, range, filter].some((v) => v !== "all");
  const items = useMemo<AgentActivityItem[]>(() => rows
    .map((event) => ({ id: activityKey(event), type: "text", content: <LogEntry event={event} /> })), [rows]);

  function reset() {
    setQuery(""); setDebouncedQuery(""); setFilter("all"); setLevel("all"); setRange("all"); setChannel("all"); setPage(1);
  }

  function reload() {
    setPaused(false);
    setExportError("");
    setReloadTick((tick) => tick + 1);
  }

  async function exportLogs() {
    if (saving || !total) return;
    const controller = new AbortController();
    download.current = controller;
    setSaving(true);
    setExportError("");
    try {
      const count = await api.exportFilteredLogs(
        { kind: filter, level, channel, q: debouncedQuery, sinceHours },
        controller.signal,
      );
      if (!controller.signal.aborted) notify({ title: m2t("exportedRedactedLogEntries", { 0: count }), status: "success" });
    } catch (error) {
      if (!controller.signal.aborted) setExportError(errorText(error, m2t("exportFailedPleaseReloadTheLog")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page logs-page">
      <PageHeading title={m2t("activity")}
        accent={m2t("heroActivityAccent")} lead={m2t("heroActivityLead")}>
        <Button variant="ghost" size="icon" aria-label={m2t("refreshLog")} title={m2t("refreshLog")} onClick={reload} disabled={loading}>
          <RefreshCw size={16} className={loading ? "motion-safe:animate-spin" : ""} />
        </Button>
        <Button variant="outline" size="sm" className="action-button" disabled={loading}
          onClick={() => setPaused((current) => !current)}>
          {paused ? <><Play size={15} />{m2t("stayTunedForUpdates")}</> : <><Pause size={15} />{m2t("updatesPaused")}</>}
        </Button>
        <Button size="sm" className="action-button" disabled={saving || loading || !total}
          onClick={() => void exportLogs()} title={m2t("downloadFilterResultsAndOperationalStatus")}>
          {saving ? <LoaderCircle size={15} className="motion-safe:animate-spin" /> : <Download size={15} />}

          {m2t("exportDeIdentifiedLogs")}
        </Button>
      </PageHeading>
      <div className="log-tools" role="search" aria-label={m2t("filterLogs")}>
        <label className="log-search"><Search size={16} />
          <input type="search" aria-label={m2t("searchLogs")} placeholder={m2t("searchByLogErrorCodeOr")} value={query}
            onChange={(e) => setQuery(e.target.value)} />
        </label>
        <ConsoleSelect label={m2t("timeRange")} value={range} options={ranges} onChange={setRange} />
        <ConsoleSelect label={m2t("logLevel")} value={level} options={levelOptions} onChange={(v) => {
          if (filter === "error") setFilter("all");
          setLevel(v);
        }} />
        <ConsoleSelect label={m2t("channel2")} value={channel} options={channels} onChange={setChannel} />
      </div>
      <Tabs value={filter} onValueChange={(id) => { setFilter(id); if (id === "error") setLevel("all"); }} className="view-tabs"
        labels={{ scrollLeft: m2t("scrollLeftToViewFilterOptions"), scrollRight: m2t("scrollRightToViewFilterOptions") }}>
        <TabsList aria-label={m2t("logCategory")} wrapperClassName="filter-tabs">
          {filters.map(({ id, name }) => <TabsTrigger value={id} key={id}>{name}</TabsTrigger>)}
        </TabsList>
        <TabsContent value={filter} className="tab-body">
          {loadError && <Trouble retry={reload}>{loadError}</Trouble>}
          {exportError && <Trouble retry={reload}>{exportError}</Trouble>}
          {filtered && <Button className="log-clear" size="sm" variant="ghost" onClick={reset}>{m2t("clearFilters")}</Button>}
          {items.length ? <>
            <AgentActivity items={items} status="complete" defaultOpen
              summary={<span className="log-summary">
                {paused && <span>{m2t("suspended")}</span>}
                <strong>{m2t("total")} {total}  {m2t("blogPost")}</strong>
                {!!errors && <span className="event-level" data-level="error">{errors}  {m2t("error")}</span>}
                {!!warnings && <span className="event-level" data-level="warn">{warnings}  {m2t("warning")}</span>}
              </span>}
              maxHeight={Number.POSITIVE_INFINITY} className="panel log-panel" contentClassName="log-list" />
            <nav className="pagination-bar" aria-label={m2t("logPagination")}>
              <span className="pagination-info">{m2t("page")} {page} / {totalPages}  {m2t("of")} {total}  {m2t("items")}</span>
              <div className="pagination-controls">
                <ConsoleSelect label={m2t("itemsPerPage")} value={String(pageSize)} options={pageSizeOptions}
                  disabled={loading} onChange={(value) => setPageSize(Number(value))} />
                <Button variant="outline" size="sm" className="action-button" disabled={loading || page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))} aria-label={m2t("previousPage")}>
                  <ChevronLeft size={14} aria-hidden="true" />{m2t("previousPage")}
                </Button>
                <Button variant="outline" size="sm" className="action-button" disabled={loading || page >= totalPages}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))} aria-label={m2t("nextPage")}>

                  {m2t("nextPage")}<ChevronRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </nav>
          </>
            : loading ? <Busy>{m2t("loadingLogs")}</Busy>
              : !loadError && <EmptyState icon={<Activity size={23} />}
                title={filtered ? m2t("noLogsMatchTheCriteria") : m2t("noActivityLogsAtThisTime")} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}
