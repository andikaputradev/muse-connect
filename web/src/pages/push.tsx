import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity, BellRing, CircleAlert, LoaderCircle,
  Plus, RadioTower, RefreshCw, Save, Send, SlidersHorizontal, Trash2, UsersRound, type LucideIcon,
} from "lucide-react";
import { AlertDialog } from "radix-ui";
import { Badge, Busy, PageHeading, Trouble, type Notify } from "@/components/console/primitives";
import { ConsoleSelect } from "@/components/console/select";
import { Button } from "@/components/motion/button/base";
import { Checkbox } from "@/components/motion/checkbox";
import { Input } from "@/components/motion/input";
import { useResource } from "@/hooks/use-resource";
import { errorText, type ConsoleApi } from "@/lib/api";
import { channelLabel, channelState, imChannels, imPlatforms, isImChannel } from "@/lib/channels";
import type {
  ImChannel, ProactiveForwardMode, ProactivePushConfig, PushConfigResponse, PushResolvedTarget, PushRoute, PushSendResponse,
} from "@/lib/contracts";
import { stampLabel } from "@/lib/presentation";
import { localizedBackendText, m2t } from "@/lib/language";


const forwardModes = {
  all_unhandled: {
    label: m2t("allUnreadMessages"), detail: m2t("forwardRepliesGeneratedByMuseS"),
  },
  proactive_only: {
    label: m2t("purelyProactiveOutreachOnly"), detail: m2t("forwardOnlyPureProactivelySentMessages"),
  },
} satisfies Record<ProactiveForwardMode, { label: string; detail: string }>;
const forwardModeOptions = ["all_unhandled", "proactive_only"] as const;
const policyOptions = [
  { field: "include_admins", label: m2t("automaticallyIncludeAdministrators") },
  { field: "fallback_to_allowed", label: m2t("fallBackToTheWhitelistActive") },
  { field: "watch_bound_sessions", label: m2t("synchronouslyMonitorBoundSubConversations") },
  { field: "include_source_prefix", label: m2t("appendMuseProactiveMessageSourcePrefix") },
] as const;
const channelOptions = imChannels.map((value) => [value, imPlatforms[value].label] as const);
const scopeOptions = [["private", m2t("privateMessage")], ["group", m2t("groupChat")]] as const;
type SendScope = ImChannel | "all" | "target";
const sendOptions: ReadonlyArray<readonly [SendScope, string]> = [
  ["all", m2t("allIMsAreEnabled")],
  ...channelOptions.map(([value, label]) => [value, m2t("only", { 0: label })] as const),
  ["target", m2t("specifyASingleTarget")],
];
const sourceLabels: Record<string, string> = {
  route: m2t("customSubscriptions"), admin: m2t("administrator"), allowed_fallback: m2t("automaticRollback"),
};
const fieldClasses = { label: "push-field-label", field: "push-input-surface" };
const testNotice = m2t("systemTestingNoticeTheMusePush");

type Policy = Omit<ProactivePushConfig, "routes">;
type PolicyPatch = Partial<Policy>;
type Address = Pick<PushRoute, "channel" | "scope" | "chat_id" | "thread_id">;
type AddressDraft = Omit<Address, "thread_id"> & { thread_id: string };
type Target = Omit<PushResolvedTarget, "source">;
type RouteEdit = { kind: "add" | "toggle" | "remove"; route: PushRoute };
type ConfigEdit = RouteEdit | { kind: "policy"; patch: PolicyPatch };

const emptyAddress: AddressDraft = { channel: "telegram", scope: "private", chat_id: "", thread_id: "" };
const changeLabels = {
  policy: { success: m2t("pushSettingsHaveBeenSaved"), failure: m2t("failedToSavePushConfiguration") },
  add: { success: m2t("recipientAdded"), failure: m2t("failedToAddARecipient") },
  toggle: { success: m2t("subscriptionStatusHasBeenUpdated"), failure: m2t("failedToUpdateSubscriptionStatus") },
  remove: { success: m2t("theRecipientHasBeenDeleted"), failure: m2t("failedToDeleteTheRecipient") },
};

