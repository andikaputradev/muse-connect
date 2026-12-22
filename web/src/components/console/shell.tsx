import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  Activity, ArrowUpCircle, BellRing, ChevronDown, Compass, Home, Info, Menu, MessageSquare,
  MessagesSquare, Network, Plug, Search, ShieldCheck, SlidersHorizontal, SquareTerminal, UsersRound, X,
} from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import type { StreamState } from "@/hooks/use-live-activity";
import type { useTheme } from "@/hooks/use-theme";
import { m2t } from "@/lib/language";
import { LanguageSwitcher } from "./language-switcher";
import { Mark, PageMetaContext, StreamIndicator } from "./primitives";
import { SiteFooter } from "./site-footer";
import { ThemeSwitcher } from "./theme-switcher";
const CommandPalette = lazy(() => import("./command-palette").then(({ CommandPalette }) => ({ default: CommandPalette })));

/** Workflow navigation: Operasi / Koneksi / Sistem. */
function navGroups() { return [
  { id: "operations", title: m2t("navOperations"), items: [
    { id: "overview", path: "/", title: m2t("home"), icon: Home },
    { id: "chat", path: "/chat", title: m2t("chat"), icon: MessageSquare },
    { id: "group-chat", path: "/groups", title: m2t("groupChat"), icon: MessagesSquare },
    { id: "approvals", path: "/approvals", title: m2t("approvals"), icon: ShieldCheck },
    { id: "activity", path: "/activity", title: m2t("activity"), icon: Activity },
  ] },
  { id: "connections", title: m2t("navConnections"), items: [
    { id: "cookie", path: "/cookie", title: m2t("accounts"), icon: UsersRound },
    { id: "push", path: "/push", title: m2t("proactivePush"), icon: BellRing },
    { id: "acp", path: "/acp", title: m2t("acpAccess"), icon: SquareTerminal },
    { id: "api-access", path: "/api-access", title: m2t("apiIntegration"), icon: Plug },
    { id: "proxy", path: "/proxy", title: m2t("networkProxy"), icon: Network },
  ] },
  { id: "system", title: m2t("navSystem"), items: [
    { id: "info", path: "/info", title: m2t("info"), icon: Compass },
    { id: "settings", path: "/settings", title: m2t("settings"), icon: SlidersHorizontal },
    { id: "about", path: "/about", title: m2t("aboutUpdates"), icon: Info },
  ] },
] as const; }
type NavGroup = ReturnType<typeof navGroups>[number];
type NavPage = NavGroup["items"][number];
type Page = NavPage["id"];
const pagePaths: Record<Page, string> = {
  overview: "/", chat: "/chat", "group-chat": "/groups", approvals: "/approvals",
  activity: "/activity", info: "/info", cookie: "/cookie", push: "/push", acp: "/acp",
  "api-access": "/api-access", proxy: "/proxy", settings: "/settings", about: "/about",
};
function pages() { return navGroups().flatMap<NavPage>(({ items }) => items); }
/** Views that own the full height: no page footer under them. */
const fullHeightPages = new Set<Page>(["chat", "group-chat"]);

/** Phone bottom navigation: Beranda / Chat / Akun / Aktivitas / Menu. */
const bottomNav: Array<{ id: Page; icon: typeof Home }> = [
  { id: "overview", icon: Home },
  { id: "chat", icon: MessageSquare },
  { id: "cookie", icon: UsersRound },
  { id: "activity", icon: Activity },
];

function readPage(): Page {
  const path = location.pathname.replace(/\/$/, "") || "/";
  return (Object.entries(pagePaths).find(([, p]) => p === path)?.[0] as Page | undefined) ?? "overview";
}

