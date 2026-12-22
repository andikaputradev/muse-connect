import { Check, Contrast, Monitor, Moon, Sun } from "lucide-react";
import { Popover, RadioGroup } from "radix-ui";
import { Button } from "@/components/motion/button/base";
import { ACCENT_THEMES, type AccentTheme, type useTheme } from "@/hooks/use-theme";
import { m2t } from "@/lib/language";
import { LanguageSwitcher } from "./language-switcher";

interface AccentThemePickerProps {
  accent: AccentTheme;
  setAccent: (next: AccentTheme) => void;
  resolvedTheme: "light" | "dark";
}

/** Grid of nine solid accent swatches, shared by the popover and settings. */
export function AccentThemePicker({ accent, setAccent, resolvedTheme }: AccentThemePickerProps) {
  const dark = resolvedTheme === "dark";
  return (
    <RadioGroup.Root
      className="theme-accents"
      aria-label={m2t("accentTheme")}
      value={accent}
      onValueChange={(value) => setAccent(value as AccentTheme)}
    >
      {ACCENT_THEMES.map((option) => {
        const label = m2t(option.labelKey);
        const selected = option.id === accent;
        return (
          <RadioGroup.Item
            key={option.id}
            value={option.id}
            className="theme-accent-option"
            aria-label={label}
            title={label}
          >
            <span
              className="theme-accent-swatch"
              aria-hidden="true"
              style={{
                backgroundColor: dark ? option.swatchDark : option.swatchLight,
                color: dark ? "#16181B" : "#FFFFFF",
              }}
            >
              {selected ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : null}
            </span>
            <span className="theme-accent-label">{label}</span>
          </RadioGroup.Item>
        );
      })}
    </RadioGroup.Root>
  );
}

export function ThemeSwitcher({
  theme, setTheme, resolvedTheme, toggleDarkMode, accent, setAccent, language = true,
}: ReturnType<typeof useTheme> & { language?: boolean }) {
  const dark = resolvedTheme === "dark";
  const toggleLabel = dark ? m2t("switchToLight") : m2t("switchToDark");
  const ToggleIcon = dark ? Sun : Moon;
  const modes = [
    { id: "light", label: m2t("themeLight"), icon: Sun },
    { id: "dark", label: m2t("themeDark"), icon: Moon },
    { id: "system", label: m2t("themeSystem"), icon: Monitor },
  ] as const;

  return (
    <div className="theme-switcher">
      <Button variant="ghost" size="icon" title={toggleLabel} aria-label={toggleLabel} onClick={toggleDarkMode}>
        <ToggleIcon size={17} aria-hidden="true" />
      </Button>
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button variant="ghost" size="icon" title={m2t("appearance")} aria-label={m2t("appearance")}>
            <Contrast size={17} aria-hidden="true" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="theme-popover menu-surface" aria-label={m2t("appearance")} align="end" sideOffset={8} collisionPadding={10}>
            <p className="theme-popover-heading">{m2t("displayMode")}</p>
            <RadioGroup.Root className="theme-modes" aria-label={m2t("displayMode")} value={theme} onValueChange={setTheme}>
              {modes.map(({ id, label, icon: Icon }) => (
                <RadioGroup.Item key={id} value={id}>
                  <Icon size={15} aria-hidden="true" />{label}
                </RadioGroup.Item>
              ))}
            </RadioGroup.Root>
            <p className="theme-popover-heading">{m2t("accentTheme")}</p>
            <AccentThemePicker accent={accent} setAccent={setAccent} resolvedTheme={resolvedTheme} />
            {language && <>
              <p className="theme-popover-heading">{m2t("languageLabel")}</p>
              <LanguageSwitcher />
            </>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
