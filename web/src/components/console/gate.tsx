import type { ReactNode } from "react";
import { AlertCircle, LoaderCircle, RefreshCw } from "lucide-react";
import { m2t } from "@/lib/language";
import { cn } from "@/lib/utils";
import { LanguageSwitcher } from "./language-switcher";

export function Mark({ className }: { className?: string }) {
  return <img className={cn("brand-mark", className)} src="/muse-connect-logo.svg" width="36" height="36" alt={m2t("logoAlt")} />;
}

export function Trouble({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return (
    <div className="trouble" role="alert">
      <AlertCircle size={17} aria-hidden="true" />
      <span>{children}</span>
      {retry && <button type="button" className="trouble-retry" onClick={retry}><RefreshCw size={14} />{m2t("retry")}</button>}
    </div>
  );
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="busy-state" role="status">
      <LoaderCircle className="motion-safe:animate-spin" size={18} aria-hidden="true" />
      {children}
    </div>
  );
}

/** Split sign-in / gate screen: brand panel beside the form panel. */
export function GateCard({ children }: { children: ReactNode }) {
  return (
    <main className="gate-layout">
      <section className="gate-card" aria-labelledby="gate-title">
        <div className="gate-brand">
          <div className="gate-brand-top">
            <Mark className="gate-mark" />
            <LanguageSwitcher />
          </div>
          <p className="gate-eyebrow">{m2t("brandTagline")}</p>
          <h1 id="gate-title">Muse<span className="gate-title-accent"> Connect</span></h1>
          <ul className="gate-features">
            <li>{m2t("gateFeatureOps")}</li>
            <li>{m2t("gateFeatureConn")}</li>
            <li>{m2t("gateFeatureLang")}</li>
          </ul>
        </div>
        <div className="gate-panel">{children}</div>
      </section>
    </main>
  );
}