export function usePage(confirmLeave: () => boolean) {
  const [page, setPage] = useState(readPage);
  const position = useRef<number>(history.state?.consoleIndex ?? 0);
  useEffect(() => {
    history.replaceState({ ...history.state, consoleIndex: position.current }, "");
    function read(event: PopStateEvent) {
      const next = readPage();
      const index = event.state?.consoleIndex ?? 0;
      if (next !== page && !confirmLeave()) {
        // Return to the original history entry without dropping the forward stack.
        const delta = position.current - index;
        if (delta) history.go(delta);
        else history.replaceState({ consoleIndex: position.current }, "", pagePaths[page]);
        return;
      }
      position.current = index;
      setPage(next);
    }
    addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, [page, confirmLeave]);
  useEffect(() => {
    document.title = m2t("museConnectConsole2", { 0: pages().find(({ id }) => id === page)?.title });
  }, [page]);
  return {
    page,
    go: (next: Page) => {
      const target = pages().find(({ id }) => id === next);
      if (next === page) return true;
      if (!target || !confirmLeave()) return false;
      history.pushState({ consoleIndex: ++position.current }, "", target.path);
      setPage(next);
      return true;
    },
  };
}

interface ShellProps extends ReturnType<typeof useTheme> {
  children: ReactNode;
  accountMenu: ReactNode;
  page: Page;
  go: (next: Page) => void;
  stream: StreamState;
  pending?: number;
  connectedChannels?: number;
  version: string;
  hasUpdate: boolean;
  onLogout?: () => void;
}

type Navigate = (event: MouseEvent<HTMLAnchorElement>, id: Page) => void;

/** A dropdown of secondary destinations inside the header pill. */
function NavMenu({ group, page, navigate, connectedChannels }: {
  group: NavGroup; page: Page; navigate: Navigate; connectedChannels?: number;
}) {
  const [open, setOpen] = useState(false);
  const active = group.items.some((item) => item.id === page);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenu.Trigger className="site-nav-link" data-active={active || undefined}>
        {group.title}
        <ChevronDown size={13} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu-surface nav-menu" align="center" sideOffset={14} collisionPadding={12}>
          {group.id === "connections" && connectedChannels !== undefined && (
            <DropdownMenu.Label className="nav-menu-note" data-online={connectedChannels > 0}>
              {connectedChannels} {m2t("online")}
            </DropdownMenu.Label>
          )}
          {group.items.map(({ id, path, icon: Icon, title }) => (
            <DropdownMenu.Item key={id} asChild>
              <a href={path} aria-current={id === page ? "page" : undefined}
                onClick={(event) => { navigate(event, id); setOpen(false); }}>
                <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{title}</span>
              </a>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Shell({
  children, accountMenu, page, go, stream, pending, connectedChannels, version, hasUpdate, onLogout, ...appearance
}: ShellProps) {
  const [menu, setMenu] = useState(false);
  const [paletteRequested, setPaletteRequested] = useState(false);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (paletteRequested || event.defaultPrevented || event.repeat || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea"))) return;
      event.preventDefault();
      setPaletteRequested(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteRequested]);
  const workspace = useRef<HTMLElement>(null);
  useLayoutEffect(() => { workspace.current?.scrollTo(0, 0); }, [page]);
  // Release the mobile dialog and its focus trap when the header nav returns.
  useEffect(() => {
    const desktop = matchMedia("(min-width: 900px)");
    const closeOnDesktop = () => { if (desktop.matches) setMenu(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const navigate: Navigate = (event, id) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(id);
    setMenu(false);
  };

  const groups = navGroups();
  const [operations, ...menus] = groups;
  const currentGroup = groups.find((group) => group.items.some((item) => item.id === page)) ?? operations;
  const current = currentGroup.items.find((item) => item.id === page) ?? operations.items[0];
  const CurrentIcon = current.icon;
  const pendingCount = !!pending && <span className="nav-count" aria-label={m2t("itemsPendingApproval", { 0: pending })}>{pending}</span>;
  const logo = (
    <a href="/" className="site-logo" onClick={(event) => navigate(event, "overview")}>
      <Mark />
      <span className="site-logo-text">Muse <span>Connect</span></span>
    </a>
  );

  return (
    <div className="app-frame">
      <a className="skip-link" href="#workspace">{m2t("goToWorkspace")}</a>
      <div className="app-panel">
        <div className="frame-lines" aria-hidden="true"><span /><span /><span /><span /><span /></div>
        <header className="site-header">
          {logo}
          <nav className="site-nav" aria-label={m2t("consoleNavigation")}>
            {operations.items.map(({ id, path, title }) => (
              <a key={id} href={path} className="site-nav-link" aria-current={id === page ? "page" : undefined}
                onClick={(event) => navigate(event, id)}>
                {title}
                {id === "approvals" && pendingCount}
              </a>
            ))}
            {menus.map((group) => (
              <NavMenu key={group.id} group={group} page={page} navigate={navigate} connectedChannels={connectedChannels} />
            ))}
          </nav>
          <div className="site-actions">
            {stream !== "live" && <StreamIndicator state={stream} />}
            {hasUpdate && (
              <a href="/about" className="icon-button update-button" title={m2t("thereSANewVersion")}
                aria-label={m2t("thereSANewVersion")} onClick={(event) => navigate(event, "about")}>
                <ArrowUpCircle size={17} aria-hidden="true" />
              </a>
            )}
            {paletteRequested
              ? <Suspense fallback={<span className="icon-button" aria-hidden="true"><Search size={16} /></span>}><CommandPalette autoOpen go={(next) => go(next as Page)} onToggleTheme={appearance.toggleDarkMode} /></Suspense>
              : <button type="button" className="icon-button command-palette-trigger" aria-keyshortcuts="Meta+K Control+K"
                  title={`${m2t("commandPaletteOpen")} (Ctrl+K)`} aria-label={m2t("commandPaletteOpen")} onClick={() => setPaletteRequested(true)}>
                  <Search size={16} aria-hidden="true" />
                </button>}
            <ThemeSwitcher {...appearance} />
            {accountMenu}
            <button type="button" className="icon-button menu-button" aria-label={m2t("openNavigation")}
              aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}>
              <Menu size={18} aria-hidden="true" />
              {!!pending && <span className="menu-dot" aria-hidden="true" />}
            </button>
          </div>
        </header>
        <main ref={workspace} className="workspace-main" id="workspace" tabIndex={-1}>
          <PageMetaContext.Provider value={{ group: currentGroup.title, icon: <CurrentIcon size={13} aria-hidden="true" /> }}>
            {children}
          </PageMetaContext.Provider>
          {!fullHeightPages.has(page) && (
            <SiteFooter groups={groups} page={page} navigate={navigate} stream={stream} version={version}
              hasUpdate={hasUpdate} onLogout={onLogout} />
          )}
        </main>
        <nav className="bottom-nav" aria-label={m2t("consoleNavigation")}>
          {bottomNav.map(({ id, icon: Icon }) => {
            const target = pages().find((p) => p.id === id)!;
            return (
              <a key={id} href={target.path} onClick={(event) => navigate(event, id)}
                aria-current={id === page ? "page" : undefined}>
                <Icon size={20} aria-hidden="true" />
                <span>{target.title}</span>
              </a>
            );
          })}
          <button type="button" aria-label={m2t("openNavigation")} aria-haspopup="dialog" onClick={() => setMenu(true)}>
            <Menu size={20} aria-hidden="true" />
            <span>{m2t("navMenu")}</span>
            {!!pending && <span className="menu-dot" aria-hidden="true" />}
          </button>
        </nav>
      </div>

      <Dialog.Root open={menu} onOpenChange={setMenu}>
        <Dialog.Portal>
          <Dialog.Content className="mobile-menu" aria-describedby={undefined}>
            <Dialog.Title className="sr-only">{m2t("consoleNavigation")}</Dialog.Title>
            <div className="mobile-menu-top">
              {logo}
              <Dialog.Close className="icon-button" aria-label={m2t("closeLabel")}><X size={18} aria-hidden="true" /></Dialog.Close>
            </div>
            <nav className="mobile-menu-nav" aria-label={m2t("consoleNavigation")}>
              {groups.map((group) => (
                <section key={group.id} aria-labelledby={`menu-${group.id}`}>
                  <h2 id={`menu-${group.id}`}>
                    {group.title}
                    {group.id === "connections" && connectedChannels !== undefined && (
                      <span data-online={connectedChannels > 0}>{connectedChannels} {m2t("online")}</span>
                    )}
                  </h2>
                  <ul>
                    {group.items.map(({ id, path, title }) => (
                      <li key={id}>
                        <a href={path} aria-current={id === page ? "page" : undefined} onClick={(event) => navigate(event, id)}>
                          {title}
                          {id === "approvals" && pendingCount}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </nav>
            <div className="mobile-menu-foot">
              <div className="mobile-menu-controls">
                <LanguageSwitcher />
                <ThemeSwitcher {...appearance} language={false} />
              </div>
              {onLogout && <button type="button" className="cta-secondary" onClick={() => { setMenu(false); onLogout(); }}>{m2t("logOut")}</button>}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
