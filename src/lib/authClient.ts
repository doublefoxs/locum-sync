import { createAuthClient } from "@neon/neon-js/auth";

export const authClient = createAuthClient(
  `${window.location.origin}/api/auth`,
);

export type AuthSessionUser = {
  id?: string;
  email?: string;
  name?: string;
};

type SessionData = {
  session?: { token?: string } | null;
  user?: AuthSessionUser | null;
};

const SESSION_CACHE_TTL_MS = 45_000;

type CachedSession = {
  data: SessionData | null;
  expiresAt: number;
};

let cachedSession: CachedSession | null = null;
let pendingSession: Promise<SessionData | null> | null = null;

async function fetchSession(): Promise<SessionData | null> {
  try {
    const result = await authClient.getSession({
      fetchOptions: { cache: "no-store" },
    });
    return (result.data ?? null) as SessionData | null;
  } catch {
    return null;
  }
}

/** Forget the cached session so the next call fetches a fresh one. */
export function invalidateSessionCache(): void {
  cachedSession = null;
  pendingSession = null;
}

/** Fetch a fresh session and replace the cached value. */
export async function refreshSession(): Promise<SessionData | null> {
  invalidateSessionCache();
  return getSessionData(true);
}

export async function getSessionData(
  force = false,
): Promise<SessionData | null> {
  if (!force && cachedSession && cachedSession.expiresAt > Date.now()) {
    return cachedSession.data;
  }
  if (!force && pendingSession) return pendingSession;

  const request = fetchSession()
    .then((data) => {
      cachedSession = {
        data,
        expiresAt: Date.now() + SESSION_CACHE_TTL_MS,
      };
      return data;
    })
    .finally(() => {
      if (pendingSession === request) pendingSession = null;
    });
  pendingSession = request;
  return request;
}

export async function getAuthToken(): Promise<string | null> {
  const data = await getSessionData();
  const token = data?.session?.token;
  return typeof token === "string" ? token : null;
}

export async function signInEmail(email: string, password: string) {
  const result = await authClient.signIn.email({ email, password });
  if (!result.error) invalidateSessionCache();
  return result;
}

export async function signUpEmail(
  name: string,
  email: string,
  password: string,
) {
  const result = await authClient.signUp.email({ name, email, password });
  if (!result.error) invalidateSessionCache();
  return result;
}

export async function signOut() {
  try {
    await authClient.signOut();
  } finally {
    invalidateSessionCache();
  }
}

export function authErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const candidate = error as { message?: string; error?: { message?: string } };
    return candidate.error?.message ?? candidate.message ?? "Could not sign in.";
  }
  return "Could not sign in.";
}
