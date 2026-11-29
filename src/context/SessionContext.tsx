import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError } from "../lib/api";
import {
  getSessionData,
  signOut as authSignOut,
  type AuthSessionUser,
} from "../lib/authClient";
import type { Me } from "../types";

type SessionContextValue = {
  me: Me | null;
  sessionUser: AuthSessionUser | null;
  loading: boolean;
  selectedRosterId: string | null;
  selectRoster: (rosterId: string | null) => void;
  refresh: () => Promise<Me | null>;
  signOut: () => Promise<void>;
  setMe: (me: Me | null) => void;
};

const ROSTER_STORAGE_KEY = "locum-sync:selected-roster";

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedRosterId, setSelectedRosterId] = useState<string | null>(() =>
    localStorage.getItem(ROSTER_STORAGE_KEY),
  );

  const refresh = useCallback(async (): Promise<Me | null> => {
    const data = await getSessionData();
    if (!data?.session) {
      setSessionUser(null);
      setMe(null);
      setLoading(false);
      return null;
    }

    setSessionUser((data.user as AuthSessionUser | undefined) ?? null);
    try {
      const next = await api<Me>("/me");
      setMe(next);
      setSelectedRosterId((current) => {
        if (current) return current;
        const fallback =
          next.rosters.find((roster) => roster.status === "active") ??
          next.rosters[0] ??
          null;
        if (fallback) localStorage.setItem(ROSTER_STORAGE_KEY, fallback.id);
        return fallback?.id ?? null;
      });
      setLoading(false);
      return next;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMe(null);
      }
      setLoading(false);
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectRoster = useCallback((rosterId: string | null) => {
    if (rosterId) localStorage.setItem(ROSTER_STORAGE_KEY, rosterId);
    else localStorage.removeItem(ROSTER_STORAGE_KEY);
    setSelectedRosterId(rosterId);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authSignOut();
    } finally {
      setMe(null);
      setSessionUser(null);
      selectRoster(null);
    }
  }, [selectRoster]);

  const value = useMemo(
    () => ({
      me,
      sessionUser,
      loading,
      selectedRosterId,
      selectRoster,
      refresh,
      signOut,
      setMe,
    }),
    [me, sessionUser, loading, selectedRosterId, selectRoster, refresh, signOut],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
