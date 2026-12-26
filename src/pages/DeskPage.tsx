import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  ScanLine,
  WifiOff,
} from "lucide-react";
import {
  Banner,
  Button,
  EmptyState,
  Field,
  Modal,
  Pill,
  Select,
  Spinner,
  TextInput,
  Textarea,
} from "../components/ui";
import { LogoMark } from "../components/ui";
import { api, ApiError, NETWORK_ERROR_MESSAGE } from "../lib/api";
import {
  attendanceTone,
  clockTime,
  dateTimeToIso,
  isFutureDateTime,
  localDateTimeInput,
} from "../lib/attendance";
import { clearDeskSession, getDeskSession, setDeskSession } from "../lib/deskSession";
import { format, addMonths } from "date-fns";
import { tokens } from "../lib/tokens";
import { RosterGrid } from "../components/RosterGrid";
import type {
  BoardResponse,
  DeskFeedResponse,
  DeskLoginResponse,
  DeskSession,
  DeskShift,
  DeskTokenResponse,
} from "../types";

/**
 * Admin can hand the tablet a one-click sign-in link. Credentials live in the
 * URL fragment (never sent to the server) and are removed from the address bar
 * as soon as the page reads them.
 */
function readDeskLink(): { deviceId: string; secret: string } | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.replace(/^#/, "");
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const deviceId = (params.get("device") ?? "").trim();
  const secret = (params.get("secret") ?? "").trim();
  if (!deviceId || !secret) return null;
  return { deviceId, secret };
}

