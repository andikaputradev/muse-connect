import { createContext, useContext, type ReactNode } from "react";
import { Radio } from "lucide-react";
import { AnimatedBadge, type AnimatedBadgeStatus } from "@/components/motion/animated-badge";
import type { ToastInput } from "@/components/motion/animated-toast-stack";
import type { StreamState } from "@/hooks/use-live-activity";
import { m2t } from "@/lib/language";
export { Busy, GateCard, Mark, Trouble } from "./gate";

export type Notify = (toast: ToastInput) => void;

/** Which navigation group the open page belongs to; shown above its heading. */
export const PageMetaContext = createContext<{ group: string; icon: ReactNode } | null>(null);

/** Centered page hero: group label, two-tone heading, one sentence, actions. */
export function PageHeading({ title, accent, lead, children }: {
  title: string; accent?: string; lead?: ReactNode; children?: ReactNode;
}) {
  const meta = useContext(PageMetaContext);
  return <header className="page-heading">
    {meta && <p className="eyebrow">{meta.icon}<span>{meta.group}</span></p>}
    <h1>{title}{accent && <span className="heading-accent"> {accent}</span>}</h1>
    {lead && <p className="page-lead">{lead}</p>}
    {children && <div className="page-actions">{children}</div>}
  </header>;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: AnimatedBadgeStatus }) {
  return <AnimatedBadge size="sm" status={tone} data-status={tone} className="status-badge">{children}</AnimatedBadge>;
}

export function StreamIndicator({ state }: { state: StreamState }) {
  return (
    <span className="stream-indicator" data-live={state === "live"} aria-live="polite">
      <span className="stream-dot"><span /></span>
      {state === "live" ? m2t("realTimeConnection") : state === "connecting" ? m2t("connecting") : m2t("reconnecting")}
    </span>
  );
}

export function EmptyState({
  icon, title, children,
}: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">{icon ?? <Radio size={22} />}</span>
      <h2>{title}</h2>
      {children && <div className="empty-detail">{children}</div>}
    </div>
  );
}

