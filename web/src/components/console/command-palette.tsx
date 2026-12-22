import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  Activity,
  BellRing,
  Compass,
  Home,
  Info,
  MessageSquare,
  MessagesSquare,
  Network,
  Palette,
  Plug,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  SquareTerminal,
  SunMoon,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Dialog } from "radix-ui";
import { m2t } from "@/lib/language";
import { cn } from "@/lib/utils";

export interface CommandPaletteProps {
  go: (page: string) => void;
  onToggleTheme: () => void;
}

type CommandGroup = "pages" | "actions";

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  group: CommandGroup;
  keywords: string;
  run: () => void;
}

interface PageCommand {
  id: string;
  path: string;
  labelKey: string;
  icon: LucideIcon;
  keywords: string;
}

/** Console pages in navigation order, mirroring the shell destinations. */
const PAGE_COMMANDS: PageCommand[] = [
  { id: "overview", path: "/", labelKey: "home", icon: Home, keywords: "beranda home overview ringkasan dashboard" },
  { id: "chat", path: "/chat", labelKey: "chat", icon: MessageSquare, keywords: "chat pesan percakapan message" },
  { id: "group-chat", path: "/groups", labelKey: "groupChat", icon: MessagesSquare, keywords: "grup group chat kelompok groups" },
  { id: "approvals", path: "/approvals", labelKey: "approvals", icon: ShieldCheck, keywords: "persetujuan approval approve izin" },
  { id: "activity", path: "/activity", labelKey: "activity", icon: Activity, keywords: "aktivitas activity log riwayat" },
  { id: "info", path: "/info", labelKey: "info", icon: Compass, keywords: "info informasi information" },
  { id: "cookie", path: "/cookie", labelKey: "accounts", icon: UsersRound, keywords: "akun account accounts cookie login" },
  { id: "push", path: "/push", labelKey: "proactivePush", icon: BellRing, keywords: "push proaktif proactive notifikasi notification" },
  { id: "acp", path: "/acp", labelKey: "acpAccess", icon: SquareTerminal, keywords: "acp agent client protocol terminal" },
  { id: "api-access", path: "/api-access", labelKey: "apiIntegration", icon: Plug, keywords: "api akses access integrasi integration token" },
  { id: "proxy", path: "/proxy", labelKey: "networkProxy", icon: Network, keywords: "proksi proxy jaringan network" },
  { id: "settings", path: "/settings", labelKey: "settings", icon: SlidersHorizontal, keywords: "pengaturan settings konfigurasi config" },
  { id: "about", path: "/about", labelKey: "aboutUpdates", icon: Info, keywords: "tentang about pembaruan update versi version" },
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function matches(item: CommandItem, query: string): boolean {
  const haystack = normalize(`${item.label} ${item.id} ${item.hint} ${item.keywords}`);
  return normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

const KBD_CLASS =
  "command-palette-kbd inline-flex items-center rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground";

/**
 * Command palette for the console: jump to any page or run a display action.
 * Opens from its trigger button or with Cmd+K / Ctrl+K from anywhere except
 * while typing in another field. Selection follows the combobox pattern:
 * focus stays in the search input and aria-activedescendant tracks the
 * highlighted option in the listbox.
 */
export function CommandPalette({ go, onToggleTheme, autoOpen = false }: CommandPaletteProps & { autoOpen?: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const baseId = useId().replace(/:/g, "");
  const inputId = `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const optionId = (item: CommandItem) => `${baseId}-option-${item.id}`;

  const shortcutLabel =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
      ? "⌘K"
      : "Ctrl+K";

  const items = useMemo<CommandItem[]>(() => {
    const pages = PAGE_COMMANDS.map<CommandItem>((page) => ({
      id: page.id,
      label: m2t(page.labelKey),
      hint: page.path,
      icon: page.icon,
      group: "pages",
      keywords: page.keywords,
      run: () => go(page.id),
    }));
    const actions: CommandItem[] = [
      {
        id: "action-toggle-theme",
        label: m2t("commandPaletteToggleTheme"),
        hint: m2t("displayMode"),
        icon: SunMoon,
        group: "actions",
        keywords: "tema theme terang gelap light dark mode tampilan appearance",
        run: onToggleTheme,
      },
      {
        id: "action-appearance-settings",
        label: m2t("commandPaletteAppearanceSettings"),
        hint: "/settings",
        icon: Palette,
        group: "actions",
        keywords: "tampilan appearance tema theme aksen accent warna color pengaturan settings",
        run: () => go("settings"),
      },
    ];
    return [...pages, ...actions];
  }, [go, onToggleTheme]);

  const results = useMemo(() => items.filter((item) => matches(item, query)), [items, query]);
  const activeItem = results[activeIndex];

  const groups = useMemo(
    () =>
      ([
        { id: "pages" as const, label: m2t("commandPalettePages") },
        { id: "actions" as const, label: m2t("commandPaletteActions") },
      ])
        .map((group) => ({ ...group, items: results.filter((item) => item.group === group.id) }))
        .filter((group) => group.items.length > 0),
    [results],
  );

  const handleOpenChange = useCallback((next: boolean) => {
    if (next) {
      const active = document.activeElement;
      restoreFocusRef.current =
        active instanceof HTMLElement && active !== document.body ? active : triggerRef.current;
      setQuery("");
      setActiveIndex(0);
    }
    setOpen(next);
  }, []);

  // Cmd+K / Ctrl+K toggles the palette, except while typing in a field
  // other than the palette search input itself.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      const target = event.target;
      if (target instanceof HTMLElement && target !== inputRef.current) {
        if (target.isContentEditable || target.closest("input, textarea")) return;
      }
      event.preventDefault();
      handleOpenChange(!open);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleOpenChange]);

  // Keep the highlighted option visible while navigating by keyboard.
  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, results.length]);

  function runItem(item: CommandItem) {
    handleOpenChange(false);
    item.run();
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((current) => (current + delta + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem) runItem(activeItem);
    }
    // Escape is handled by the Radix dialog, which also traps focus.
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          className="icon-button command-palette-trigger"
          aria-keyshortcuts="Meta+K Control+K"
          aria-label={m2t("commandPaletteOpen")}
          title={`${m2t("commandPaletteOpen")} (${shortcutLabel})`}
        >
          <Search size={16} aria-hidden="true" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="command-palette-overlay fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className="command-palette-content fixed left-1/2 top-[max(1rem,10vh)] z-50 flex max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-lg data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = restoreFocusRef.current;
            if (target?.isConnected) target.focus({ preventScroll: true });
            else triggerRef.current?.focus({ preventScroll: true });
          }}
        >
          <Dialog.Title className="sr-only">{m2t("commandPaletteTitle")}</Dialog.Title>
          <Dialog.Description className="sr-only">{m2t("commandPaletteSearchLabel")}</Dialog.Description>

          <div className="command-palette-search flex items-center gap-2 border-b border-border px-4">
            <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            <label htmlFor={inputId} className="sr-only">
              {m2t("commandPaletteSearchLabel")}
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={results.length > 0 ? listboxId : undefined}
              aria-activedescendant={activeItem ? optionId(activeItem) : undefined}
              aria-autocomplete="list"
              className="command-palette-input h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
              placeholder={m2t("commandPalettePlaceholder")}
              value={query}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onInputKeyDown}
            />
            <Dialog.Close asChild>
              <button
                type="button"
                className="command-palette-close inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                aria-label={m2t("close")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <p className="sr-only" role="status">
            {m2t("commandPaletteResults", { 0: results.length })}
          </p>

          {results.length > 0 ? (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={m2t("commandPaletteTitle")}
              className="command-palette-list max-h-[min(24rem,55dvh)] overflow-y-auto p-2"
            >
              {groups.map((group) => (
                <li key={group.id} role="presentation" className="command-palette-group">
                  <div role="group" aria-labelledby={`${baseId}-group-${group.id}`}>
                    <div
                      id={`${baseId}-group-${group.id}`}
                      className="command-palette-group-heading px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground"
                    >
                      {group.label}
                    </div>
                    <ul role="presentation" className="command-palette-group-list">
                      {group.items.map((item) => {
                        const index = results.indexOf(item);
                        const active = index === activeIndex;
                        const Icon = item.icon;
                        return (
                          <li
                            key={item.id}
                            ref={(node) => {
                              optionRefs.current[index] = node;
                            }}
                            id={optionId(item)}
                            role="option"
                            aria-selected={active}
                            data-active={active}
                            className={cn(
                              "command-palette-option flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-foreground",
                              active && "command-palette-option-active bg-accent text-accent-foreground",
                            )}
                            onMouseEnter={() => setActiveIndex(index)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => runItem(item)}
                          >
                            <Icon size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="command-palette-option-label min-w-0 flex-1 truncate">{item.label}</span>
                            <span className="command-palette-option-hint shrink-0 font-mono text-xs text-muted-foreground">
                              {item.hint}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="command-palette-empty px-4 py-10 text-center text-sm text-muted-foreground" role="status">
              {m2t("commandPaletteEmpty")}
            </p>
          )}

          <footer className="command-palette-footer flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            <span className="command-palette-hint inline-flex items-center gap-1.5">
              <kbd className={KBD_CLASS} aria-hidden="true">↑</kbd>
              <kbd className={KBD_CLASS} aria-hidden="true">↓</kbd>
              {m2t("commandPaletteHintSelect")}
            </span>
            <span className="command-palette-hint inline-flex items-center gap-1.5">
              <kbd className={KBD_CLASS} aria-hidden="true">Enter</kbd>
              {m2t("commandPaletteHintOpen")}
            </span>
            <span className="command-palette-hint inline-flex items-center gap-1.5">
              <kbd className={KBD_CLASS} aria-hidden="true">Esc</kbd>
              {m2t("commandPaletteHintClose")}
            </span>
            <span className="command-palette-hint ml-auto hidden items-center gap-1.5 sm:inline-flex">
              <kbd className={KBD_CLASS} aria-hidden="true">{shortcutLabel}</kbd>
              {m2t("commandPaletteTitle")}
            </span>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
