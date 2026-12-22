import { useEffect, useState } from "react";
import { LoaderCircle, Route, SlidersHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/motion/button/base";
import { ApiError, errorText, type ConsoleApi } from "@/lib/api";
import { imChannels, imPlatforms } from "@/lib/channels";
import type { AccountRouting, MuseAccount } from "@/lib/contracts";
import {
  FAILOVER_STRATEGIES, failoverChanged, normalizeFailover, parseQuotaThreshold, togglePoolMember,
} from "@/lib/failover";
import type { Resource } from "@/hooks/use-resource";
import { accountName, type Accounts } from "./accounts";
import { Trouble, type Notify } from "./primitives";
import { ConsoleSelect } from "./select";
import { m2t } from "@/lib/language";


const follow = "follow";

function choices(rows: MuseAccount[]) {
  const names = rows.map(accountName);
  return rows.map((row, i) => {
    const name = names[i];
    const unique = names.indexOf(name) === names.lastIndexOf(name);
    return [row.id, unique ? name : `${name} (${row.vm_id || row.id})`] as const;
  });
}

function RoutingDialog({ initial, api, rows, close, saved, reload }: {
  initial: AccountRouting; api: ConsoleApi; rows: MuseAccount[];
  close: () => void; saved: (value: AccountRouting) => void; reload: () => void;
}) {
  const [service, setService] = useState(initial.service);
  const [channels, setChannels] = useState(initial.channels);
  const [keys, setKeys] = useState(initial.keys);
  const savedFailover = normalizeFailover(initial.failover);
  const [failover, setFailover] = useState(savedFailover);
  const [thresholdInput, setThresholdInput] = useState(String(savedFailover.quota_threshold_percent));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const names = choices(rows);
  const knownAccounts = new Set(rows.map((row) => row.id));
  const threshold = parseQuotaThreshold(thresholdInput);
  const thresholdValid = !failover.enabled || threshold !== null;
  const pool = failover.pool.filter((id) => knownAccounts.has(id));
  const currentFailover = {
    ...failover,
    pool,
    quota_threshold_percent: threshold ?? savedFailover.quota_threshold_percent,
  };
  function options(selected: string | null | undefined, canFollow = true) {
    const available = names.filter(([id], i) => id === selected || (rows[i].cookie_present && !rows[i].expired));
    return canFollow ? [[follow, m2t("followTheServiceAccount")] as const, ...available] : available;
  }
  const changed = service !== initial.service
    || imChannels.some((ch) => channels[ch] !== initial.channels[ch])
    || keys.some((key, i) => key.account !== initial.keys[i].account)
    || failoverChanged(savedFailover, currentFailover);

  async function save() {
    if (!changed || !thresholdValid || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await api.updateRouting({
        revision: initial.revision, service,
        channels: Object.fromEntries(imChannels.map((ch) => [ch, channels[ch] ?? null])),
        keys: Object.fromEntries(keys.map((key) => [key.id, key.account])),
        failover: currentFailover,
      });
      saved(result);
    } catch (failure) {
      setError(errorText(failure, m2t("accountAssignmentFailedPleaseTryAgain")));
      setConflict(failure instanceof ApiError && failure.status === 409);
      setSaving(false);
    }
  }

  return <Dialog.Root open onOpenChange={(open) => { if (!open && !saving) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="proxy-dialog-overlay" />
      <Dialog.Content className="panel proxy-dialog routing-dialog" aria-describedby={undefined}>
        <header>
          <Dialog.Title>{m2t("accountAllocation")}</Dialog.Title>
          <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label={m2t("close")} disabled={saving}><X size={17} /></Button></Dialog.Close>
        </header>
        <div className="routing-fields">
          <ConsoleSelect label={m2t("serviceAccount")} value={service} options={options(service, false)} onChange={setService} disabled={saving} />
          <section>
            <h3>{m2t("imChannels")}</h3>
            <div className="routing-grid">
              {imChannels.map((ch) => <ConsoleSelect key={ch} label={imPlatforms[ch].label}
                options={options(channels[ch])} value={channels[ch] ?? follow} disabled={saving}
                onChange={(value) => setChannels({ ...channels, [ch]: value === follow ? undefined : value })} />)}
            </div>
          </section>
          {!!keys.length && <section>
            <h3>{m2t("apiKey")}</h3>
            <div className="routing-grid">
              {keys.map((key) => <ConsoleSelect key={key.id} label={`API Key ${key.position}`}
                options={options(key.account)} value={key.account ?? follow} disabled={saving}
                onChange={(value) => setKeys(keys.map((k) => k.id === key.id
                  ? { ...k, account: value === follow ? null : value } : k))} />)}
            </div>
          </section>}
          <section className="routing-failover">
            <h3>{m2t("failoverAndQuotaScheduling")}</h3>
            <label className="routing-toggle">
              <input type="checkbox" checked={failover.enabled} disabled={saving}
                onChange={(event) => setFailover({ ...failover, enabled: event.target.checked })} />

              {m2t("enableFailover")}
            </label>
            <div className="routing-grid routing-failover-fields" data-disabled={!failover.enabled}>
              <ConsoleSelect label={m2t("schedulingStrategies")} value={failover.strategy}
                options={FAILOVER_STRATEGIES.map((item) => [item.value, item.label] as const)}
                onChange={(value) => setFailover({ ...failover, strategy: value as typeof failover.strategy })}
                disabled={saving || !failover.enabled} />
              <label className="routing-threshold">
                <span>{m2t("allocationSwitchingThreshold")}</span>
                <input type="number" min={1} max={100} step="any" value={thresholdInput}
                  disabled={saving || !failover.enabled} aria-invalid={!thresholdValid}
                  onChange={(event) => setThresholdInput(event.target.value)} />
              </label>
            </div>
            {!thresholdValid && <div className="field-error" role="alert">

              {m2t("theQuotaSwitchingThresholdMustBe")}
            </div>}
            <fieldset className="routing-pool" disabled={saving || !failover.enabled}>
              <legend>{m2t("participateInTheAccountPool")}</legend>
              {names.map(([id, label]) => <label key={id}>
                <input type="checkbox" checked={pool.includes(id)}
                  onChange={(event) => setFailover({
                    ...failover,
                    pool: togglePoolMember(pool, id, event.target.checked),
                  })} />
                {label}
              </label>)}
            </fieldset>
          </section>
        </div>
        {error && <div className="field-error" role="alert">{error}</div>}
        <div className="proxy-dialog-actions">
          <Dialog.Close asChild><Button variant="outline" disabled={saving}>{m2t("cancel")}</Button></Dialog.Close>
          {conflict ? <Button onClick={reload}>{m2t("reload")}</Button> :
            <Button onClick={() => void save()} disabled={!changed || !thresholdValid || saving}>
              {saving && <LoaderCircle size={15} className="motion-safe:animate-spin" />}{saving ? m2t("verifyingAccount") : m2t("saveAllocation")}
            </Button>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function RoutingPanel({ api, accounts, routes, notify }: {
  api: ConsoleApi; accounts: Accounts; routes: Resource<AccountRouting>; notify: Notify;
}) {
  const [editing, setEditing] = useState(false);
  const current = routes.data;
  const refresh = routes.refresh;
  const service = accounts.data?.find((row) => row.is_service)?.id;
  useEffect(() => {
    // Keep an open draft on its original revision; stale saves offer a reload.
    if (!editing && service && current && current.service !== service) void refresh();
  }, [editing, service, current?.service, refresh]);
  if (routes.error) return <Trouble retry={() => void routes.refresh()}>{m2t("failedToRetrieveAccountAssignment")}</Trouble>;
  if (!current || !accounts.data) return null;
  const names = new Map(choices(accounts.data));
  const overrides = [
    ...imChannels.filter((ch) => current.channels[ch]).map((ch) =>
      `${imPlatforms[ch].tag} → ${names.get(current.channels[ch]!) ?? m2t("removed")}`),
    ...current.keys.filter((k) => k.account).map((k) =>
      `API Key ${k.position} → ${names.get(k.account!) ?? m2t("removed")}`),
  ];
  return <section className="panel routing-summary">
    <Route size={19} aria-hidden="true" />
    <div>
      <h2>{m2t("serviceAccount")} <strong>{names.get(current.service) ?? m2t("removed")}</strong></h2>
      {!!overrides.length && <div>{overrides.map((text) => <span key={text}>{text}</span>)}</div>}
    </div>
    <Button variant="outline" size="sm" onClick={() => { setEditing(true); void routes.refresh(); }} disabled={routes.loading}>
      <SlidersHorizontal size={15} />{m2t("accountAllocation")}
    </Button>
    {editing && !routes.loading && <RoutingDialog key={current.revision} initial={current}
      api={api} rows={accounts.data} close={() => setEditing(false)}
      reload={() => { void routes.refresh(); void accounts.refresh(); }}
      saved={(result) => {
        routes.update(() => result);
        accounts.update((old) => old?.map((row) => ({ ...row, is_service: row.id === result.service })));
        setEditing(false);
        notify({ title: m2t("accountAssignmentsAreNowInEffect"), status: "success" });
      }} />}
  </section>;
}