function hasTopic({ channel, scope }: AddressDraft) {
  return (channel === "telegram" || channel === "feishu" || channel === "slack") && scope === "group";
}

function addressPayload(value: AddressDraft): Address {
  const topic = value.thread_id.trim();
  return {
    channel: value.channel, scope: value.scope, chat_id: value.chat_id.trim(),
    thread_id: hasTopic(value) ? (value.channel === "telegram" ? topic.replace(/^0+/, "") : topic) || null : null,
  };
}

function targetKey({ channel, scope, chat_id, thread_id }: Omit<Target, "label">) {
  return `${channel}:${scope}:${chat_id}${thread_id ? `:topic:${thread_id}` : ""}`;
}

function targetScope(target: Target) {
  return `${channelLabel(target.channel)} ${target.scope === "group" ? m2t("groupChat") : m2t("privateMessage")}`;
}

function targetName(target: Target) {
  return target.label || `${targetScope(target)} ${target.chat_id}${target.thread_id ? m2t("topic2", { 0: target.thread_id }) : ""}`;
}

function policyPatch(saved: Policy, edits: PolicyPatch): PolicyPatch {
  const patch = { ...edits };
  for (const field of Object.keys(patch) as (keyof Policy)[]) {
    const value = patch[field];
    if (value === saved[field] || (Array.isArray(value)
      && value.length === saved.channels.length && value.every((channel) => saved.channels.includes(channel)))) {
      delete patch[field];
    }
  }
  return patch;
}

function editRoutes(routes: PushRoute[], { kind, route }: RouteEdit): PushRoute[] | string {
  if (kind === "add") {
    return routes.some((item) => item.route_id === route.route_id)
      ? m2t("thisConversationIsNowInYour")
      : [...routes, route];
  }
  if (!routes.some((item) => item.route_id === route.route_id)) return m2t("thisSubscriptionHasBeenRemovedAnd");
  return kind === "remove" ? routes.filter((item) => item.route_id !== route.route_id)
    : routes.map((item) => item.route_id === route.route_id ? { ...item, enabled: !route.enabled } : item);
}

function ActionIcon({ icon: Icon, busy }: { icon: LucideIcon; busy?: boolean }) {
  return busy ? <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />
    : <Icon size={15} aria-hidden="true" />;
}

function PushToggle({ label, accessibleName, checked, disabled, compact, onChange }: {
  label: string; accessibleName?: string; checked: boolean; disabled: boolean; compact?: boolean;
  onChange: (value: boolean) => void;
}) {
  return <Button role="switch" variant="ghost" className={compact ? "push-switch push-switch-compact" : "push-switch"}
    aria-label={accessibleName} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
    <span>{label}</span><span className="push-switch-track" aria-hidden="true"><span /></span>
  </Button>;
}

