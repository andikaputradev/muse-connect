import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/console.css";
import "./styles/shell.css";
import "./styles/overview.css";
import { Console } from "@/components/console/console-app";
import { useTheme } from "@/hooks/use-theme";
import { ACCOUNT_KEY, PRIMARY_ACCOUNT } from "@/lib/gate-api";
import type { Health, MuseAccount, Status } from "@/lib/contracts";
import { LocaleProvider } from "@/lib/i18n";
import { languageNamespaces, localeTag } from "@/lib/language";
import type { AccountDrafts } from "@/pages/chat";

export interface ConsoleMountProps {
  initialStatus?: Status;
  initialAccounts?: MuseAccount[];
  healthInfo: Health;
  token: string;
  drafts: AccountDrafts;
  onLogout: () => void;
  onExpired: () => void;
}

function storageGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function ConsoleRoot({ healthInfo, token, drafts, onLogout, onExpired, initialStatus, initialAccounts }: ConsoleMountProps) {
  const appearance = useTheme();
  const [accountId, setAccountId] = useState(() => storageGet(ACCOUNT_KEY) || PRIMARY_ACCOUNT);
  const selectAccount = useCallback((id: string) => {
    try {
      window.sessionStorage.setItem(ACCOUNT_KEY, id);
    } catch {
      // Storage may be blocked; the in-memory selection still applies.
    }
    setAccountId(id);
  }, []);
  return (
    <LocaleProvider locale={localeTag()} messages={languageNamespaces()}>
      <Console key={accountId} accountId={accountId} selectAccount={selectAccount} drafts={drafts}
        healthInfo={healthInfo} token={token} onLogout={onLogout} onExpired={onExpired} appearance={appearance} initialStatus={initialStatus} initialAccounts={initialAccounts} />
    </LocaleProvider>
  );
}

export function mountConsole(element: HTMLElement, props: ConsoleMountProps): () => void {
  const root = createRoot(element);
  root.render(<ConsoleRoot {...props} />);
  return () => root.unmount();
}
