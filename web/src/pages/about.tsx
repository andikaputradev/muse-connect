import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArchiveRestore, ArrowRight, AtSign, CircleAlert, CircleCheck, Code2, Copy, DatabaseBackup, Download,
  ExternalLink, Facebook, FlaskConical, Github, Globe, History, Instagram, LifeBuoy, Linkedin,
  LoaderCircle, Mail, MapPin, MessageCircle, Music2, Plus, RefreshCw, Rocket, Send, Server,
  Settings, ShieldCheck, Terminal, Trash2,
} from "lucide-react";
import { AlertDialog, RadioGroup } from "radix-ui";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useEventSource } from "@/hooks/use-event-source";
import { copyText } from "@/components/console/copy";
import { Badge, Busy, Mark, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { Button, ButtonLink } from "@/components/motion/button/base";
import { useResource, type Resource } from "@/hooks/use-resource";
import { errorText, health, type ConsoleApi } from "@/lib/api";
import { channelLabel } from "@/lib/channels";
import type {
  AboutInfo, BackupInfo, DeployMode, ImChannel, UpdateChannel, UpdateCheckResult, UpdateJobStatus, UpdateStrategy,
} from "@/lib/contracts";
import { fileSize, stampLabel, versionLabel } from "@/lib/presentation";
import "@/styles/about.css";
import { localizedBackendText, m2t } from "@/lib/language";


type UpdateState = Pick<Resource<UpdateCheckResult>, "data" | "loading" | "error">;
const UPDATE_EVENT_TYPES = ["update", "update_status", "job"] as const;

const deployLabels: Record<DeployMode, string> = {
  docker: "Docker Compose", git_source: m2t("gitSourceCode"), pip: m2t("pythonPackage"),
};
const deployCommands: Record<DeployMode, string> = {
  docker: "docker compose pull && docker compose up -d",
  git_source: "git pull origin main && uv sync && cd web && npm ci && npm run build",
  pip: "pip install -U muse-connect",
};
const strategyReadyLabel: Record<UpdateStrategy, string> = {
  webhook: m2t("onlineUpdateIsReady"),
  git_self: m2t("oneClickUpdateIsReady"),
  pip_self: m2t("oneClickUpdateIsReady"),
  docker_self: m2t("oneClickUpdateIsReady"),
  manual: m2t("onlineUpdatesAreNotConfigured"),
};
function updateStepsFor(strategy: UpdateStrategy): ReadonlyArray<{ state: UpdateJobStatus["state"]; label: string }> {
  return [
    { state: "preflight", label: m2t("preInspectionEnvironment") },
    { state: "backing_up", label: m2t("automaticBackup") },
    { state: "triggering", label: strategy === "webhook" ? m2t("triggerAnUpdate") : m2t("downloadAndInstall") },
    { state: "waiting_restart", label: m2t("waitingForTheServiceToRestart") },
  ];
}
const updateChannels: ReadonlyArray<{ value: UpdateChannel; label: string; icon: typeof CircleCheck }> = [
  { value: "stable", label: m2t("officialVersion"), icon: CircleCheck },
  { value: "prerelease", label: m2t("previewVersion"), icon: FlaskConical },
];
const channelName = (value: UpdateChannel) => (value === "prerelease" ? m2t("previewVersion") : m2t("officialVersion"));
const stateOrder: ReadonlyArray<UpdateJobStatus["state"]> = [
  "idle", "preflight", "backing_up", "triggering", "waiting_restart", "completed",
];

function jobFromPayload(value: unknown): UpdateJobStatus | undefined {
  if (!value || typeof value !== "object") return undefined;
  if ("state" in value) return value as UpdateJobStatus;
  const envelope = value as { job?: UpdateJobStatus; status?: UpdateJobStatus };
  return envelope.job ?? envelope.status;
}

function stepTone(job: UpdateJobStatus | undefined, state: UpdateJobStatus["state"]) {
  if (!job) return "pending";
  if (job.state === "completed") return "done";
  if (job.state === "failed") return "pending";
  const current = stateOrder.indexOf(job.state);
  const index = stateOrder.indexOf(state);
  if (current < 0 || index < 0) return "pending";
  return index < current ? "done" : index === current ? "active" : "pending";
}

function uptimeLabel(seconds: number) {
  if (seconds < 60) return m2t("s", { 0: Math.floor(seconds) });
  const parts = [
    [Math.floor(seconds / 86_400), m2t("days")], [Math.floor(seconds / 3600) % 24, m2t("hours")], [Math.floor(seconds / 60) % 60, m2t("minutes2")],
  ] as const;
  return parts.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`).join(" ");
}

function ChannelBadges({ enabled, connected }: { enabled: ImChannel[]; connected: ImChannel[] }) {
  const online = new Set(connected);
  const list = enabled.length ? enabled : connected;
  return list.length ? <div className="about-channel-badges">
    {list.map((channel) => {
      const live = online.has(channel);
      return <Badge tone={live ? "success" : "neutral"} key={channel}>
        {channelLabel(channel)}{live ? "" : m2t("offline")}
      </Badge>;
    })}
  </div> : <span className="data-subtle">{m2t("none")}</span>;
}

function AboutHero({ about, channel, onChannel, checking, canUpdate, strategy, onCheck }: {
  about: AboutInfo; channel: UpdateChannel; onChannel: (channel: UpdateChannel) => void;
  checking: boolean; canUpdate: boolean; strategy: UpdateStrategy; onCheck: () => void;
}) {
  const CheckIcon = checking ? LoaderCircle : RefreshCw;
  const deploy = about.deploy_mode ?? "docker";
  return <section className="about-hero" aria-labelledby="about-product-title">
    <div className="about-hero-identity">
      <Mark className="about-mark" />
      <div>
        <div className="about-product">
          <h2 id="about-product-title">{about.name}</h2><span className="about-version technical">{versionLabel(about.version)}</span>
        </div>
        <p>{about.description}</p>
        <div className="about-hero-meta">
          <span className="about-deploy" data-ready="true">{m2t("deployment")} {deployLabels[deploy]}</span>
          <span className="about-webhook-state" data-ready={canUpdate}>
            <ShieldCheck size={12} aria-hidden="true" />{canUpdate ? strategyReadyLabel[strategy] : m2t("onlineUpdatesAreNotConfigured")}
          </span>
          <div className="about-channel-control">
            <span className="about-channel-label" id="about-channel-label">{m2t("updateChannel")}</span>
            <RadioGroup.Root className="about-channel-switch" aria-labelledby="about-channel-label"
              value={channel} onValueChange={(next) => {
                if (next === "stable" || next === "prerelease") onChannel(next);
              }}>
              {updateChannels.map(({ value, label, icon: Icon }) => (
                <RadioGroup.Item key={value} value={value} className="about-channel-option" data-channel={value}>
                  <Icon size={13} aria-hidden="true" />
                  <span>{label}</span>
                </RadioGroup.Item>
              ))}
            </RadioGroup.Root>
          </div>
        </div>
      </div>
    </div>
    <div className="about-hero-actions">
      <Button size="sm" className="action-button about-check" disabled={checking} aria-busy={checking} onClick={onCheck}>
        <CheckIcon size={15} className={checking ? "gc-spin" : ""} aria-hidden="true" />{m2t("checkForUpdates2")}
      </Button>
      <ButtonLink href={about.repo_url} target="_blank" rel="noopener noreferrer" variant="outline" size="sm" className="action-button about-external">
        <Github size={15} aria-hidden="true" />{m2t("githubRepository")}
      </ButtonLink>
      <ButtonLink href={about.releases_url} target="_blank" rel="noopener noreferrer" variant="outline" size="sm" className="action-button about-external">
        <History size={15} aria-hidden="true" />{m2t("releaseHistory")}
      </ButtonLink>
    </div>
  </section>;
}

const ownerContacts: ReadonlyArray<{ labelKey?: string; label?: string; value: string; href: string; icon: typeof Globe }> = [
  { label: "WhatsApp", value: "+62 877-3013-9582", href: "https://wa.me/6287730139582", icon: MessageCircle },
  { label: "Email", value: "wahyuandikaputra.co.id@gmail.com", href: "mailto:wahyuandikaputra.co.id@gmail.com", icon: Mail },
  { labelKey: "officialWebsite", value: "andikadev.com", href: "https://andikadev.com", icon: Globe },
  { label: "GitHub", value: "github.com/andikaputradev", href: "https://github.com/andikaputradev", icon: Github },
  { label: "LinkedIn", value: "linkedin.com/in/wahyu-andika-putra", href: "https://linkedin.com/in/wahyu-andika-putra", icon: Linkedin },
  { label: "Telegram", value: "t.me/andikaputradev", href: "https://t.me/andikaputradev", icon: Send },
  { label: "Instagram", value: "instagram.com/andikaputradev", href: "https://instagram.com/andikaputradev", icon: Instagram },
  { label: "TikTok", value: "tiktok.com/@andikaputradev", href: "https://tiktok.com/@andikaputradev", icon: Music2 },
  { label: "Facebook", value: "facebook.com/andikaputradev", href: "https://facebook.com/andikaputradev", icon: Facebook },
  { label: "X", value: "x.com/andikaputradev", href: "https://x.com/andikaputradev", icon: AtSign },
];

function ContactPanel() {
  return <section className="panel about-panel about-contact" aria-labelledby="about-contact-title">
    <div className="section-heading"><LifeBuoy size={19} aria-hidden="true" /><h2 id="about-contact-title">{m2t("ownerAndSupport")}</h2></div>
    <p className="about-contact-intro">{m2t("ownerAndSupportIntro")}</p>
    <ul className="about-contact-grid">
      {ownerContacts.map(({ labelKey, label, value, href, icon: Icon }) => <li key={href}>
        <a href={href} target="_blank" rel="noopener noreferrer">
          <span className="about-contact-icon"><Icon size={16} aria-hidden="true" /></span>
          <span className="about-contact-text">
            <strong>{labelKey ? m2t(labelKey) : label}</strong>
            <span>{value}</span>
          </span>
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      </li>)}
      <li>
        <div className="about-contact-static">
          <span className="about-contact-icon"><MapPin size={16} aria-hidden="true" /></span>
          <span className="about-contact-text">
            <strong>{m2t("contactLocation")}</strong>
            <span>{m2t("contactLocationValue")}</span>
          </span>
        </div>
      </li>
    </ul>
    <p className="about-contact-note">{m2t("legacyUpdateRepositoryNote")}</p>
  </section>;
}

function JobProgress({ job, strategy }: { job: UpdateJobStatus; strategy: UpdateStrategy }) {
  const steps = updateStepsFor(strategy);
  return <div className="about-progress" aria-label={m2t("updateProgress")}>
    {steps.map((step) => <div className="about-step" key={step.state}
      data-state={step.state === job.state ? "active" : stepTone(job, step.state)}>
      <span className="about-step-dot" aria-hidden="true">
        {stepTone(job, step.state) === "done" ? <CircleCheck size={10} /> : null}
      </span>
      <span>{step.label}</span>
    </div>)}
    {job.message && !job.error && <p className="about-job-message"><Terminal size={13} aria-hidden="true" />{job.message}</p>}
    {job.error && <p className="about-job-message" data-error="true"><CircleAlert size={13} aria-hidden="true" />{localizedBackendText(job.error)}</p>}
    {!!job.logs?.length && <ol className="about-job-logs" aria-label={m2t("releaseNotes")}>
      {job.logs.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
    </ol>}
  </div>;
}

function UpdateCenter({ api, about, result, error, checking, channel, notify, onCheck, go, backups }: {
  api: ConsoleApi; about?: AboutInfo; result?: UpdateCheckResult; error?: string; checking: boolean;
  channel: UpdateChannel; notify: Notify; onCheck: () => void; go?: (page: "settings") => void;
  backups: Resource<BackupInfo[]>;
}) {
  const [job, setJob] = useState<UpdateJobStatus>();
  const [applying, setApplying] = useState(false);
  const [autoBackup, setAutoBackup] = useState(true);
  const [serviceMessage, setServiceMessage] = useState("");
  const handled = useRef("");
  const jobRef = useRef<UpdateJobStatus | undefined>(undefined);
  const initial = useResource(api.getUpdateStatus);
  const deploy = result?.deploy_mode ?? about?.deploy_mode ?? "docker";
  const configured = result?.webhook_configured ?? about?.webhook_configured ?? false;
  const strategy: UpdateStrategy = result?.update_strategy ?? about?.update_strategy ?? (configured ? "webhook" : "manual");
  const canUpdate = result?.can_update ?? about?.can_update ?? (strategy !== "manual");
  const command = result?.upgrade_command || deployCommands[deploy];
  const currentVersion = result?.current_version ?? about?.version ?? "";
  const target = job?.target_version ?? result?.latest_version ?? null;

  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  useEffect(() => {
    if (initial.data) setJob(initial.data);
  }, [initial.data]);

  const accept = (raw: string) => {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return;
    }
    const next = jobFromPayload(value);
    if (next?.state) setJob(next);
  };
  useEventSource(applying ? api.updateEventsUrl() : null, {
    events: UPDATE_EVENT_TYPES,
    onMessage: (message) => {
      if (typeof message.data === "string") accept(message.data);
    },
  });

  useEffect(() => {
    if (!applying) return;
    let cancelled = false;
    const read = () => {
      void api.getUpdateStatus().then((next) => { if (!cancelled) setJob(next); }, () => undefined);
    };
    read();
    const timer = window.setInterval(read, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [api, applying]);

  useEffect(() => {
    if (!applying || !job) return;
    if (job.state === "completed" && handled.current !== "completed") {
      handled.current = "completed";
      setApplying(false);
      notify({ title: m2t("onlineUpdateComplete"), description: job.target_version ? versionLabel(job.target_version) : undefined, status: "success" });
      void backups.refresh();
    }
    if (job.state === "failed" && handled.current !== `failed:${job.error ?? job.message}`) {
      handled.current = `failed:${job.error ?? job.message}`;
      setApplying(false);
      notify({ title: m2t("onlineUpdateFailed"), description: job.error ?? job.message, status: "error" });
    }
  }, [job, notify, backups.refresh, applying]);

  useEffect(() => {
    if (job?.state !== "waiting_restart") return;
    let cancelled = false;
    let attempts = 0;
    let sawDown = false;
    let downRecoveries = 0;
    let timer: number | undefined;
    const prevNorm = currentVersion.replace(/^v/i, "");
    const targetNorm = target?.replace(/^v/i, "") ?? "";
    const tick = async () => {
      attempts += 1;
      try {
        const info = await health();
        if (cancelled) return;
        const liveNorm = info.version.replace(/^v/i, "");
        const reachedTarget = Boolean(targetNorm) && liveNorm === targetNorm;
        const versionChanged = Boolean(prevNorm) && liveNorm !== prevNorm;
        if (reachedTarget || versionChanged) {
          setServiceMessage(m2t("updatedToReloadingTheConsole", { 0: versionLabel(info.version) }));
          notify({
            title: m2t("updateComplete"),
            description: m2t("currentVersion", { 0: versionLabel(info.version) }),
            status: "success",
          });
          window.setTimeout(() => { if (!cancelled) location.reload(); }, 1200);
          return;
        }
        if (sawDown) {
          downRecoveries += 1;
          if (downRecoveries >= 2) {
            setServiceMessage(m2t("serviceHasBeenRestoredCurrentVersion", { 0: versionLabel(info.version) }));
            notify({
              title: m2t("serviceHasBeenRestored"),
              description: m2t("currentVersion", { 0: versionLabel(info.version) }),
              status: "success",
            });
            window.setTimeout(() => { if (!cancelled) location.reload(); }, 1200);
            return;
          }
        }
      } catch {
        sawDown = true;
        if (!cancelled) setServiceMessage(m2t("theServiceIsRestartingPleaseWait"));
      }
      if (attempts >= 90) {
        setServiceMessage(m2t("theServiceRestartHasTimedOut"));
        return;
      }
      timer = window.setTimeout(tick, 1800);
    };
    timer = window.setTimeout(tick, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [job?.state, target, currentVersion, notify]);

  async function apply() {
    if (applying || job && !["idle", "completed", "failed"].includes(job.state)) return;
    setApplying(true);
    setServiceMessage("");
    handled.current = "";
    try {
      const next = await api.applyUpdate({
        target_version: result?.latest_version ?? undefined,
        create_backup: autoBackup,
        channel,
      });
      if (next) setJob(next);
      if (next?.state === "failed") {
        const key = `failed:${next.error ?? next.message}`;
        setApplying(false);
        if (handled.current !== key) {
          handled.current = key;
          notify({ title: m2t("onlineUpdateFailed"), description: next.error ?? next.message, status: "error" });
        }
      } else if (next?.state === "waiting_restart") {
        void backups.refresh();
        notify({
          title: strategy === "webhook" ? m2t("anOnlineUpdateHasBeenTriggered") : m2t("theUpdateInstallationIsComplete"),
          description: m2t("waitingForTheServiceToRestart2"),
          status: "info",
        });
      }
    } catch (failure) {
      if (jobRef.current?.state === "waiting_restart") {
        return;
      }
      setApplying(false);
      notify({ title: errorText(failure, m2t("theOnlineUpdateFailedToStart")), status: "error" });
    }
  }

  if (error) return <section className="about-update-warning" role="alert" aria-labelledby="about-update-error-title">
    <CircleAlert size={19} aria-hidden="true" />
    <div><h2 id="about-update-error-title">{m2t("failedToCheckForUpdates")}</h2><p>{error}</p></div>
    <Button variant="ghost" size="sm" className="action-button" disabled={checking} onClick={onCheck}>
      <RefreshCw size={15} className={checking ? "gc-spin" : ""} aria-hidden="true" />{m2t("retry")}
    </Button>
  </section>;

  if (!result) return checking ? <div className="panel about-update-loading"><Busy>{m2t("checkingForUpdates")}</Busy></div>
    : <section className="panel about-current-card" role="status">
      <span className="icon-tile"><History size={18} aria-hidden="true" /></span>
      <Badge tone="neutral">{m2t("notYetChecked")}</Badge>
      <Badge tone={channel === "prerelease" ? "warning" : "neutral"}>{channelName(channel)}</Badge>
      <p>{m2t("checkForTheLatestVersionOf")}</p>
      <Button size="sm" variant="outline" className="action-button" onClick={onCheck}>{m2t("checkForUpdates2")}</Button>
    </section>;

  const jobRunning = applying || !!job && !["idle", "completed", "failed"].includes(job.state);
  if (!result.has_update && !jobRunning) {
    return <section className="panel about-current-card" role="status">
      <span className="icon-tile"><CircleCheck size={19} aria-hidden="true" /></span>
      <Badge tone="success">{m2t("thisIsTheLatestVersion")}</Badge>
      <Badge tone={channel === "prerelease" ? "warning" : "neutral"}>{channelName(channel)}</Badge>
      <p>{m2t("lastCheckup")} <time dateTime={result.checked_at}>{stampLabel(result.checked_at)}</time></p>
    </section>;
  }

  return <div className="about-update-stack">
    <section className="panel about-upgrade-card" aria-labelledby="about-upgrade-title">
      <header className="about-upgrade-head">
        <div>
          <div className="about-upgrade-versions">
            {result.has_update && <Badge tone="success">{m2t("thereSANewVersion")}</Badge>}
            <Badge tone={channel === "prerelease" ? "warning" : "neutral"}>{channelName(channel)}</Badge>
            <span className="technical">{versionLabel(result.current_version)}</span>
            {result.latest_version && <>
              <ArrowRight size={14} aria-label={m2t("upgradeTo")} />
              <strong className="technical">{versionLabel(result.latest_version)}</strong>
            </>}
          </div>
          <h2 id="about-upgrade-title">{result.release_name || (result.has_update ? m2t("aNewVersionHasBeenReleased") : m2t("versionStatus"))}</h2>
          {result.published_at && <p className="about-upgrade-date">{m2t("postedOn")} <time dateTime={result.published_at}>{stampLabel(result.published_at)}</time></p>}
        </div>
        {result.release_url && <ButtonLink href={result.release_url} target="_blank" rel="noopener noreferrer" variant="outline"
          size="sm" className="action-button"><ExternalLink size={14} aria-hidden="true" />{m2t("viewRelease")}</ButtonLink>}
      </header>
      <div className="about-upgrade-section">
        {canUpdate ? <>
          <div className="about-apply">
            <label>
              <input type="checkbox" checked={autoBackup} disabled={jobRunning}
                onChange={(event) => setAutoBackup(event.target.checked)} />

              {m2t("automaticallyBackUpDataBeforeUpdating")}
            </label>
            <Button className="action-button" disabled={jobRunning || !result.has_update}
              onClick={() => void apply()}>
              {jobRunning ? <LoaderCircle className="gc-spin" size={15} /> : <Rocket size={15} />}
              {jobRunning ? m2t("updating2") : autoBackup ? m2t("backUpAndUpdateImmediately") : m2t("updateNow")}
            </Button>
          </div>
          {(jobRunning || job?.state === "failed") && job && <JobProgress job={job} strategy={strategy} />}
          {serviceMessage && <p className="about-job-message" role="status">
            <LoaderCircle className="gc-spin" size={13} aria-hidden="true" />{serviceMessage}
          </p>}
        </> : <>
          <p className="about-apply-note">
            <CircleAlert size={14} aria-hidden="true" />
            {deploy === "docker"
              ? m2t("onlineUpdatesAreNotEnabledFor")
              : m2t("theCurrentRuntimeDirectoryIsRead")}
          </p>
          <div className="about-apply">
            {deploy === "docker" && <Button variant="outline" className="action-button" disabled={!go}
              onClick={() => go?.("settings")}><Settings size={15} />{m2t("goToSystemSettings")}</Button>}
          </div>
        </>}
      </div>
      {result.release_notes && <div className="about-upgrade-section">
        <h3><History size={14} aria-hidden="true" />{m2t("releaseNotes2")}</h3>
        <div className="markdown about-release-body">
          <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]} components={{
            a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
            table: ({ node: _, ...props }) => <div className="markdown-table" tabIndex={0}><table {...props} /></div>,
          }}>{result.release_notes}</Markdown>
        </div>
      </div>}
      {!!result.assets?.length && <div className="about-upgrade-section">
        <h3><ArchiveRestore size={14} aria-hidden="true" />{m2t("publishDocument")}</h3>
        <div className="about-assets">
          {result.assets.map((asset) => <div className="about-asset" key={asset.name}>
            <Download size={13} aria-hidden="true" />
            <span title={asset.name}>{asset.name}</span>
            <small>{fileSize(asset.size)}</small>
            <a href={asset.download_url} target="_blank" rel="noopener noreferrer">{m2t("download")}</a>
          </div>)}
        </div>
      </div>}
      <div className="about-upgrade-section">
        <h3><Terminal size={14} aria-hidden="true" />{m2t("upgradeCommand")}</h3>
        <div className="about-command">
          <code>{command}</code>
          <Button variant="outline" size="sm" className="action-button" aria-label={m2t("copyTheUpgradeCommand")}
            onClick={() => void copyText(command, m2t("theUpgradeCommandHasBeenCopied"), notify)}>
            <Copy size={13} aria-hidden="true" />{m2t("copy")}
          </Button>
        </div>
      </div>
    </section>
  </div>;
}

function BackupPanel({ api, notify, backups }: {
  api: ConsoleApi; notify: Notify; backups: Resource<BackupInfo[]>;
}) {
  const [note, setNote] = useState("");
  const [includeSecrets, setIncludeSecrets] = useState(true);
  const [busy, setBusy] = useState("");
  const [removing, setRemoving] = useState<BackupInfo>();
  const [restoring, setRestoring] = useState<BackupInfo>();
  const [restoreResult, setRestoreResult] = useState<{
    filename: string; preBackupId: string | null; restoredFiles: number;
  }>();
  const list = backups.data ?? [];

  async function create() {
    setBusy("create");
    try {
      const created = await api.createBackup(note.trim(), includeSecrets);
      setNote("");
      await backups.refresh();
      notify({ title: m2t("theBackupHasBeenCreated"), description: created.filename, status: "success" });
    } catch (error) {
      notify({ title: errorText(error, m2t("theBackupFailed")), status: "error" });
    } finally {
      setBusy("");
    }
  }

  async function download(backup: BackupInfo) {
    setBusy(backup.backup_id);
    try {
      await api.downloadBackup(backup.backup_id, backup.filename);
    } catch (error) {
      notify({ title: errorText(error, m2t("theBackupDownloadFailed")), status: "error" });
    } finally {
      setBusy("");
    }
  }

  async function restore(backup: BackupInfo) {
    setBusy(backup.backup_id);
    try {
      const result = await api.restoreBackup(backup.backup_id);
      setRestoring(undefined);
      setRestoreResult({
        filename: backup.filename,
        preBackupId: result.pre_backup_id,
        restoredFiles: result.restored_files,
      });
      await backups.refresh();
      notify({
        title: m2t("theBackupHasBeenRestored"),
        description: result.pre_backup_id ? m2t("preRestoreSnapshot", { 0: result.pre_backup_id }) : backup.filename,
        status: "success",
      });
    } catch (error) {
      notify({ title: errorText(error, m2t("theBackupRestorationFailed")), status: "error" });
    } finally {
      setBusy("");
    }
  }

  async function remove(backup: BackupInfo) {
    setBusy(backup.backup_id);
    try {
      await api.deleteBackup(backup.backup_id);
      setRemoving(undefined);
      await backups.refresh();
      notify({ title: m2t("theBackupHasBeenDeleted"), description: backup.filename, status: "success" });
    } catch (error) {
      notify({ title: errorText(error, m2t("failedToDeleteTheBackup")), status: "error" });
    } finally {
      setBusy("");
    }
  }

  return <section className="panel about-backup-panel" aria-labelledby="about-backup-title">
    <header className="about-backup-head">
      <div><DatabaseBackup size={17} aria-hidden="true" /><h2 id="about-backup-title">{m2t("dataBackup")}</h2></div>
      <Button size="sm" variant="outline" className="action-button" disabled={busy === "create"}
        onClick={() => void create()}>
        {busy === "create" ? <LoaderCircle className="gc-spin" size={14} /> : <Plus size={14} />}{m2t("createBackupNow")}
      </Button>
    </header>
    <div className="about-backup-create">
      <input value={note} placeholder={m2t("backupNotesOptional")} aria-label={m2t("backupNotes")}
        onChange={(event) => setNote(event.target.value)} />
      <label className="about-backup-secret">
        <input type="checkbox" checked={includeSecrets} disabled={busy === "create"}
          onChange={(event) => setIncludeSecrets(event.target.checked)} />

        {m2t("includesVouchers")}
      </label>
    </div>
    {restoreResult && <p className="about-backup-status" role="status">

      {m2t("restoredFrom")} {restoreResult.filename}  {m2t("text1")} {restoreResult.restoredFiles}  {m2t("files")}
      {restoreResult.preBackupId ? m2t("preRestoreSnapshot2", { 0: restoreResult.preBackupId }) : ""}{m2t("restartMuseConnectToApply")}
    </p>}
    {!!backups.error && <div className="about-upgrade-section">
      <Trouble retry={() => void backups.refresh()}>{errorText(backups.error, m2t("failedToReadTheBackupList"))}</Trouble>
    </div>}
    {backups.loading && !backups.data && <Busy>{m2t("readingBackup")}</Busy>}
    {!backups.loading && !backups.error && !list.length && <p className="about-backup-empty">{m2t("itHasnTBeenBackedUp")}</p>}
    <div className="about-backup-list">
      {list.map((backup) => <div className="about-backup-row" key={backup.backup_id}>
        <div className="about-backup-identity">
          <strong>{backup.filename}</strong>
          <span>
            {versionLabel(backup.version)} / {fileSize(backup.size_bytes)} / {stampLabel(backup.created_at)}
            {backup.include_secrets === false && <Badge tone="neutral">{m2t("desensitization")}</Badge>}
          </span>
          {backup.note && <span>{backup.note}</span>}
        </div>
        <div className="about-backup-actions">
          <Button size="icon" variant="ghost" className="gc-icon-button" aria-label={m2t("restore", { 0: backup.filename })}
            title={m2t("restoreBackup")} disabled={busy === backup.backup_id} onClick={() => setRestoring(backup)}>
            <ArchiveRestore size={14} />
          </Button>
          <Button size="icon" variant="ghost" className="gc-icon-button" aria-label={m2t("download2", { 0: backup.filename })}
            title={m2t("downloadBackup")} disabled={busy === backup.backup_id} onClick={() => void download(backup)}>
            {busy === backup.backup_id ? <LoaderCircle className="gc-spin" size={14} /> : <Download size={14} />}
          </Button>
          <Button size="icon" variant="ghost" className="gc-icon-button" aria-label={m2t("delete", { 0: backup.filename })}
            title={m2t("deleteBackup")} disabled={busy === backup.backup_id} onClick={() => setRemoving(backup)}>
            <Trash2 size={14} />
          </Button>
        </div>
      </div>)}
    </div>
    <AlertDialog.Root open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(undefined); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="proxy-dialog-overlay" />
        <AlertDialog.Content className="panel proxy-dialog">
          <AlertDialog.Title>{m2t("deleteTheBackup")}</AlertDialog.Title>
          <AlertDialog.Description>{removing?.filename}  {m2t("onceDeletedItCannotBeRecovered")}</AlertDialog.Description>
          <div className="proxy-dialog-actions">
            <AlertDialog.Cancel asChild><Button variant="outline">{m2t("cancel")}</Button></AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button disabled={!!busy} onClick={() => { if (removing) void remove(removing); }}>{m2t("delete2")}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
    <AlertDialog.Root open={!!restoring} onOpenChange={(open) => { if (!open) setRestoring(undefined); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="proxy-dialog-overlay" />
        <AlertDialog.Content className="panel proxy-dialog">
          <AlertDialog.Title>{m2t("restoreFromBackup")}</AlertDialog.Title>
          <AlertDialog.Description>
            {restoring?.filename}  {m2t("thisWillOverwriteTheCurrentDatabase")}
          </AlertDialog.Description>
          <div className="proxy-dialog-actions">
            <AlertDialog.Cancel asChild><Button variant="outline">{m2t("cancel")}</Button></AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button disabled={!!busy} onClick={() => { if (restoring) void restore(restoring); }}>{m2t("text1")}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </section>;
}

function Runtime({ about }: { about: AboutInfo }) {
  return <section className="panel about-panel about-runtime" aria-labelledby="about-runtime-title">
    <div className="section-heading"><Server size={19} aria-hidden="true" /><h2 id="about-runtime-title">{m2t("runtimeEnvironment")}</h2></div>
    <dl className="about-runtime-grid">
      <div><dt>{m2t("pythonVersion")}</dt><dd className="technical">{about.python_version || m2t("notReported")}</dd></div>
      <div><dt>{m2t("museCliVersion")}</dt><dd className="technical">{about.muse_cli_version || m2t("notReported")}</dd></div>
      <div><dt>FFmpeg</dt><dd><Badge tone={about.ffmpeg_available ? "success" : "neutral"}>{about.ffmpeg_available ? m2t("ready") : m2t("notInstalled")}</Badge></dd></div>
      <div><dt>{m2t("operatingMode")}</dt><dd><Badge tone={about.mock_mode ? "warning" : "success"}>{about.mock_mode ? m2t("mockSimulation") : m2t("realGateway")}</Badge></dd></div>
      <div><dt>{m2t("duration")}</dt><dd title={m2t("startAt", { 0: stampLabel(about.started_at) })}>{uptimeLabel(about.uptime_seconds)}</dd></div>
    </dl>
    <dl className="about-channel-summary" aria-label={m2t("imChannelStatus")}>
      <div><dt>{m2t("imChannels")}</dt><dd><ChannelBadges enabled={about.enabled_channels} connected={about.connected_channels} /></dd></div>
    </dl>
  </section>;
}

function Credits({ license }: { license: string }) {
  return <section className="panel about-panel about-credits" aria-labelledby="about-credits-title">
    <div className="section-heading"><Code2 size={19} aria-hidden="true" /><h2 id="about-credits-title">{m2t("openSourceAndAcknowledgments")}</h2></div>
    <p className="about-credits-note">{m2t("upstreamAttributionNote")}</p>
    <p className="about-license"><a href="https://github.com/znc15/MuseConnect/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">{license} License</a>
      <span>Copyright (c) 2026 znc15</span></p>
    <ul>
      <li><a href="https://github.com/nikships/muse-cli" target="_blank" rel="noopener noreferrer">muse-cli</a><span>{m2t("museGatewayProtocol")}</span></li>
      <li><a href="https://github.com/ana52070/museai-acp" target="_blank" rel="noopener noreferrer">museai-acp</a><span>{m2t("acpArchitectureReference")}</span></li>
      <li><span><a href="https://beui.dev/" target="_blank" rel="noopener noreferrer">beUI</a> / <a href="https://ui.shadcn.com/" target="_blank" rel="noopener noreferrer">shadcn/ui</a></span><span>{m2t("consoleComponents")}</span></li>
      <li><a href="https://linux.do/" target="_blank" rel="noopener noreferrer">LinuxDO</a><span>{m2t("communitySupport")}</span></li>
    </ul>
  </section>;
}

export function AboutPage({ api, notify, update, onCheck, go }: {
  api: ConsoleApi; notify: Notify; update: UpdateState; onCheck: () => void; go?: (page: "settings") => void;
}) {
  const about = useResource(api.getAbout);
  const backups = useResource(api.listBackups);
  const [channel, setChannel] = useState<UpdateChannel>(update.data?.channel ?? "stable");
  const [localResults, setLocalResults] = useState<Partial<Record<UpdateChannel, UpdateCheckResult>>>({});
  const [localError, setLocalError] = useState("");
  const [localChecking, setLocalChecking] = useState(false);
  const channelTouched = useRef(false);

  useEffect(() => {
    const saved = update.data?.channel ?? about.data?.update_channel;
    if (saved && !channelTouched.current) setChannel(saved);
  }, [update.data?.channel, about.data?.update_channel]);

  const defaultChannel = update.data?.channel ?? about.data?.update_channel ?? "stable";
  const matchesDefault = channel === defaultChannel;
  const localResult = localResults[channel];
  const result = matchesDefault ? update.data : localResult;
  const checking = matchesDefault ? update.loading : localChecking;
  const failure = matchesDefault
    ? update.error ? errorText(update.error, m2t("theUpdateCheckFailedPleaseTry")) : update.data?.error ?? undefined
    : localError || localResult?.error || undefined;

  const checkChannel = useCallback(async (targetChannel: UpdateChannel, force = true) => {
    if (targetChannel === defaultChannel) {
      onCheck();
      return;
    }
    setLocalChecking(true);
    setLocalError("");
    try {
      const checked = await api.checkUpdate(force, undefined, targetChannel);
      setLocalResults((prev) => ({ ...prev, [targetChannel]: checked }));
    } catch (error) {
      setLocalError(errorText(error, m2t("theUpdateCheckFailedPleaseTry")));
    } finally {
      setLocalChecking(false);
    }
  }, [api, defaultChannel, onCheck]);

  function handleChannelChange(next: UpdateChannel) {
    channelTouched.current = true;
    setChannel(next);
    setLocalError("");
    if (next !== defaultChannel && !localResults[next]) {
      void checkChannel(next, false);
    }
  }

  const configured = result?.webhook_configured ?? about.data?.webhook_configured ?? false;
  const strategy: UpdateStrategy = result?.update_strategy ?? about.data?.update_strategy ?? (configured ? "webhook" : "manual");
  const canUpdate = result?.can_update ?? about.data?.can_update ?? (strategy !== "manual");

  return <div className="page about-page">
    <PageHeading title={m2t("aboutUpdates")}
        accent={m2t("heroAboutAccent")} lead={m2t("heroAboutLead")} />
    <div className="about-sections">
      {!!about.error && <Trouble retry={() => void about.refresh()}>{errorText(about.error, m2t("failedToReadTheRuntimeEnvironment"))}</Trouble>}
      {about.data && <AboutHero about={about.data} channel={channel}
        onChannel={handleChannelChange} checking={checking}
        canUpdate={canUpdate} strategy={strategy} onCheck={() => void checkChannel(channel, true)} />}
      {!about.data && about.loading && <Busy>{m2t("loadingTheRuntimeEnvironment")}</Busy>}
      <ContactPanel />
      <UpdateCenter api={api} about={about.data} result={result} error={failure} checking={checking}
        channel={channel} notify={notify} onCheck={() => void checkChannel(channel, true)} go={go} backups={backups} />
      <BackupPanel api={api} notify={notify} backups={backups} />
      {about.data && <div className="about-detail-grid">
        <Runtime about={about.data} /><Credits license={about.data.license} />
      </div>}
    </div>
  </div>;
}