function PushSnapshot({ data }: { data: PushConfigResponse }) {
  const { config, channels, watcher, resolved_targets: targets } = data;
  const selected = config.channels;
  return (
    <section className="info-snapshot push-snapshot" aria-label={m2t("pushOperationalStatus")}>
      <dl className="panel info-kpi-grid">
        <div className="info-kpi">
          <dt><BellRing size={16} aria-hidden="true" />{m2t("forwardStatus")}</dt>
          <dd><div className="push-state-badges">
            <Badge tone={config.enabled ? "success" : "neutral"}>{config.enabled ? m2t("enabled2") : m2t("suspended")}</Badge>
            <Badge>{forwardModes[config.forward_mode].label}</Badge>
          </div></dd>
        </div>
        <div className="info-kpi">
          <dt><RadioTower size={16} aria-hidden="true" />{m2t("forwardingChannelsHaveBeenEnabled")}</dt>
          <dd>
            {selected.length ? <ul className="push-channel-value">
              {selected.map((channel) => <li key={channel}>{channelLabel(channel)}</li>)}
            </ul> : <span className="info-kpi-value">{m2t("notSelected")}</span>}
            {!!selected.length && <p className="info-kpi-detail">{channels.filter(({ channel, enabled, connected }) => selected.includes(channel) && enabled && connected).length}  {m2t("online2")}</p>}
          </dd>
        </div>
        <div className="info-kpi">
          <dt><UsersRound size={16} aria-hidden="true" />{m2t("numberOfValidlyReceivedTargets")}</dt>
          <dd><span className="info-kpi-value">{targets.length}</span></dd>
        </div>
        <div className="info-kpi">
          <dt><Activity size={16} aria-hidden="true" />{m2t("monitoringAndStatistics")}</dt>
          <dd>
            <div className="push-watch-counts">
              <span>{m2t("monitoring")} <strong>{watcher.watched_sessions}</strong>  {m2t("aSession")}</span>
              <span>{m2t("totalShares")} <strong>{watcher.forwarded_count}</strong>  {m2t("items")}</span>
            </div>
            <p className="info-kpi-detail">{watcher.last_poll_at
              ? <>{m2t("recentTests")} <time className="technical" dateTime={watcher.last_poll_at}>{stampLabel(watcher.last_poll_at)}</time></>
              : m2t("notYetDetected")}</p>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function PolicyPanel({ data, busy, saving, onSave }: {
  data: PushConfigResponse; busy: boolean; saving: boolean; onSave: (patch: PolicyPatch) => Promise<boolean>;
}) {
  const saved = data.config;
  const [edits, setEdits] = useState<PolicyPatch>({});
  const patch = policyPatch(saved, edits);
  const draft = { ...saved, ...patch };
  const dirty = Object.keys(patch).length > 0;

  // Refreshes and route saves keep any policy fields that still differ from the server.
  useEffect(() => {
    setEdits((current) => Object.keys(current).length ? policyPatch(saved, current) : current);
  }, [saved]);

  function change<K extends keyof Policy>(field: K, value: Policy[K]) {
    setEdits((current) => policyPatch(saved, { ...current, [field]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty && !busy && await onSave(patch)) setEdits({});
  }

  return (
    <section className="panel push-panel" aria-labelledby="push-policy-title">
      <div className="section-heading">
        <SlidersHorizontal size={19} aria-hidden="true" /><h2 id="push-policy-title">{m2t("forwardingPoliciesAndIMChannels")}</h2>
      </div>
      <form className="push-form" onSubmit={save}>
        <div className="push-policy-grid">
          <div className="push-policy-column">
            <PushToggle label={m2t("enableAutomaticForwardingOfActiveMessages")} checked={draft.enabled} disabled={busy}
              onChange={(enabled) => change("enabled", enabled)} />
            <ul className="push-channel-list" aria-label={m2t("imForwardingChannels")}>
              {imChannels.map((channel) => {
                const diagnostic = data.channels.find((item) => item.channel === channel);
                const { label: name, icon: Icon } = imPlatforms[channel];
                const state = channelState(diagnostic);
                return <li className="push-channel" key={channel}>
                  <div className="push-channel-line">
                    <span className="icon-tile"><Icon size={16} aria-hidden="true" /></span>
                    <div className="push-channel-name">
                      <h3>{name}</h3>
                      <div className="push-channel-meta">
                        <Badge tone={state.tone}>{state.id === "waiting" ? m2t("notConnected") : state.label}</Badge>
                        {diagnostic && <span>{diagnostic.resolved_targets_count}  {m2t("goals")}</span>}
                      </div>
                    </div>
                    <PushToggle label={m2t("forwarded")} accessibleName={m2t("forwarded2", { 0: name })} compact
                      checked={draft.channels.includes(channel)} disabled={busy}
                      onChange={(enabled) => change("channels", enabled
                        ? [...draft.channels, channel]
                        : draft.channels.filter((value) => value !== channel))} />
                  </div>
                  {diagnostic?.warning && <div className="proxy-callout push-channel-warning">
                    <CircleAlert size={16} aria-hidden="true" /><span>{diagnostic.warning}</span>
                  </div>}
                </li>;
              })}
            </ul>
          </div>
          <div className="push-policy-column">
            <fieldset className="push-modes" disabled={busy}>
              <legend className="push-field-label">{m2t("scopeOfDistribution")}</legend>
              <div className="push-mode-options">
                {forwardModeOptions.map((mode) => (
                  <label key={mode}>
                    <input type="radio" name="push-forward-mode" value={mode} checked={draft.forward_mode === mode}
                      onChange={() => change("forward_mode", mode)} />
                    <span><strong>{forwardModes[mode].label}{mode === "all_unhandled" && m2t("recommended2")}</strong>
                      <small>{forwardModes[mode].detail}</small></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="push-policy-options">
              {policyOptions.map(({ field, label }) => (
                <PushToggle key={field} label={label} checked={draft[field]} disabled={busy}
                  onChange={(value) => change(field, value)} />
              ))}
            </div>
          </div>
        </div>
        <div className="push-form-actions push-policy-actions">
          <span role="status">{dirty && <Badge tone="warning">{m2t("changesNotSaved")}</Badge>}</span>
          <Button type="submit" className="action-button" disabled={busy || !dirty} aria-busy={saving}>
            <ActionIcon icon={Save} busy={saving} />{m2t("saveConfiguration")}
          </Button>
        </div>
      </form>
    </section>
  );
}

function AddressFields({ value, busy, onChange, children }: {
  value: AddressDraft; busy: boolean; onChange: (value: AddressDraft) => void; children?: ReactNode;
}) {
  const update = (patch: Partial<AddressDraft>) => {
    const next = { ...value, ...patch };
    onChange(next.channel === value.channel && hasTopic(next) ? next : { ...next, thread_id: "" });
  };
  const telegramTopic = value.channel === "telegram";
  return (
    <div className="push-address-fields">
      <ConsoleSelect label={m2t("channel")} value={value.channel} options={channelOptions} disabled={busy}
        onChange={(channel) => update({ channel })} />
      <ConsoleSelect label={m2t("sessionScope")} value={value.scope} options={scopeOptions} disabled={busy}
        onChange={(scope) => update({ scope })} />
      <Input label="Chat ID" required value={value.chat_id} readOnly={busy}
        placeholder={value.channel === "matrix" ? m2t("roomServerOrUserServer") : m2t("userIDOrGroupID")}
        autoComplete="off" autoCapitalize="off" spellCheck={false}
        pattern={value.channel === "matrix" ? "\\S+" : "[^:]+"}
        title={m2t("pleaseEnterAValidChatID")} classNames={fieldClasses} onChange={(chat_id) => update({ chat_id })} />
      {hasTopic(value) && <Input label={m2t("topicIDOptional")} value={value.thread_id} readOnly={busy}
        inputMode={telegramTopic ? "numeric" : undefined} autoComplete="off" spellCheck={false}
        pattern={telegramTopic ? "\\s*(?:\\d*[1-9]\\d*)?\\s*" : "\\s*(?:[^:\\s]+)?\\s*"}
        title={telegramTopic ? m2t("pleaseEnterAPositiveIntegerTopic") : m2t("pleaseEnterAValidTopicID")}
        classNames={fieldClasses} onChange={(thread_id) => update({ thread_id })} />}
      {children}
    </div>
  );
}

function TargetIdentity({ target }: { target: Target }) {
  const scope = targetScope(target);
  return <div className="push-target">
    <strong>{target.label || scope}</strong>
    <p>
      {target.label && <span>{scope}</span>}
      <code className="technical">{target.chat_id}</code>
      {target.thread_id && <span>{m2t("topic")} <code className="technical">{target.thread_id}</code></span>}
    </p>
  </div>;
}

function RemoveRoute({ route, busy, onRemove }: { route: PushRoute; busy: boolean; onRemove: () => void }) {
  return <AlertDialog.Root>
    <AlertDialog.Trigger asChild>
      <Button variant="ghost" size="icon" className="push-remove" disabled={busy}
        aria-label={m2t("unsubscribeFrom", { 0: targetName(route) })} title={m2t("unsubscribe")}><Trash2 size={16} aria-hidden="true" /></Button>
    </AlertDialog.Trigger>
    <AlertDialog.Portal>
      <AlertDialog.Overlay className="proxy-dialog-overlay" />
      <AlertDialog.Content className="panel proxy-dialog">
        <AlertDialog.Title>{m2t("deleteACustomSubscription")}</AlertDialog.Title>
        <AlertDialog.Description>{targetName(route)}</AlertDialog.Description>
        <div className="proxy-dialog-actions">
          <AlertDialog.Cancel asChild><Button variant="outline" className="action-button">{m2t("cancel")}</Button></AlertDialog.Cancel>
          <AlertDialog.Action asChild><Button className="action-button" onClick={onRemove}>{m2t("unsubscribe")}</Button></AlertDialog.Action>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}

function RecipientPanel({ data, busy, adding, onEdit }: {
  data: PushConfigResponse; busy: boolean; adding: boolean; onEdit: (edit: RouteEdit) => Promise<boolean>;
}) {
  const [address, setAddress] = useState(emptyAddress);
  const [label, setLabel] = useState("");
  const { config, resolved_targets: targets } = data;

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = addressPayload(address);
    if (!target.chat_id || busy) return;
    if (await onEdit({ kind: "add", route: { ...target, route_id: targetKey(target), label: label.trim(), enabled: true } })) {
      setAddress({ ...address, chat_id: "", thread_id: "" });
      setLabel("");
    }
  }

  return (
    <section className="panel push-panel" aria-labelledby="push-targets-title">
      <div className="section-heading">
        <UsersRound size={19} aria-hidden="true" /><h2 id="push-targets-title">{m2t("receivingTargetManagement")}</h2>
      </div>
      <form className="push-form" onSubmit={add}>
        <AddressFields value={address} busy={busy} onChange={setAddress}>
          <Input label={m2t("noteTitleOptional")} className="push-route-label" value={label} readOnly={busy}
            classNames={fieldClasses} onChange={setLabel} />
        </AddressFields>
        <div className="push-form-actions push-add-actions">
          <p className="push-support">{m2t("youCanAlsoSendItIn")} <code>/push here</code>{m2t("subscribeToTheCurrentSession")}</p>
          <Button type="submit" className="action-button" disabled={busy || !address.chat_id.trim()} aria-busy={adding}>
            <ActionIcon icon={Plus} busy={adding} />{m2t("addAGoal")}
          </Button>
        </div>
      </form>
      <div className="push-target-lists">
        <div>
          <h3 id="push-subscriptions-title">{m2t("customSubscriptions")}</h3>
          {config.routes.length ? (
            <ul className="push-records" aria-labelledby="push-subscriptions-title">
              {config.routes.map((route) => (
                <li className="push-record" key={route.route_id}>
                  <TargetIdentity target={route} />
                  <div className="push-record-actions">
                    <PushToggle label={route.enabled ? m2t("enabled") : m2t("disabled2")} accessibleName={m2t("activateSubscription", { 0: targetName(route) })}
                      compact checked={route.enabled} disabled={busy} onChange={() => void onEdit({ kind: "toggle", route })} />
                    <RemoveRoute route={route} busy={busy} onRemove={() => void onEdit({ kind: "remove", route })} />
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="push-list-empty">{m2t("noCustomSubscriptionsAtThisTime")}</p>}
        </div>
        <div>
          <h3 id="push-resolved-title">{m2t("allCurrentlyActiveReceivingTargets")}</h3>
          {targets.length ? (
            <ul className="push-records" aria-labelledby="push-resolved-title">
              {targets.map((target) => (
                <li className="push-record" key={targetKey(target)}>
                  <TargetIdentity target={target} />
                  <Badge>{sourceLabels[target.source] ?? target.source}</Badge>
                </li>
              ))}
            </ul>
          ) : <p className="push-list-empty">{m2t("noValidDestinationFound")}</p>}
        </div>
      </div>
    </section>
  );
}

function DeliveryResults({ result }: { result: PushSendResponse }) {
  return <div className="push-deliveries">
    <div className="push-delivery-summary" role="status">
      <h3 id="push-delivery-title">{m2t("serviceResults")}</h3>
      <span>{m2t("succeeded")} {result.sent_count}  {m2t("sentFailed2")} {result.failed_count}  {m2t("items")}</span>
    </div>
    <ul className="push-records" aria-labelledby="push-delivery-title">
      {result.deliveries.map((delivery) => (
        <li className="push-record" key={targetKey(delivery)}>
          <TargetIdentity target={delivery} />
          <Badge tone={delivery.ok ? "success" : "danger"}>{delivery.ok ? m2t("delivered") : m2t("failedToSend")}</Badge>
          {!delivery.ok && <p className="push-delivery-error">{localizedBackendText(delivery.error) || m2t("theChannelDidNotReturnAny")}</p>}
        </li>
      ))}
    </ul>
  </div>;
}

function SendPanel({ api, notify }: { api: ConsoleApi; notify: Notify }) {
  const [scope, setScope] = useState<SendScope>("all");
  const [address, setAddress] = useState(emptyAddress);
  const [text, setText] = useState("");
  const [includePrefix, setIncludePrefix] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<PushSendResponse>();
  const [error, setError] = useState("");
  const target = scope === "target" ? addressPayload(address) : null;
  const canSend = !sending && !!text.trim() && (target === null || !!target.chat_id);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError("");
    setResult(undefined);
    try {
      const response = await api.sendPushMessage({
        text: text.trim(),
        channels: isImChannel(scope) ? [scope] : null,
        include_prefix: includePrefix,
        target,
      });
      setResult(response);
      const complete = response.ok && response.failed_count === 0;
      if (complete) setText("");
      notify({
        title: complete ? m2t("theNotificationHasBeenSent") : response.sent_count ? m2t("someNotificationsFailedToSend") : m2t("failedToSendNotification"),
        description: m2t("succeededFailed", { 0: response.sent_count, 1: response.failed_count }),
        status: complete ? "success" : "error",
      });
    } catch (failure) {
      const message = errorText(failure, m2t("failedToSendTheNotificationPlease"));
      setError(message);
      notify({ title: m2t("failedToSendNotification"), description: message, status: "error" });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel push-panel" aria-labelledby="push-send-title">
      <div className="section-heading"><Send size={19} aria-hidden="true" /><h2 id="push-send-title">{m2t("sendProactivelyTestNotification")}</h2></div>
      <form className="push-form" onSubmit={send}>
        <div className="push-send-grid">
          <div className="push-send-controls">
            <ConsoleSelect label={m2t("deliveryRange")} value={scope} options={sendOptions} disabled={sending} onChange={setScope} />
            {scope === "target" && <AddressFields value={address} busy={sending} onChange={setAddress} />}
          </div>
          <div className="push-message">
            <div className="push-message-heading">
              <label htmlFor="push-message-text" className="push-field-label">{m2t("noticeContent")}</label>
              <Button variant="ghost" size="sm" className="action-button" disabled={sending}
                onClick={() => setText((current) => current.trim() ? current.trimEnd() + "\n\n" + testNotice : testNotice)}>

                {m2t("enterTestNotification")}
              </Button>
            </div>
            <textarea id="push-message-text" rows={4} required value={text} readOnly={sending}
              onChange={(event) => setText(event.target.value)} />
            <div className="push-form-actions push-send-actions">
              <Checkbox label={m2t("appendSourcePrefix")} checked={includePrefix} disabled={sending} onCheckedChange={setIncludePrefix} />
              <Button type="submit" className="action-button" disabled={!canSend} aria-busy={sending}>
                <ActionIcon icon={Send} busy={sending} />{m2t("sendNow")}
              </Button>
            </div>
          </div>
        </div>
        {error && <Trouble>{error}</Trouble>}
      </form>
      {result && <DeliveryResults result={result} />}
    </section>
  );
}

export function PushPage({ api, notify, onUpdated }: { api: ConsoleApi; notify: Notify; onUpdated: () => void }) {
  const { data, loading, error, refresh, update } = useResource(api.getPushConfig);
  const [operation, setOperation] = useState<ConfigEdit["kind"] | "poll">();
  const busy = loading || !!operation;

  async function save(edit: ConfigEdit) {
    if (busy) return false;
    setOperation(edit.kind);
    const labels = changeLabels[edit.kind];
    try {
      let patch: Partial<ProactivePushConfig>;
      if (edit.kind === "policy") {
        patch = edit.patch;
      } else {
        // Read the current subscriptions before replacing the array: /push here can add routes outside the console.
        const latest = await api.getPushConfig();
        const routes = editRoutes(latest.config.routes, edit);
        if (typeof routes === "string") {
          update(() => latest);
          notify({ title: labels.failure, description: routes, status: "error" });
          return false;
        }
        patch = { routes };
      }
      const response = await api.updatePushConfig(patch);
      update(() => response);
      onUpdated();
      notify({ title: labels.success, status: "success" });
      return true;
    } catch (failure) {
      notify({ title: labels.failure, description: errorText(failure), status: "error" });
      return false;
    } finally {
      setOperation(undefined);
    }
  }

  async function poll() {
    if (busy) return;
    setOperation("poll");
    try {
      const result = await api.pollPushNow();
      notify({
        title: result.ok ? m2t("testComplete") : m2t("testFailed"),
        description: result.ok ? m2t("messagesForwardedThisRunMonitoringSessions", { 0: result.forwarded, 1: result.watched_sessions })
          : localizedBackendText(result.error) || m2t("pleaseTryAgainLater"),
        status: result.ok ? "success" : "error",
      });
      await refresh();
    } catch (failure) {
      notify({ title: m2t("testFailed"), description: errorText(failure), status: "error" });
    } finally {
      setOperation(undefined);
    }
  }

  return (
    <div className="page push-page">
      <PageHeading title={m2t("proactivePush")} accent={m2t("heroPushAccent")}
        lead={m2t("automaticallyForwardMuseProactiveMessagesScheduled")}>
        <Button variant="outline" size="sm" className="action-button" disabled={busy || !data}
          aria-busy={operation === "poll"} onClick={() => void poll()}>
          <ActionIcon icon={RadioTower} busy={operation === "poll"} />{m2t("takeATestRightNow")}
        </Button>
        <Button variant="outline" size="sm" className="action-button" disabled={busy} aria-busy={loading}
          onClick={() => void refresh()}>
          <RefreshCw size={15} className={loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" />{m2t("refresh")}
        </Button>
      </PageHeading>
      <div className="push-sections">
        {!!error && <Trouble retry={busy ? undefined : () => void refresh()}>{errorText(error, m2t("failedToReadThePushConfiguration"))}</Trouble>}
        {!data && loading && <Busy>{m2t("loadingPushConfiguration")}</Busy>}
        {data && <>
          <PushSnapshot data={data} />
          {data.watcher.last_error && <Trouble>{m2t("lastCheckFailed")} {localizedBackendText(data.watcher.last_error)}</Trouble>}
          <PolicyPanel data={data} busy={busy} saving={operation === "policy"} onSave={(patch) => save({ kind: "policy", patch })} />
          <RecipientPanel data={data} busy={busy} adding={operation === "add"} onEdit={save} />
          <SendPanel api={api} notify={notify} />
        </>}
      </div>
    </div>
  );
}
