import { useEffect, useState, type MouseEvent } from "react";
import { LogOut } from "lucide-react";
import type { StreamState } from "@/hooks/use-live-activity";
import { dateTimeFormat, m2t } from "@/lib/language";
import { versionLabel } from "@/lib/presentation";
import { StreamIndicator } from "./primitives";

const external = [
  { label: "GitHub", href: "https://github.com/andikaputradev" },
  { label: "andikadev.com", href: "https://andikadev.com" },
  { label: "WhatsApp", href: "https://wa.me/6287730139582" },
];

/** Western Indonesia time, refreshed often enough that the minute stays right. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const time = dateTimeFormat({ timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).format(now);
  return <p className="footer-clock"><time dateTime={now.toISOString()}>{time}</time> {m2t("footerTimezone")}</p>;
}

interface FooterGroup<Id extends string> {
  id: string;
  title: string;
  items: ReadonlyArray<{ id: Id; path: string; title: string }>;
}

export function SiteFooter<Id extends string>({ groups, page, navigate, stream, version, hasUpdate, onLogout }: {
  groups: ReadonlyArray<FooterGroup<Id>>;
  page: Id;
  navigate: (event: MouseEvent<HTMLAnchorElement>, id: Id) => void;
  stream: StreamState;
  version: string;
  hasUpdate: boolean;
  onLogout?: () => void;
}) {
  return (
    <footer className="site-footer">
      <hr className="site-rule" />
      <div className="footer-head">
        <div>
          <p className="footer-brand">Muse <span>Connect</span></p>
          <p className="footer-tagline">{m2t("brandTagline")}</p>
        </div>
        <div className="footer-status">
          <StreamIndicator state={stream} />
          <Clock />
        </div>
      </div>
      <div className="footer-columns">
        {groups.map((group) => (
          <nav key={group.id} aria-label={group.title}>
            <h2>{group.title}</h2>
            <ul>
              {group.items.map(({ id, path, title }) => (
                <li key={id}>
                  <a href={path} aria-current={id === page ? "page" : undefined} onClick={(event) => navigate(event, id)}>{title}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <nav aria-label={m2t("footerMore")}>
          <h2>{m2t("footerMore")}</h2>
          <ul>
            {external.map(({ label, href }) => (
              <li key={href}><a href={href} target="_blank" rel="noopener noreferrer">{label}</a></li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="footer-bottom">
        <p>© {new Date().getFullYear()} Andika Putra Dev</p>
        <div className="footer-meta">
          <span className="footer-version" aria-label={m2t("version", { 0: version })}>{versionLabel(version)}</span>
          {hasUpdate && <a className="footer-update" href="/about" onClick={(event) => navigate(event, "about" as Id)}>{m2t("thereSANewVersion")}</a>}
          {onLogout && <button type="button" className="footer-logout" onClick={onLogout}><LogOut size={14} aria-hidden="true" />{m2t("logOut")}</button>}
        </div>
      </div>
    </footer>
  );
}