export function DeskPage() {
  const [link] = useState(readDeskLink);
  const autoLogin = useRef(Boolean(link));
  const [session, setSession] = useState<DeskSession | null>(() =>
    link ? null : getDeskSession(),
  );
  const [deviceId, setDeviceId] = useState(link?.deviceId ?? "");
  const [secret, setSecret] = useState(link?.secret ?? "");
  const [loginBusy, setLoginBusy] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginErrorCode, setLoginErrorCode] = useState("");
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [checking, setChecking] = useState(false);
  const [feed, setFeed] = useState<DeskFeedResponse | null>(null);
  const [qr, setQr] = useState<DeskTokenResponse | null>(null);
  const [qrLoadedAt, setQrLoadedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [manualShift, setManualShift] = useState<DeskShift | null>(null);
  const [manualSignIn, setManualSignIn] = useState("");
  const [manualSignOut, setManualSignOut] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [manualBusy, setManualBusy] = useState(false);

  const [tab, setTab] = useState<"today" | "board">("today");
  const [boardRosterId, setBoardRosterId] = useState<string>("");
  const [boardMonth, setBoardMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const [boardDay, setBoardDay] = useState<string>(() => format(new Date(), "yyyy-MM-dd"));
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState("");

  const load = useCallback(async (active: DeskSession) => {
    try {
      const [nextFeed, nextQr] = await Promise.all([
        api<DeskFeedResponse>("/desk/feed", {
          token: active.token,
          auth: false,
        }),
        api<DeskTokenResponse>("/desk/token", {
          method: "POST",
          token: active.token,
          auth: false,
        }),
      ]);
      setFeed(nextFeed);
      setQr(nextQr);
      setQrLoadedAt(Date.now());
      setError("");
      setErrorCode("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearDeskSession();
        setSession(null);
        setLoginError(err.message || "This desk session ended. Sign in again.");
        setLoginErrorCode(err.code ?? "");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Could not load the desk screen.");
      setErrorCode(err instanceof ApiError ? err.code ?? "" : "");
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    void load(session);
    const feedTimer = window.setInterval(() => void load(session), 15_000);
    const qrTimer = window.setInterval(() => void load(session), 20_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(feedTimer);
      window.clearInterval(qrTimer);
      window.clearInterval(clockTimer);
    };
  }, [session, load]);

  useEffect(() => {
    if (!feed?.rosters?.length) return;
    if (!boardRosterId || !feed.rosters.some((r) => r.id === boardRosterId)) {
      setBoardRosterId(feed.rosters[0].id);
    }
  }, [feed, boardRosterId]);

  const loadBoard = useCallback(async () => {
    if (!session || !boardRosterId) return;
    setBoardLoading(true);
    setBoardError("");
    try {
      const next = await api<BoardResponse>(
        `/desk/board?rosterId=${encodeURIComponent(boardRosterId)}&month=${encodeURIComponent(boardMonth)}`,
        { token: session.token, auth: false },
      );
      setBoard(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearDeskSession();
        setSession(null);
        setLoginError(err.message || "This desk session ended. Sign in again.");
        setLoginErrorCode(err.code ?? "");
        return;
      }
      setBoardError(err instanceof ApiError ? err.message : "Could not load the board.");
    } finally {
      setBoardLoading(false);
    }
  }, [session, boardRosterId, boardMonth]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    if (tab === "board") void loadBoard();
  }, [tab, loadBoard]);

  const login = useCallback(async () => {
    setLoginBusy(true);
    setLoginError("");
    setLoginErrorCode("");
    try {
      const response = await api<DeskLoginResponse>("/desk/login", {
        method: "POST",
        auth: false,
        // Signing in is safe to retry, so ride out a brief network blip.
        retries: 1,
        body: {
          // Secrets are base64url. Strip stray spaces/newlines from pasted text.
          deviceId: deviceId.replace(/\s+/g, ""),
          secret: secret.replace(/\s+/g, ""),
        },
      });
      setDeskSession(response);
      setSession(response);
      setSecret("");
    } catch (err) {
      if (err instanceof ApiError) {
        setLoginError(err.message);
        setLoginErrorCode(err.code ?? "");
      } else {
        setLoginError("Could not sign in this desk device.");
        setLoginErrorCode("");
      }
    } finally {
      setLoginBusy(false);
    }
  }, [deviceId, secret]);

  const checkConnection = async () => {
    setChecking(true);
    try {
      await api("/health", { auth: false, retries: 0, timeoutMs: 10_000 });
      setOnline(true);
      setLoginError("The Locum Sync server is reachable. Try signing in again.");
      setLoginErrorCode("CONNECTION_OK");
    } catch (err) {
      setOnline(navigator.onLine);
      setLoginError(
        err instanceof ApiError ? err.message : NETWORK_ERROR_MESSAGE,
      );
      setLoginErrorCode(
        err instanceof ApiError ? err.code ?? "NETWORK_ERROR" : "NETWORK_ERROR",
      );
    } finally {
      setChecking(false);
    }
  };

  /**
   * Last-resort recovery for a device that still runs an old cached app after
   * an update. Sessions live in localStorage, so this only clears the PWA
   * cache, not the desk login.
   */
  const resetCachedApp = async () => {
    try {
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } finally {
      window.location.reload();
    }
  };

  // A provisioning link signs this tablet in automatically, then the
  // one-time secret is dropped from the address bar.
  useEffect(() => {
    if (!autoLogin.current) return;
    autoLogin.current = false;
    if (window.location.hash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
    // A provisioning link replaces whatever device this browser used before.
    clearDeskSession();
    void login();
  }, [login]);

  const signOut = () => {
    clearDeskSession();
    setSession(null);
    setFeed(null);
    setQr(null);
    setError("");
    setErrorCode("");
    setLoginError("");
    setLoginErrorCode("");
  };

  const openManual = (shift: DeskShift) => {
    setManualShift(shift);
    setManualSignIn(shift.signInAt ? "" : localDateTimeInput());
    setManualSignOut(!shift.signInAt || shift.signOutAt ? "" : localDateTimeInput());
    setManualNote("");
    setError("");
  };

  const saveManual = async () => {
    if (!session || !manualShift) return;
    const signInAt = dateTimeToIso(manualSignIn);
    const signOutAt = dateTimeToIso(manualSignOut);
    if (!signInAt && !signOutAt) {
      setError("Enter a sign-in or sign-out time.");
      return;
    }
    if (isFutureDateTime(manualSignOut)) {
      setError("Sign-out time cannot be in the future. The latest allowed time is now.");
      return;
    }
    setManualBusy(true);
    setError("");
    setErrorCode("");
    try {
      await api("/attendance/manual", {
        method: "POST",
        token: session.token,
        auth: false,
        body: {
          source: "desk",
          assignmentId: manualShift.assignmentId,
          signInAt,
          signOutAt,
          note: manualNote.trim() || null,
        },
      });
      setManualShift(null);
      await load(session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save attendance.");
      setErrorCode(err instanceof ApiError ? err.code ?? "" : "");
    } finally {
      setManualBusy(false);
    }
  };

  if (!session) {
    return (
      <div
        className="flex min-h-screen items-center justify-center px-4"
        style={{ background: tokens.bg }}
      >
        <div
          className="w-full max-w-md rounded-2xl p-6 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="mb-5 flex items-center gap-3">
            <LogoMark size={38} />
            <div>
              <div className="text-lg font-extrabold" style={{ color: tokens.ink }}>
                Front desk
              </div>
              <div className="text-xs" style={{ color: tokens.muted }}>
                Attendance sync device
              </div>
            </div>
          </div>
          {!online ? (
            <div className="mb-3">
              <Banner tone="warning">
                <span className="inline-flex items-center gap-2">
                  <WifiOff size={14} />
                  This device is offline. Reconnect to the internet, then try again.
                </span>
              </Banner>
            </div>
          ) : null}
          {loginError ? (
            <div className="mb-3 flex flex-col gap-2">
              <Banner tone={loginErrorCode === "CONNECTION_OK" ? "success" : "error"}>
                {loginError}
              </Banner>
              {loginErrorCode === "NETWORK_ERROR" || loginErrorCode === "TIMEOUT" ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<RefreshCw size={13} />}
                    loading={loginBusy}
                    onClick={() => void login()}
                  >
                    Try again
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={checking}
                    onClick={() => void checkConnection()}
                  >
                    Test connection
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-col gap-4">
            <Field label="Desk device ID" required>
              <TextInput
                value={deviceId}
                onChange={(event) => setDeviceId(event.target.value)}
                placeholder="Paste the device ID"
              />
            </Field>
            <Field label="Device secret" required>
              <div className="relative">
                <TextInput
                  type={showSecret ? "text" : "password"}
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  placeholder="Paste the one-time secret"
                  className="pr-10"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((visible) => !visible)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1"
                  style={{ color: tokens.muted }}
                  aria-label={showSecret ? "Hide device secret" : "Show device secret"}
                >
                  {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>
            <Button
              variant="primary"
              loading={loginBusy}
              disabled={!deviceId.trim() || !secret.trim()}
              onClick={() => void login()}
            >
              Open front desk
            </Button>
            <div
              className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
              style={{ color: tokens.muted }}
            >
              <span>
                On a work laptop away from the office? Turn off any VPN or proxy.
              </span>
              <button
                type="button"
                className="underline"
                onClick={() => void resetCachedApp()}
              >
                Clear cached app
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const refreshMs = qr?.refreshInMs ?? 20_000;
  const remaining = Math.max(0, 100 - ((now - qrLoadedAt) / refreshMs) * 100);
  // Encode a link (not the bare token) so a phone camera can open the sync
  // attendance page directly. The in-app scanner accepts both forms.
  const qrLink = qr
    ? `${window.location.origin}/app/attendance?qr=${encodeURIComponent(qr.token)}`
    : "";

  return (
    <div className="min-h-screen" style={{ background: tokens.bg }}>
      <header
        className="sticky top-0 z-20"
        style={{ background: tokens.surface, borderBottom: `1px solid ${tokens.border}` }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3">
          <LogoMark size={32} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-extrabold" style={{ color: tokens.ink }}>
              {feed?.hospitalName ?? "Locum Sync"}
            </div>
            <div className="truncate text-[11px]" style={{ color: tokens.muted }}>
              {session.device.name} · Front desk
            </div>
          </div>
          <Button size="sm" variant="ghost" icon={<LogOut size={14} />} onClick={signOut}>
            Sign out
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        <div className="mb-5 flex gap-2">
          <Button
            size="sm"
            variant={tab === "today" ? "primary" : "ghost"}
            icon={<ScanLine size={14} />}
            onClick={() => setTab("today")}
          >
            Today
          </Button>
          <Button
            size="sm"
            variant={tab === "board" ? "primary" : "ghost"}
            icon={<CalendarDays size={14} />}
            onClick={() => setTab("board")}
          >
            Board
          </Button>
        </div>

        {tab === "today" ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(320px,420px)_1fr]">
            <section
              className="rounded-2xl p-6 text-center shadow-sm"
              style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
            >
              <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
                Staff sign-in / sign-out
              </div>
              <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                Scan with your phone camera or the Locum Sync app.
              </div>
              <div className="mt-5 flex justify-center">
                {qr ? (
                  <div className="rounded-2xl bg-white p-4" style={{ border: `1px solid ${tokens.border}` }}>
                    <QRCodeSVG value={qrLink} size={236} level="M" includeMargin={false} />
                  </div>
                ) : (
                  <div className="flex h-[252px] w-[252px] items-center justify-center rounded-2xl">
                    <Spinner label="Preparing code" />
                  </div>
                )}
              </div>
              <div className="mt-5">
                <div
                  className="h-2 overflow-hidden rounded-full"
                  style={{ background: tokens.staffed }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(0, remaining))}%`,
                      background: tokens.primary,
                    }}
                  />
                </div>
                <div className="mt-2 text-[11px]" style={{ color: tokens.muted }}>
                  New code in {Math.max(0, Math.ceil((refreshMs - (now - qrLoadedAt)) / 1000))}s
                </div>
              </div>
            </section>

            <div className="flex flex-col gap-5">
              {error ? (
                <div className="flex flex-col gap-2">
                  <Banner tone="error">{error}</Banner>
                  {errorCode === "NETWORK_ERROR" || errorCode === "TIMEOUT" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<RefreshCw size={13} />}
                      onClick={() => {
                        if (session) void load(session);
                      }}
                    >
                      Retry
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <section
                className="rounded-2xl p-5 shadow-sm"
                style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
              >
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
                      Today’s shifts
                    </div>
                    <div className="text-xs" style={{ color: tokens.muted }}>
                      Use manual entry only when the QR code is not working.
                    </div>
                  </div>
                  <Pill tone="blue">{feed?.shifts.length ?? 0} listed</Pill>
                </div>
                {!feed ? (
                  <Spinner label="Loading today’s shifts" />
                ) : feed.shifts.length === 0 ? (
                  <EmptyState
                    icon={<ScanLine size={20} />}
                    title="No shifts today"
                    body="Claimed shifts for today will appear here."
                  />
                ) : (
                  <div className="flex flex-col gap-2">
                    {feed.shifts.map((shift) => (
                      <div
                        key={shift.assignmentId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3"
                        style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold" style={{ color: tokens.ink }}>
                              {shift.staffName}
                            </span>
                            <Pill tone={attendanceTone(shift.state)}>{shift.state}</Pill>
                            {shift.flagged ? <Pill tone="open">Flagged</Pill> : null}
                          </div>
                          <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                            {shift.unitName} · {clockTime(shift.startTime)}–{clockTime(shift.endTime)} ·{" "}
                            {shift.rosterName}
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: tokens.muted }}>
                            {shift.signInAt ? `In ${clockTime(shift.signInAt)}` : "Not signed in"}
                            {shift.signOutAt ? ` · Out ${clockTime(shift.signOutAt)}` : ""}
                          </div>
                        </div>
                        <Button size="sm" variant="secondary" onClick={() => openManual(shift)}>
                          Manual entry
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section
                className="rounded-2xl p-5 shadow-sm"
                style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
              >
                <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
                  Live activity
                </div>
                <div className="text-xs" style={{ color: tokens.muted }}>
                  Updates every 15 seconds.
                </div>
                {!feed || feed.feed.length === 0 ? (
                  <div className="py-6 text-center text-xs" style={{ color: tokens.muted }}>
                    No sign-ins or sign-outs yet today.
                  </div>
                ) : (
                  <div className="mt-3 flex flex-col gap-2">
                    {feed.feed.map((item, index) => (
                      <div
                        key={`${item.eventType}-${item.eventAt}-${index}`}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2"
                        style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold" style={{ color: tokens.ink }}>
                            {item.staffName} · {item.eventType === "sign_in" ? "signed in" : "signed out"}
                          </div>
                          <div className="truncate text-[11px]" style={{ color: tokens.muted }}>
                            {item.unitName} · {item.rosterName}
                            {item.late ? " · late" : ""}
                            {item.method && item.method !== "qr" ? ` · ${item.method}` : ""}
                          </div>
                        </div>
                        <div className="shrink-0 text-xs font-bold" style={{ color: tokens.primary }}>
                          {clockTime(item.eventAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {boardError ? <Banner tone="error">{boardError}</Banner> : null}
            <div
              className="rounded-2xl p-4 shadow-sm flex flex-wrap items-end gap-3"
              style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
            >
              <div style={{ minWidth: 200 }}>
                <label className="text-[11px] font-semibold mb-1 block" style={{ color: tokens.muted }}>
                  Roster
                </label>
                <Select
                  value={boardRosterId}
                  onChange={(e) => setBoardRosterId(e.target.value)}
                >
                  {(feed?.rosters ?? []).map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </Select>
              </div>
              <div style={{ minWidth: 160 }}>
                <label className="text-[11px] font-semibold mb-1 block" style={{ color: tokens.muted }}>
                  Month
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBoardMonth(format(addMonths(new Date(`${boardMonth}-01T12:00:00`), -1), "yyyy-MM"))}
                    className="flex h-9 w-9 items-center justify-center rounded-lg"
                    style={{ border: `1px solid ${tokens.border}`, color: tokens.muted }}
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <div className="min-w-24 text-center text-xs font-bold" style={{ color: tokens.ink }}>
                    {format(new Date(`${boardMonth}-01T12:00:00`), "MMMM yyyy")}
                  </div>
                  <button
                    type="button"
                    onClick={() => setBoardMonth(format(addMonths(new Date(`${boardMonth}-01T12:00:00`), 1), "yyyy-MM"))}
                    className="flex h-9 w-9 items-center justify-center rounded-lg"
                    style={{ border: `1px solid ${tokens.border}`, color: tokens.muted }}
                    aria-label="Next month"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div style={{ minWidth: 160 }}>
                <label className="text-[11px] font-semibold mb-1 block" style={{ color: tokens.muted }}>
                  Day (optional)
                </label>
                <input
                  type="date"
                  value={boardDay.startsWith(boardMonth) ? boardDay : ""}
                  onChange={(e) => setBoardDay(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                  style={{ background: tokens.bg, border: `1px solid ${tokens.border}`, color: tokens.ink }}
                />
              </div>
              {boardDay && boardDay.startsWith(boardMonth) && (
                <Button size="sm" variant="ghost" onClick={() => setBoardDay("")}>
                  Show full month
                </Button>
              )}
            </div>

            {boardLoading && !board ? (
              <div className="rounded-2xl p-6" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
                <Spinner label="Loading board" />
              </div>
            ) : board ? (
              <RosterGrid
                units={board.units}
                slots={boardDay && boardDay.startsWith(boardMonth) ? board.slots.filter((s) => s.slotDate === boardDay) : board.slots}
                month={boardMonth}
                role="staff"
                busy={false}
                readOnly
                showPay={false}
                showFullNames
                onCellClick={() => {}}
              />
            ) : null}
          </div>
        )}
      </main>

      <Modal
        open={Boolean(manualShift)}
        title="Manual attendance"
        subtitle={manualShift ? `${manualShift.staffName} · ${manualShift.unitName}` : undefined}
        onClose={() => setManualShift(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setManualShift(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={manualBusy} onClick={() => void saveManual()}>
              Save entry
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Sign-in time" hint="Leave blank if only recording sign-out.">
            <TextInput
              type="datetime-local"
              value={manualSignIn}
              onChange={(event) => setManualSignIn(event.target.value)}
            />
          </Field>
          <Field label="Sign-out time" hint="Leave blank if only recording sign-in. Cannot be in the future.">
            <TextInput
              type="datetime-local"
              value={manualSignOut}
              max={localDateTimeInput(new Date(now))}
              onChange={(event) => setManualSignOut(event.target.value)}
            />
          </Field>
          <Field label="Note" hint="Optional. Manual entries are always flagged.">
            <Textarea
              value={manualNote}
              onChange={(event) => setManualNote(event.target.value)}
              placeholder="Why was manual entry needed?"
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
