import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CircleCheck, LoaderCircle, LogIn, Monitor, RefreshCw, TriangleAlert } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/motion/button/base";
import { errorText, type AccountResponse, type ConsoleApi } from "@/lib/api";
import type { LoginOptions, LoginProgress } from "@/lib/contracts";
import { LoginScreen } from "./login-screen";
import { localizedBackendText, m2t } from "@/lib/language";


export function BrowserLogin({ api, target, options, label, saving, setSaving, onSaved, launch, renewing }: {
  api: ConsoleApi; target: string | null; options: LoginOptions; label: string;
  launch: boolean; renewing: boolean;
  saving: boolean; setSaving: (value: boolean) => void; onSaved: (result: AccountResponse) => void;
}) {
  const [state, setState] = useState<LoginProgress>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const ticket = useRef("");
  const live = useRef(false);
  const phase = state?.phase;
  const pending = phase === "opening" || phase === "waiting" || phase === "checking";
  const ready = state?.phase === "ready";
  const mock = options.mode === "mock";
  const embedded = options.mode === "embedded";
  const legacy = options.mode === "docker";
  const unavailable = options.mode === "off";
  const autoLaunch = useRef(launch && !mock && !unavailable);

  function release() {
    const id = ticket.current;
    ticket.current = "";
    if (id) void api.cancelBrowserLogin(id).catch(() => {});
  }

  useEffect(() => {
    live.current = true;
    // Only a direct login or renewal click opens a window. Adding an account
    // lets the user set a label and choose the sign-in method first.
    const timer = window.setTimeout(() => {
      if (autoLaunch.current) void proceed();
    }, 0);
    window.addEventListener("pagehide", release);
    return () => {
      window.clearTimeout(timer);
      live.current = false;
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [api]);

  useEffect(() => {
    if (!state || busy || saving || !pending) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.loginProgress(ticket.current);
        if (!cancelled) setState(next);
      } catch (failure) {
        if (!cancelled) fail(failure);
      }
    }, phase === "waiting" ? 950 : 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [api, state, busy, saving]);

  useEffect(() => {
    if (!state || saving || !(pending || ready)) return;
    const until = Date.now() + state.remaining * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(left);
      if (!left) {
        release();
        setState(undefined);
        setError(m2t("theSessionHasTimedOutPlease"));
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [state, saving]);

  function fail(failure: unknown) {
    release();
    setState(undefined);
    setError(errorText(failure, m2t("loginFailedPleaseTryAgain")));
  }

  async function proceed() {
    if (busy || saving) return;
    autoLaunch.current = false;
    setBusy(true);
    setError("");
    try {
      if (ready) {
        setSaving(true);
        const result = await api.confirmBrowserLogin(ticket.current, label.trim());
        ticket.current = "";
        if (live.current) onSaved(result);
      } else if (mock && phase === "waiting") {
        const result = await api.verifyBrowserLogin(ticket.current);
        if (live.current && ticket.current) setState(result);
      } else {
        const result = await api.startBrowserLogin(target);
        ticket.current = result.ticket;
        if (!live.current) { release(); return; }
        setState(result);
      }
    } catch (failure) {
      if (live.current) fail(failure);
    } finally {
      if (live.current) { setSaving(false); setBusy(false); }
    }
  }

  const failure = error || localizedBackendText(state?.error) || localizedBackendText(options.error);
  const title = ready ? state.identity || state.vm_id
    : phase === "opening" ? m2t("openingTheLoginWindow")
    : phase === "waiting" ? (mock ? m2t("waitingForSimulatedLogin") : embedded ? m2t("belowIsATemporaryBrowserOn") : m2t("waitingForMuseToLogIn"))
    : phase === "checking" ? m2t("verifyingLoginCredentials")
    : unavailable ? m2t("webLoginIsTemporarilyUnavailable")
    : failure ? m2t("loginNotComplete")
    : mock ? m2t("simulateABrowserLogin") : embedded ? m2t("openMuseAiOnThisPage") : legacy ? m2t("standaloneLoginDesktop") : m2t("openMuseAiInANew");
  const detail = failure || (ready ? (renewing ? m2t("afterConfirmationUpdateThisAccountS") : m2t("pleaseVerifyTheAccountYouWant"))
    : phase === "waiting" ? (mock || embedded ? "" : m2t("onceYouVeLoggedInIn"))
    : pending ? "" : mock ? m2t("useATestAccountToGo")
    : embedded ? m2t("logInOnTheScreenBelow")
    : legacy ? m2t("afterLoggingInToTheStandalone")
    : m2t("theSystemAutomaticallyRecognizesYourAccount"));
  const working = busy || phase === "checking" || phase === "opening";
  const Icon = working ? LoaderCircle : ready ? CircleCheck : failure ? TriangleAlert : Monitor;
  const action = saving ? m2t("saving") : ready ? renewing ? m2t("confirmUpdate") : m2t("confirmLinking")
    : phase === "waiting" ? m2t("simulatedLogin")
    : phase === "checking" ? m2t("verifying2") : phase === "opening" || busy ? m2t("startingUp")
    : failure ? m2t("logInAgain") : mock ? m2t("startSimulation") : m2t("logInToMuse");
  return <>
    <div className="browser-login" data-error={!!failure} role="status">
      <span className="icon-tile"><Icon size={20} className={working ? "motion-safe:animate-spin" : ""} /></span>
      <div>
        <strong>{title}</strong>
        {ready && state.identity && state.vm_id && <small title={state.vm_id}>ID: {state.vm_id.length > 16 ? "…" + state.vm_id.slice(-8) : state.vm_id}</small>}
        {detail && <p>{detail}</p>}
        {legacy && phase === "waiting" && <a href="http://127.0.0.1:7900/?autoconnect=1&resize=scale" target="_blank" rel="noreferrer">

          {m2t("openTheLoginScreen")} <ArrowUpRight size={15} />
        </a>}
      </div>
      {(pending || ready) && seconds > 0 && <time aria-label={m2t("timeRemaining")}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>}
    </div>
    {embedded && phase === "waiting" && <LoginScreen api={api} ticket={ticket.current} />}
    <div className="proxy-dialog-actions">
      <Dialog.Close asChild><Button variant="outline" disabled={saving}>{m2t("cancel")}</Button></Dialog.Close>
      {!unavailable && (phase !== "waiting" || mock) && <Button className="login-next" onClick={() => void proceed()} disabled={working || saving}>
        {working ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> :
          ready || pending ? <CircleCheck size={16} /> : failure ? <RefreshCw size={16} /> : <LogIn size={16} />}
        {action}
      </Button>}
    </div>
  </>;
}
