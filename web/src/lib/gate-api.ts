import type { Health, MuseAccount, Status } from "./contracts";
import { genericErrorMessage, languageHeaders, m2t } from "./language";

export const TOKEN_KEY = "muse_connect_admin_token";
export const ACCOUNT_KEY = "muse_connect_profile";
export const PRIMARY_ACCOUNT = "default";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorText(error: unknown, fallback = m2t("theRequestFailedPleaseTryAgain")) {
  return error instanceof ApiError ? error.message : fallback;
}

export async function request<T>(url: string, token: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  for (const [name, value] of Object.entries(languageHeaders())) headers.set(name, value);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(url, { ...options, headers, cache: "no-store" });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, m2t("errorNetwork"));
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const detail = payload && typeof payload === "object" && "detail" in payload ? payload.detail : null;
    throw new ApiError(
      response.status,
      genericErrorMessage(response.status, typeof detail === "string" ? detail : null),
    );
  }
  if (payload === undefined) {
    if (response.status === 204) return undefined as T;
    throw new ApiError(response.status, m2t("errorInvalidResponse"));
  }
  return payload as T;
}

export function json(method: "POST" | "PUT" | "PATCH", body: object, signal?: AbortSignal): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal };
}

export const health = (signal?: AbortSignal) => request<Health>("/healthz", "", { signal });
export const verify = (token: string, signal?: AbortSignal) =>
  request<{ ok: boolean; auth_required: boolean }>("/api/auth/verify", "", json("POST", { token }, signal));

export interface InitialConsoleData { status?: Status; accounts?: MuseAccount[] }

/** Muat data awal sejajar verifikasi token. Server tetap menolak token salah,
 * jadi tidak ada data yang bocor sebelum autentikasi berhasil. */
export async function initialConsoleData(token: string): Promise<InitialConsoleData> {
  let accountId = PRIMARY_ACCOUNT;
  try { accountId = sessionStorage.getItem(ACCOUNT_KEY) || PRIMARY_ACCOUNT; } catch { /* abaikan */ }
  const headers = accountId !== PRIMARY_ACCOUNT ? { "X-Muse-Account": accountId } : undefined;
  const [status, accounts] = await Promise.allSettled([
    request<Status>("/api/status", token, { headers }),
    request<{ accounts: MuseAccount[] }>("/api/accounts", token, { headers }),
  ]);
  return {
    status: status.status === "fulfilled" ? status.value : undefined,
    accounts: accounts.status === "fulfilled" ? accounts.value.accounts : undefined,
  };
}
