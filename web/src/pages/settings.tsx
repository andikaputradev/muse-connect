import "@/styles/fonts.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpRight, AudioLines, CircleCheck, Copy, FolderCog, KeyRound, LoaderCircle, Mic, Monitor,
  Network, Plug, RadioTower, RefreshCw, RotateCcw, Save, ScrollText, Server, SquareTerminal,
  Timer, Undo2, Volume2, Waypoints,
} from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import { copyText } from "@/components/console/copy";
import { Badge, Busy, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { ConsoleSelect } from "@/components/console/select";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { useResource } from "@/hooks/use-resource";
import { ApiError, errorText, type ConsoleApi } from "@/lib/api";
import { channelState, imChannels, imPlatforms, isImChannel } from "@/lib/channels";
import type { ChannelStatus, ImChannel, SettingsUpdateResponse, SettingsView, TtsProvider } from "@/lib/contracts";
import { fileSize } from "@/lib/presentation";
import {
  accessFields, apiSettingsFields, enabledField, formatNumberInput, isSettingFieldVisible,
  isSettingsSection, numberFieldBounds, readSection, settingField, settingsFields, settingsPatch,
  settingsSectionLabel, ttsFieldsFor, ttsPreviewVoice, ttsProviderLabels,
  type SettingChange, type SettingField, type SettingIssue, type SettingValue, type SettingsEdits,
  type SettingsSection,
} from "@/lib/settings-fields";
import { localizedBackendText, m2t } from "@/lib/language";


type NavId = "im" | "voice" | "muse" | "browser" | "api" | "acp" | "media" | "system";
type Operation = "save" | "reset";

const navGroups: ReadonlyArray<{
  id: string;
  title: string;
  items: ReadonlyArray<{ id: NavId; label: string; icon: typeof Mic; sections: readonly SettingsSection[] }>;
}> = [
  {
    id: "channels",
    title: m2t("accessAndVoice"),
    items: [
      { id: "im", label: m2t("imPlatform"), icon: Waypoints, sections: imChannels },
      { id: "voice", label: m2t("speechAndMultimodalSystems"), icon: AudioLines, sections: ["voice"] },
    ],
  },
  {
    id: "core",
    title: m2t("coreAndInterfaces"),
    items: [
      { id: "muse", label: m2t("museBehavior"), icon: Timer, sections: ["muse"] },
      { id: "browser", label: m2t("webLogin"), icon: Monitor, sections: ["browser"] },
      { id: "api", label: m2t("apiCompatibility"), icon: Plug, sections: ["api"] },
      { id: "acp", label: m2t("acpAccess"), icon: SquareTerminal, sections: ["acp"] },
    ],
  },
  {
    id: "ops",
    title: m2t("operationsAndStorage"),
    items: [
      { id: "media", label: m2t("mediaAndStorage"), icon: FolderCog, sections: ["media"] },
      { id: "system", label: m2t("logsAndUpdates"), icon: ScrollText, sections: ["logging", "update"] },
    ],
  },
];

const relatedPages = [
  { href: "/push", label: m2t("proactivePush") },
  { href: "/proxy", label: m2t("networkProxy") },
  { href: "/cookie", label: m2t("accounts") },
] as const;

const fieldClasses = { label: "settings-field-label", field: "settings-input-surface", input: "settings-input-text" };
const sttFields = settingsFields.voice.filter(({ key }) => key.startsWith("stt_"));
const apiGroups = [
  { id: "files", title: m2t("fileUpload"), fields: apiSettingsFields.files },
  { id: "tools", title: m2t("toolCalls2"), fields: apiSettingsFields.tools },
  { id: "sessions", title: m2t("sessionAndStability"), fields: apiSettingsFields.sessions },
] as const;
const acpCoreFields = settingsFields.acp.filter(({ key }) => key !== "enabled" && !key.startsWith("remote_"));
const acpRemoteFields = settingsFields.acp.filter(({ key }) => key.startsWith("remote_"));
const updateCoreFields = settingsFields.update.filter(({ key }) => !key.startsWith("webhook_"));
const updateWebhookFields = settingsFields.update.filter(({ key }) => key.startsWith("webhook_"));
const defaultTtsTestText = m2t("helloThisIsAMuseConnectVoice");

interface Editor {
  view: SettingsView;
  edits: SettingsEdits;
  busy: boolean;
  issue?: SettingIssue;
  change: (section: SettingsSection, field: SettingField, value?: SettingValue) => void;
}

const fieldId = (section: SettingsSection, key: string) => `settings-${section}-${key}`;
const sectionNames = (sections: string[]) => [...new Set(sections)].map(settingsSectionLabel).join(", ");

function SecretField({ id, field, configured, mask, edit, busy, onChange, error, action }: {
  id: string; field: Extract<SettingField, { kind: "secret" }>; configured: boolean; mask: string; edit?: SettingValue;
  busy: boolean; onChange: (value?: SettingValue) => void; error?: string; action?: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const clearing = configured && edit === "";
  const value = typeof edit === "string" ? edit : configured && !focused ? mask : "";
  const changeText = (text: string) => onChange(text.trim() && text !== mask ? text : undefined);
  const input = (
    <Input
      id={id}
      name={field.key}
      label={field.label}
      type="password"
      value={value}
      readOnly={busy}
      placeholder={configured && edit === undefined && focused ? mask : undefined}
      classNames={fieldClasses}
      autoComplete="new-password"
      autoCapitalize="off"
      spellCheck={false}
      error={error}
      aria-describedby={[configured ? `${id}-state` : "", field.hint ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={changeText}
      onPaste={field.multiple ? (event) => {
        const pasted = event.clipboardData.getData("text");
        if (busy || !/[\r\n]/.test(pasted)) return;
        event.preventDefault();
        const target = event.currentTarget;
        changeText(
          target.value.slice(0, target.selectionStart ?? 0) +
          pasted.trim().replace(/[\r\n]+/g, ",") +
          target.value.slice(target.selectionEnd ?? target.value.length),
        );
      } : undefined}
    />
  );
  return (
    <div className={field.wide ? "settings-secret settings-field-wide" : "settings-secret"}>
      {action ? <div className="settings-secret-entry">{input}{action}</div> : input}
      {configured && (
        <div className="settings-secret-state">
          <p id={`${id}-state`} aria-live="polite">
            <KeyRound size={12} aria-hidden="true" />
            {clearing ? m2t("clearAfterSaving") : edit ? m2t("saveAndReplace") : m2t("configured")}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="settings-secret-clear"
            disabled={busy}
            aria-label={`${clearing ? m2t("undoClear") : m2t("clear")} ${field.label}`}
            onClick={() => onChange(clearing ? undefined : "")}
          >
            {clearing ? m2t("undoClear") : m2t("clear")}
          </Button>
        </div>
      )}
      {field.hint && <p className="settings-field-hint" id={`${id}-help`}>{field.hint}</p>}
    </div>
  );
}

function Field({ section, field, editor, secretAction, row }: {
  section: SettingsSection; field: SettingField; editor: Editor; secretAction?: ReactNode; row?: boolean;
}) {
  const { view, edits, busy, issue, change } = editor;
  const id = fieldId(section, field.key);
  const saved = readSection(view, section);
  const edit = edits[section]?.[field.key];
  const value = edit ?? (field.kind === "number" ? formatNumberInput(field, saved[field.key]) : saved[field.key]);
  const error = issue?.section === section && issue.key === field.key ? issue.message : undefined;
  const set = (next?: SettingValue) => change(section, field, next);
  if (!isSettingFieldVisible(field, saved, edits[section])) return null;
  if (field.kind === "secret") {
    return (
      <SecretField
        id={id}
        field={field}
        configured={saved[`has_${field.key}`] === true}
        edit={edit}
        mask={view.secret_mask}
        busy={busy}
        onChange={set}
        error={error}
        action={secretAction}
      />
    );
  }
  const describedBy = [field.hint ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  if (field.kind === "switch") {
    return (
      <div className={row ? "settings-switch-row" : "settings-switch-inline"}>
        <Button
          id={id}
          name={field.key}
          variant="ghost"
          role="switch"
          aria-checked={value === true}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          className="settings-switch"
          disabled={busy}
          onClick={() => set(value !== true)}
        >
          <span>{field.label}</span>
          <span className="settings-switch-track" aria-hidden="true"><span /></span>
        </Button>
        {field.hint && <p className="settings-field-hint" id={`${id}-help`}>{field.hint}</p>}
        {error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}
      </div>
    );
  }

  const presets = field.kind === "text" ? field.presets : undefined;
  const wide = field.wide || Boolean(presets) || field.kind === "textarea";
  const numBounds = field.kind === "number" ? numberFieldBounds(field) : undefined;
  return (
    <div className={wide ? "settings-field settings-field-wide" : "settings-field"}>
      {field.kind === "select" ? (
        <>
          <ConsoleSelect
            id={id}
            name={field.key}
            label={field.label}
            value={String(value)}
            options={selectOptions(field.options, value)}
            disabled={busy}
            invalid={!!error}
            describedBy={describedBy}
            onChange={set}
          />
          {error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}
        </>
      ) : field.kind === "textarea" ? (
        <>
          <label className="settings-field-label" htmlFor={id}>{field.label}</label>
          <textarea
            id={id}
            name={field.key}
            className="settings-input-surface settings-input-text"
            rows={3}
            value={String(value ?? "")}
            placeholder={field.placeholder}
            readOnly={busy}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            onChange={(event) => set(event.target.value)}
          />
          {error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}
        </>
      ) : (
        <Input
          id={id}
          name={field.key}
          label={field.label}
          value={String(value ?? "")}
          readOnly={busy}
          classNames={fieldClasses}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          error={error}
          aria-describedby={describedBy}
          onChange={set}
          {...(field.kind === "number" && numBounds
            ? {
                type: "number",
                min: numBounds.min,
                max: numBounds.max,
                step: numBounds.step,
                inputMode: field.integer && !field.unit ? ("numeric" as const) : ("decimal" as const),
              }
            : { placeholder: field.kind === "text" ? field.placeholder : undefined })}
        />
      )}
      {field.hint && <p className="settings-field-hint" id={`${id}-help`}>{field.hint}</p>}
      {presets && (
        <div className="settings-presets" role="group" aria-label={m2t("presets", { 0: field.label })}>
          {presets.map((preset) => (
            <Button
              key={preset}
              variant="outline"
              size="sm"
              className="settings-preset"
              aria-pressed={value === preset}
              disabled={busy}
              onClick={() => set(preset)}
            >
              {preset}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Keeps a stored or environment value visible when it is not one of the presets. */
function selectOptions(
  options: ReadonlyArray<readonly [string, string]>,
  value: unknown,
): ReadonlyArray<readonly [string, string]> {
  if (typeof value !== "string" || value === "" || options.some(([key]) => key === value)) {
    return options;
  }
  return [...options, [value, value]];
}

/** Splits switches into full-width toggle rows and inputs into an aligned 2-column grid. */
function FieldTracks({ section, editor, fields = settingsFields[section], columns }: {
  section: SettingsSection; editor: Editor; fields?: readonly SettingField[]; columns?: 2 | 3;
}) {
  const saved = readSection(editor.view, section);
  const visible = fields.filter((field) => isSettingFieldVisible(field, saved, editor.edits[section]));
  const switches = visible.filter((field) => field.kind === "switch");
  const inputs = visible.filter((field) => field.kind !== "switch");
  return (
    <>
      {switches.length > 0 && (
        <div className="settings-switch-list">
          {switches.map((field) => <Field key={field.key} section={section} field={field} editor={editor} row />)}
        </div>
      )}
      {inputs.length > 0 && (
        <div className={columns === 3 ? "settings-input-grid settings-input-grid-3" : "settings-input-grid"}>
          {inputs.map((field) => <Field key={field.key} section={section} field={field} editor={editor} />)}
        </div>
      )}
    </>
  );
}

function SettingsCard({ id, title, subtitle, icon: Icon, action, children }: {
  id: string; title: string; subtitle?: string; icon: typeof Mic; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="panel settings-card" aria-labelledby={id}>
      <header className="settings-card-header">
        <div className="settings-card-title">
          <span className="icon-tile"><Icon size={17} aria-hidden="true" /></span>
          <div>
            <h2 id={id}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        {action && <div className="settings-card-action">{action}</div>}
      </header>
      {children}
    </section>
  );
}

function EndpointAddress({ label, url, notify }: { label: string; url: string; notify: Notify }) {
  return (
    <div className="settings-endpoint">
      <div>
        <span className="settings-endpoint-label">{label}</span>
        <code className="technical">{url}</code>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="action-button"
        aria-label={m2t("copy2", { 0: label })}
        onClick={() => void copyText(url, m2t("hasBeenCopied", { 0: label }), notify)}
      >
        <Copy size={14} aria-hidden="true" />{m2t("copy")}
      </Button>
    </div>
  );
}

function ApiSettingsPanel({ editor, notify }: { editor: Editor; notify: Notify }) {
  const [showGenerated, setShowGenerated] = useState(false);
  const draft = editor.edits.api?.keys;
  const generated = showGenerated && typeof draft === "string" && draft;
  const keyEditor: Editor = {
    ...editor,
    change(section, field, value) {
      setShowGenerated(false);
      editor.change(section, field, value);
    },
  };

  function generate() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const key = "sk-muse-" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    editor.change("api", apiSettingsFields.keys, key);
    setShowGenerated(true);
  }

  return (
    <SettingsCard
      id="settings-api-title"
      title={m2t("apiCompatibility2API")}
      subtitle={m2t("openaiAnthropicProtocolInterface")}
      icon={Plug}
      action={<Field section="api" field={apiSettingsFields.enabled} editor={editor} />}
    >
      <div className="settings-input-grid">
        <Field
          section="api"
          field={apiSettingsFields.keys}
          editor={keyEditor}
          secretAction={
            <Button variant="outline" size="sm" className="action-button" disabled={editor.busy} onClick={generate}>
              <KeyRound size={14} aria-hidden="true" />{m2t("generateAKey")}
            </Button>
          }
        />
        {generated && (
          <div className="settings-generated-key settings-field-wide">
            <div>
              <p role="status">{m2t("pleaseCopyThisImmediatelyOnceSaved")}</p>
              <code className="technical">{generated}</code>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="action-button"
              aria-label={m2t("copyTheGeneratedAPIKey")}
              onClick={() => void copyText(generated, m2t("apiKeyCopied"), notify)}
            >
              <Copy size={14} aria-hidden="true" />{m2t("copy")}
            </Button>
          </div>
        )}
        {apiSettingsFields.basics.map((field) => (
          <Field key={field.key} section="api" field={field} editor={editor} />
        ))}
      </div>
      {apiGroups.map(({ id, title, fields }) => (
        <div key={id} className="settings-subgroup" role="group" aria-labelledby={`settings-api-${id}-title`}>
          <h3 id={`settings-api-${id}-title`}>{title}</h3>
          <FieldTracks section="api" editor={editor} fields={fields} />
        </div>
      ))}
    </SettingsCard>
  );
}

type TtsPreview = { audioUrl: string; summary: string } | { error: string; authFailed?: boolean };

function TtsPanel({ api, editor }: { api: ConsoleApi; editor: Editor }) {
  const { view, edits, busy } = editor;
  const provider = (edits.voice?.tts_provider ?? readSection(view, "voice").tts_provider) as TtsProvider;
  const [text, setText] = useState(defaultTtsTestText);
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<TtsPreview>();
  const revision = useRef(0);
  const clearPreview = useCallback(() => {
    revision.current += 1;
    setPreview(undefined);
  }, []);
  useEffect(clearPreview, [view.voice, edits.voice, clearPreview]);

  async function test() {
    if (busy || testing) return;
    const currentRevision = revision.current;
    setTesting(true);
    setPreview(undefined);
    try {
      const result = await api.testTts({ text: text.trim() || defaultTtsTestText, voice: ttsPreviewVoice(view, edits.voice) });
      if (currentRevision !== revision.current) return;
      if (!result.ok) {
        setPreview({
          error: localizedBackendText(result.error) || (result.auth_failed ? m2t("pleaseCheckYourTTSAPIKey") : m2t("theAudioTestFailedPleaseTry")),
          authFailed: result.auth_failed,
        });
        return;
      }
      const audioUrl = api.mediaUrl(result.audio_url);
      if (!audioUrl) {
        setPreview({ error: m2t("noPlayablePreviewAudioWasReceived") });
        return;
      }
      const summary = [
        ttsProviderLabels[result.provider],
        result.model,
        `${result.duration_ms}\u00a0ms`,
        result.size_bytes == null ? "" : fileSize(result.size_bytes).replace(" ", "\u00a0"),
      ].filter(Boolean).join("，");
      setPreview({ audioUrl, summary });
    } catch (failure) {
      if (currentRevision === revision.current) setPreview({ error: errorText(failure, m2t("theAudioTestFailedPleaseTry")) });
    } finally {
      setTesting(false);
    }
  }

  const TestIcon = testing ? LoaderCircle : Volume2;
  const audio = preview && "audioUrl" in preview ? preview : undefined;
  return (
    <SettingsCard id="settings-tts-title" title={m2t("textToSpeechTTS")} icon={Volume2}>
      <FieldTracks section="voice" editor={editor} fields={ttsFieldsFor(provider)} />
      <div className="settings-subgroup" role="group" aria-label={m2t("speechSynthesisDemo")}>
        <h3>{m2t("audioTest")}</h3>
        <div className="settings-tts-test-controls">
          <Input
            className="settings-tts-test-input"
            classNames={fieldClasses}
            label={m2t("sampleText")}
            value={text}
            placeholder={defaultTtsTestText}
            onChange={(value) => { setText(value); clearPreview(); }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void test();
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="action-button"
            disabled={busy || testing}
            aria-busy={testing}
            onClick={() => void test()}
          >
            <TestIcon size={14} className={testing ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("preview2")}
          </Button>
        </div>
        <p className={audio ? "settings-tts-test-success" : "sr-only"} role="status">
          {audio ? <><CircleCheck size={15} aria-hidden="true" /><span>{audio.summary}</span></>
            : testing ? m2t("generatingPreviewAudio") : null}
        </p>
        {preview && "error" in preview && (
          <Trouble>{preview.authFailed && <strong>{m2t("ttsAuthenticationFailed")}</strong>}{preview.error}</Trouble>
        )}
        {audio && (
          <audio
            controls
            preload="metadata"
            src={audio.audioUrl}
            aria-label={m2t("audioSample")}
            onError={() => setPreview({ error: m2t("thePreviewAudioFailedToLoad") })}
          />
        )}
      </div>
    </SettingsCard>
  );
}

function PlatformEditor({ api, platform, onSelect, channels, editor, notify }: {
  api: ConsoleApi; platform: ImChannel; onSelect: (platform: ImChannel) => void;
  channels?: ChannelStatus[]; editor: Editor; notify: Notify;
}) {
  const [syncingTg, setSyncingTg] = useState(false);
  const { view, edits } = editor;
  const { label, protocol, icon: Icon } = imPlatforms[platform];
  const saved = readSection(view, platform);
  const mode = edits[platform]?.mode ?? saved.mode;
  const webhookPath = (mode === undefined || mode === "webhook") && typeof saved.webhook_path === "string"
    ? saved.webhook_path : undefined;
  const onebotReverseUrl = platform === "qq" && mode === "reverse"
    ? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/onebot/v11/ws`
    : undefined;
  const proxyNote = platform === "discord" || platform === "slack" || platform === "matrix"
    || platform === "whatsapp" || platform === "line";

  const enabledCount = imChannels.filter((ch) => view.channels[ch].enabled).length;
  const allFields = settingsFields[platform];
  const groupTriggerFields = allFields.filter((f) => f.key.startsWith("group_"));
  const primaryFields = allFields.filter((f) => !f.key.startsWith("group_"));
  const platformStatus = channels?.find((status) => status.channel === platform);
  const canSyncTelegram = platform === "telegram" && Boolean(platformStatus?.enabled && platformStatus?.connected);

  async function syncTelegram() {
    if (syncingTg) return;
    setSyncingTg(true);
    try {
      const res = await api.syncTelegramCommands();
      notify({
        title: res.ok ? m2t("theTelegramCommandMenuHasBeen") : m2t("synchronizationCommandMenuFailed"),
        description: res.detail,
        status: res.ok ? "success" : "error",
      });
    } catch (failure) {
      notify({ title: m2t("synchronizationCommandMenuFailed"), description: errorText(failure, m2t("pleaseTryAgainLater")), status: "error" });
    } finally {
      setSyncingTg(false);
    }
  }

  return (
    <div className="settings-stack">
      <div className="settings-im-picker">
        <div className="settings-im-picker-head">
          <span>{m2t("selectAPlatform")}</span>
          <span>{m2t("enabled")} {enabledCount} / {imChannels.length}</span>
        </div>
        <div className="settings-im-bar" role="group" aria-label={m2t("chooseAnIMPlatform")}>
          {imChannels.map((channel) => {
            const meta = imPlatforms[channel];
            const state = channelState(
              channels?.find((status) => status.channel === channel)
              ?? { enabled: view.channels[channel].enabled, connected: false },
            );
            const hasEdits = Boolean(edits[channel] && Object.keys(edits[channel]).length);
            return (
              <Button
                key={channel}
                variant="ghost"
                size="sm"
                className="settings-im-pill"
                aria-pressed={channel === platform}
                aria-controls="settings-platform-editor"
                aria-label={`${meta.label}，${state.label}`}
                onClick={() => onSelect(channel)}
              >
                <span className="settings-im-dot" data-state={state.id} aria-hidden="true" />
                <span>{meta.label}</span>
                {hasEdits && <span className="settings-dirty-dot" aria-label={m2t("thereAreUnsavedChanges")} />}
              </Button>
            );
          })}
        </div>
      </div>

      <SettingsCard
        id="settings-platform-title"
        title={label}
        subtitle={protocol}
        icon={Icon}
        action={
          <div className="settings-platform-actions">
            {canSyncTelegram && (
              <Button
                variant="outline"
                size="sm"
                className="action-button"
                disabled={syncingTg || editor.busy}
                aria-busy={syncingTg}
                onClick={() => void syncTelegram()}
              >
                <RefreshCw size={14} className={syncingTg ? "motion-safe:animate-spin" : ""} aria-hidden="true" />

                {m2t("synchronizationCommands")}
              </Button>
            )}
            <Field section={platform} field={enabledField} editor={editor} />
          </div>
        }
      >
        <div id="settings-platform-editor" className="settings-stack-tight">
          <FieldTracks key={platform} section={platform} editor={editor} fields={primaryFields} />
          {onebotReverseUrl && (
            <EndpointAddress label={m2t("reverseWebSocketAddress")} url={onebotReverseUrl} notify={notify} />
          )}
          {webhookPath && (
            <EndpointAddress label="Webhook URL" url={location.origin + webhookPath} notify={notify} />
          )}
          {proxyNote && (
            <p className="settings-proxy-note">
              <Network size={14} aria-hidden="true" />
              <span>

                {m2t("connectionRoutingFollow")}
                <a href="/proxy" target="_blank" rel="noopener noreferrer">{m2t("networkProxy")}</a>

                {m2t("configuration")}
              </span>
            </p>
          )}
          {groupTriggerFields.length > 0 && (
            <div className="settings-subgroup" role="group" aria-labelledby="settings-group-trigger-title">
              <h3 id="settings-group-trigger-title">{m2t("groupChatTriggersAndContext")}</h3>
              <FieldTracks section={platform} editor={editor} fields={groupTriggerFields} />
            </div>
          )}
          <div className="settings-subgroup" role="group" aria-labelledby="settings-access-title">
            <h3 id="settings-access-title">{m2t("accessPermissions")}</h3>
            <FieldTracks section={platform} editor={editor} fields={accessFields} columns={3} />
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}

function RuntimeSummaryCard({ runtime }: { runtime?: SettingsView["runtime"] }) {
  if (!runtime) return null;
  const rows = [
    { label: m2t("listeningAddress"), value: `${runtime.host}:${runtime.port}`, mono: true },
    { label: m2t("dataCatalog"), value: runtime.data_dir, mono: true },
    { label: m2t("administratorToken"), value: runtime.has_admin_token ? m2t("configured") : m2t("notConfiguredLocalAccessOnly"), mono: false },
    { label: m2t("simulationMode"), value: runtime.mock_mode ? m2t("enabled2") : m2t("closed"), mono: false },
  ];
  return (
    <SettingsCard id="settings-runtime-title" title={m2t("bootEnvironment")} subtitle={m2t("readOnlyChangesToEnvironmentVariables")} icon={Server}>
      <dl className="settings-runtime-grid">
        {rows.map(({ label, value, mono }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={mono ? "technical" : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}

function SettingsReview({ changes, editor, discard }: {
  changes: SettingChange[]; editor: Editor; discard: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog.Root onOpenChange={() => setConfirm(false)}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" disabled={editor.busy}>{m2t("viewChanges")}{changes.length})</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="proxy-dialog-overlay" />
        <Dialog.Content className="panel proxy-dialog settings-review" aria-describedby={undefined}>
          <Dialog.Title>{confirm ? m2t("doYouWantToDiscardAll") : m2t("changesToBeSaved", { 0: changes.length })}</Dialog.Title>
          <ul>
            {changes.map(({ section, field, before, after }) => {
              const label = `${settingsSectionLabel(section)}: ${field.label}`;
              return (
                <li key={fieldId(section, field.key)}>
                  <div>
                    <strong><span>{settingsSectionLabel(section)}</span>{field.label}</strong>
                    <p>{before} <span aria-label={m2t("changeTo")}>→</span> <b>{after}</b></p>
                  </div>
                  {!confirm && (
                    <Button variant="ghost" size="sm" aria-label={m2t("cancel2", { 0: label })} onClick={() => editor.change(section, field)}>
                      <Undo2 size={14} />{m2t("revoke")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="proxy-dialog-actions">
            {confirm ? (
              <>
                <Button variant="outline" onClick={() => setConfirm(false)}>{m2t("cancel")}</Button>
                <Button onClick={discard}>{m2t("confirmCancellation")}</Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setConfirm(true)}>{m2t("cancelAll")}</Button>
                <Dialog.Close asChild><Button>{m2t("continueEditing")}</Button></Dialog.Close>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SettingsPage({ api, notify, channels, onUpdated, onDirtyChange }: {
  api: ConsoleApi; notify: Notify; channels?: ChannelStatus[]; onUpdated: (response: SettingsUpdateResponse) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const resource = useResource(api.getSettings);
  const view = resource.data;
  const [nav, setNav] = useState<NavId>("im");
  const [platform, setPlatform] = useState<ImChannel>("qq");
  const [edits, setEdits] = useState<SettingsEdits>({});
  const [operation, setOperation] = useState<Operation>();
  const [issue, setIssue] = useState<SettingIssue>();
  const [requestError, setRequestError] = useState("");
  const { patch, changes, issue: invalid } = view ? settingsPatch(view, edits) : { patch: {}, changes: [] };
  const dirty = changes.length > 0;
  const busy = resource.loading || !!operation;

  const resetScope: SettingsSection[] = nav === "im" ? [platform]
    : nav === "system" ? ["logging", "update"]
    : [nav];
  const resetName = nav === "system" ? m2t("logsAndUpdates") : sectionNames(resetScope);

  useLayoutEffect(() => {
    if (!dirty) return;
    onDirtyChange(true);
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => {
      onDirtyChange(false);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (issue) document.getElementById(fieldId(issue.section, issue.key))?.focus();
  }, [issue]);

  useLayoutEffect(() => {
    document.getElementById("workspace")?.scrollTo({ top: 0 });
  }, [nav, platform]);

  function change(section: SettingsSection, field: SettingField, value?: SettingValue) {
    if (!view || busy) return;
    const base = field.kind === "secret" ? undefined : readSection(view, section)[field.key];
    const original = field.kind === "number" ? formatNumberInput(field, base) : base;
    setEdits((current) => {
      const next = { ...current };
      const delta = { ...next[section] };
      if (value === undefined || value === original) delete delta[field.key];
      else delta[field.key] = value;
      if (Object.keys(delta).length) next[section] = delta;
      else delete next[section];
      return next;
    });
    if (issue?.section === section && issue.key === field.key) setIssue(undefined);
    setRequestError("");
  }

  function showIssue(next: SettingIssue) {
    const { section } = next;
    if (isImChannel(section)) { setPlatform(section); setNav("im"); }
    else if (section === "logging" || section === "update") setNav("system");
    else setNav(section);
    setIssue(next);
  }

  function apply(response: SettingsUpdateResponse) {
    resource.update(() => response.settings);
    onUpdated(response);
  }

  function report(message: string, title: string) {
    setRequestError(message);
    notify({ title, description: message, status: "error" });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view || busy || !dirty) return;
    setRequestError("");
    if (invalid) { showIssue(invalid); return; }
    setIssue(undefined);
    setOperation("save");
    try {
      const response = await api.updateSettings(patch);
      if (!response.ok) throw new ApiError(0, m2t("theServiceWasNotSavedPlease"));
      apply(response);
      setEdits({});
      const reloaded = sectionNames(response.reloaded_sections);
      notify({
        title: m2t("systemSettingsHaveBeenSaved"),
        description: reloaded ? m2t("hotUpdate", { 0: reloaded }) : undefined,
        status: "success",
      });
    } catch (failure) {
      const message = errorText(failure, m2t("failedToSaveSettingsPleaseTry"));
      const match = /\b([a-z_]+)\.([a-z_]+)\b/.exec(message);
      if (match && isSettingsSection(match[1])) {
        const section = match[1];
        const field = settingField(section, match[2]);
        if (field && isSettingFieldVisible(field, readSection(view, section), edits[section])) {
          showIssue({ section, key: field.key, message });
          notify({ title: m2t("failedToSaveSettings"), status: "error" });
          return;
        }
      }
      report(message, m2t("failedToSaveSettings"));
    } finally {
      setOperation(undefined);
    }
  }

  async function reset() {
    if (busy || !view) return;
    setRequestError("");
    setOperation("reset");
    const done: SettingsSection[] = [];
    const reloaded: string[] = [];
    try {
      for (const section of resetScope) {
        const response = await api.resetSettings(section);
        if (!response.ok) throw new ApiError(0, m2t("serviceRestorationHasNotBeenConfirmed"));
        done.push(section);
        reloaded.push(...response.reloaded_sections);
        apply(response);
        setEdits((current) => {
          const next = { ...current };
          delete next[section];
          return next;
        });
        setIssue((current) => current?.section === section ? undefined : current);
      }
      notify({
        title: m2t("theDefaultConfigurationForHasBeen", { 0: resetName }),
        description: reloaded.length ? m2t("hotUpdate", { 0: sectionNames(reloaded) }) : undefined,
        status: "success",
      });
    } catch (failure) {
      const message = errorText(failure, m2t("restoringDefaultsFailedPleaseTryAgain"));
      report(
        done.length ? m2t("hasBeenRestored", { 0: sectionNames(done), 1: settingsSectionLabel(resetScope[done.length]), 2: message }) : message,
        m2t("restoringDefaultsFailed"),
      );
    } finally {
      setOperation(undefined);
    }
  }

  const editor = view && { view, edits, busy, issue, change };
  const SaveIcon = operation === "save" ? LoaderCircle : Save;
  const ResetIcon = operation === "reset" ? LoaderCircle : RotateCcw;
  const dirtySections = new Set(changes.map((c) => c.section));
  const enabledChannelsCount = view ? imChannels.filter((ch) => view.channels[ch].enabled).length : 0;

  return (
    <form className="page settings-page" noValidate onSubmit={(event) => void save(event)} aria-busy={!!operation}>
      <PageHeading title={m2t("settings")} accent={m2t("heroSettingsAccent")} lead={m2t("heroSettingsLead")}>
        {view && (
          <Badge tone={view.source === "runtime" ? "info" : "neutral"}>
            {view.source === "runtime" ? m2t("runtimePersistence") : m2t("defaultEnvironmentVariables")}
          </Badge>
        )}
        <AlertDialog.Root>
          <AlertDialog.Trigger asChild>
            <Button variant="outline" size="sm" className="action-button" disabled={!view || busy} aria-busy={operation === "reset"}>
              <ResetIcon size={14} className={operation === "reset" ? "motion-safe:animate-spin" : ""} aria-hidden="true" />

              {m2t("restore2")}{resetName}{m2t("toDefaults")}
            </Button>
          </AlertDialog.Trigger>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="proxy-dialog-overlay" />
            <AlertDialog.Content className="panel proxy-dialog">
              <AlertDialog.Title>{m2t("restore2")}{resetName}{m2t("toTheDefaultConfiguration")}</AlertDialog.Title>
              <AlertDialog.Description>

                {m2t("itWillImmediatelyRevertToThe")}{resetScope.some((section) => edits[section]) && ` ${m2t("unsavedChangesInTheCurrentSection")}`}
              </AlertDialog.Description>
              <div className="proxy-dialog-actions">
                <AlertDialog.Cancel asChild><Button variant="outline" className="action-button">{m2t("cancel")}</Button></AlertDialog.Cancel>
                <AlertDialog.Action asChild><Button className="action-button" onClick={() => void reset()}>{m2t("restoreDefaults")}</Button></AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </PageHeading>

      {!!resource.error && <Trouble retry={() => void resource.refresh()}>{errorText(resource.error, m2t("failedToReadSystemSettings"))}</Trouble>}
      {requestError && <Trouble>{requestError}</Trouble>}
      {!view && resource.loading && <Busy>{m2t("loadingSystemSettings")}</Busy>}

      {editor && (
        <div className="settings-workspace">
          <nav className="settings-directory" aria-label={m2t("setCategories")}>
            {navGroups.map((group) => (
              <div key={group.id} className="settings-dir-group">
                <span className="settings-dir-heading">{group.title}</span>
                {group.items.map(({ id, label, icon: Icon, sections }) => {
                  const hasDirty = sections.some((sec) => dirtySections.has(sec));
                  return (
                    <button
                      key={id}
                      type="button"
                      className="settings-dir-item"
                      aria-current={nav === id ? "page" : undefined}
                      onClick={() => setNav(id)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span className="settings-dir-label">{label}</span>
                      {id === "im" && <span className="settings-dir-count">{enabledChannelsCount}/{imChannels.length}</span>}
                      {hasDirty && <span className="settings-dirty-dot" aria-label={m2t("thereAreUnsavedChanges")} />}
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="settings-dir-group settings-dir-links">
              <span className="settings-dir-heading">{m2t("separateConfigurationPage")}</span>
              {relatedPages.map(({ href, label }) => (
                <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="settings-dir-link">
                  <span>{label}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
              ))}
            </div>
          </nav>

          <div className="settings-stage">
            {nav === "im" && (
              <PlatformEditor
                api={api}
                platform={platform}
                onSelect={setPlatform}
                channels={channels}
                editor={editor}
                notify={notify}
              />
            )}

            {nav === "voice" && (
              <div className="settings-stack">
                <SettingsCard id="settings-stt-title" title={m2t("speechToTextSTT2")} subtitle={m2t("openaiCompatibleTranscriptionAPI")} icon={Mic}>
                  <FieldTracks section="voice" editor={editor} fields={sttFields} />
                </SettingsCard>
                <TtsPanel api={api} editor={editor} />
              </div>
            )}

            {nav === "muse" && (
              <SettingsCard id="settings-muse-title" title={m2t("museBehavior")} subtitle={m2t("pollingFrequencyResponseSilenceWindowAnd")} icon={Timer}>
                <FieldTracks section="muse" editor={editor} />
              </SettingsCard>
            )}

            {nav === "browser" && (
              <SettingsCard id="settings-browser-title" title={m2t("webLogin")} subtitle={m2t("builtInHeadlessBrowserAndRemote")} icon={Monitor}>
                <FieldTracks section="browser" editor={editor} />
              </SettingsCard>
            )}

            {nav === "api" && <ApiSettingsPanel editor={editor} notify={notify} />}

            {nav === "acp" && (
              <SettingsCard
                id="settings-acp-title"
                title={m2t("acpAccess")}
                subtitle={m2t("agentClientProtocolLocalAndRemote")}
                icon={SquareTerminal}
                action={<Field section="acp" field={settingsFields.acp[0]} editor={editor} />}
              >
                <FieldTracks section="acp" editor={editor} fields={acpCoreFields} />
                <div className="settings-subgroup" role="group" aria-labelledby="settings-acp-remote-title">
                  <h3 id="settings-acp-remote-title">{m2t("remoteBridging")}</h3>
                  <FieldTracks section="acp" editor={editor} fields={acpRemoteFields} />
                </div>
              </SettingsCard>
            )}

            {nav === "media" && (
              <SettingsCard id="settings-media-title" title={m2t("mediaAndStorage")} subtitle={m2t("attachmentCacheCleanupAndUploadLimits")} icon={FolderCog}>
                <FieldTracks section="media" editor={editor} />
              </SettingsCard>
            )}

            {nav === "system" && (
              <div className="settings-stack">
                <SettingsCard id="settings-logging-title" title={m2t("operationalLog")} subtitle={m2t("changesTakeEffectImmediatelyAfterSaving")} icon={ScrollText}>
                  <FieldTracks section="logging" editor={editor} />
                </SettingsCard>
                <SettingsCard id="settings-update-title" title={m2t("checkForUpdates")} subtitle={m2t("versionMonitoringAutomaticBackupsAndContainer")} icon={RadioTower}>
                  <FieldTracks section="update" editor={editor} fields={updateCoreFields} />
                  <div className="settings-subgroup" role="group" aria-labelledby="settings-update-webhook-title">
                    <h3 id="settings-update-webhook-title">{m2t("onlineContainerUpdates")}</h3>
                    <FieldTracks section="update" editor={editor} fields={updateWebhookFields} />
                  </div>
                </SettingsCard>
                <RuntimeSummaryCard runtime={view?.runtime} />
              </div>
            )}

            {dirty && (
              <div className="settings-save-bar" role="region" aria-label={m2t("saveChanges")}>
                <div className="settings-save-bar-info">
                  <span className="settings-dirty-dot" aria-hidden="true" />
                  <span>{m2t("thereAre")} <strong>{changes.length}</strong>  {m2t("changesToThisItemWereNot")}</span>
                  <SettingsReview
                    changes={changes}
                    editor={editor}
                    discard={() => {
                      setEdits({});
                      setIssue(undefined);
                      setRequestError("");
                    }}
                  />
                </div>
                <div className="settings-save-bar-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setEdits({});
                      setIssue(undefined);
                      setRequestError("");
                    }}
                  >

                    {m2t("revoke")}
                  </Button>
                  <Button type="submit" size="sm" className="action-button" disabled={busy} aria-busy={operation === "save"}>
                    <SaveIcon size={14} className={operation === "save" ? "motion-safe:animate-spin" : ""} aria-hidden="true" />

                    {m2t("saveAndApplyImmediately")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
