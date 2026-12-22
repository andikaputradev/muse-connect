import { Languages } from "lucide-react";
import { getLanguage, m2t, setLanguage, type Language } from "@/lib/language";
import { cn } from "@/lib/utils";

const options: Array<{ id: Language; label: string }> = [
  { id: "id", label: "ID" },
  { id: "en", label: "EN" },
];

/** ID|EN segmented control with a Languages icon; persists and reloads. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const language = getLanguage();
  return (
    <div className={cn("language-switcher", className)} role="group" aria-label={m2t("languageLabel")}>
      <Languages size={16} aria-hidden="true" />
      {options.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={language === id}
          aria-label={`${m2t("languageLabel")}: ${label}`}
          data-active={language === id}
          onClick={() => setLanguage(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
