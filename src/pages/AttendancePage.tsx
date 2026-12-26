import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { formatInTimeZone } from "date-fns-tz";
import { Camera, CheckCircle2, ClipboardList, RefreshCw } from "lucide-react";
import {
  Banner,
  Button,
  EmptyState,
  Modal,
  Pill,
  Spinner,
} from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import {
  attendanceTone,
  canSyncAttendance,
  clockTime,
  extractQrToken,
  isShiftDayReached,
  shiftAttendanceState,
} from "../lib/attendance";
import { longDateLabel, timeOnly } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { ScanResult, ShiftsResponse, Shift } from "../types";

export function AttendancePage() {
  const { refresh } = useSession();
  const [data, setData] = useState<ShiftsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [chooseOpen, setChooseOpen] = useState(false);
  const linkHandledRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const scannedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<ShiftsResponse>("/me/shifts"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your shifts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A phone-camera scan opens this page with ?qr=<token>. Capture it once and
  // strip it from the address bar so refreshing doesn't replay the scan.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("qr");
    if (!token) return;
    setLinkToken(token);
    params.delete("qr");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, []);

  const stopCamera = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }, []);

  const submitScan = useCallback(
    async (qrToken: string, assignmentId: string) => {
      setBusy(true);
      setError("");
      setResult(null);
      try {
        const response = await api<ScanResult>("/attendance/scan", {
          method: "POST",
          body: { qrToken, assignmentId },
        });
        setResult(response);
        await load();
        await refresh();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not sync attendance.");
      } finally {
        setBusy(false);
      }
    },
    [load, refresh],
  );

  // After a QR link opens the page: with exactly one pending shift that has
  // reached its day, sync straight away. With several pending shifts (not yet
  // signed in or out), ask which shift this scan is for.
  useEffect(() => {
    if (!linkToken || linkHandledRef.current || loading || !data) return;
    const waiting = data.shifts.filter(canSyncAttendance);
    if (waiting.length === 0) {
      linkHandledRef.current = true;
      setLinkToken(null);
      setError("You have no shift ready to sync right now.");
      return;
    }
    if (waiting.length === 1) {
      linkHandledRef.current = true;
      const token = linkToken;
      const shift = waiting[0];
      setLinkToken(null);
      if (!isShiftDayReached(shift)) {
        setError(
          `Your shift is on ${longDateLabel(shift.slotDate)}. You can sync attendance on the day of the shift.`,
        );
        return;
      }
      void submitScan(token, shift.id);
      return;
    }
    setChooseOpen(true);
  }, [linkToken, loading, data, submitScan]);

  const syncFromLink = (shift: Shift) => {
    if (!linkToken || !isShiftDayReached(shift)) return;
    linkHandledRef.current = true;
    const token = linkToken;
    setLinkToken(null);
    setChooseOpen(false);
    void submitScan(token, shift.id);
  };

  const cancelLink = () => {
    linkHandledRef.current = true;
    setLinkToken(null);
    setChooseOpen(false);
  };

  useEffect(() => {
    if (!cameraOpen || !selectedShift) return;
    scannedRef.current = false;
    let cancelled = false;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const canvas = document.createElement("canvas");
        const loop = () => {
          if (cancelled || scannedRef.current) return;
          const source = videoRef.current;
          if (source && source.readyState >= 2) {
            canvas.width = source.videoWidth;
            canvas.height = source.videoHeight;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (context) {
              context.drawImage(source, 0, 0, canvas.width, canvas.height);
              const image = context.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(image.data, image.width, image.height);
              if (code?.data) {
                scannedRef.current = true;
                stopCamera();
                void submitScan(extractQrToken(code.data), selectedShift.id);
                return;
              }
            }
          }
          frameRef.current = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        setError("Camera access failed. Use the front-desk manual entry option instead.");
        stopCamera();
      }
    };

    void start();
    return () => {
      cancelled = true;
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [cameraOpen, selectedShift, stopCamera, submitScan]);

  const openScanner = (shift: Shift) => {
    setResult(null);
    setError("");
    setSelectedShift(shift);
    setCameraOpen(true);
  };

  // Pending = not yet signed out. Syncable once the shift day has arrived.
  const pending = (data?.shifts ?? []).filter(canSyncAttendance);
  const resultShift = result
    ? (data?.shifts.find((shift) => shift.id === result.assignment.id) ?? null)
    : null;
  const resultTimezone = resultShift?.timezone ?? null;
  const recordedTime = result
    ? resultTimezone
      ? timeOnly(result.at, resultTimezone)
      : clockTime(result.at)
    : "";
  const recordedDate = result
    ? resultTimezone
      ? formatInTimeZone(new Date(result.at), resultTimezone, "EEEE d MMMM yyyy")
      : new Date(result.at).toLocaleDateString()
    : "";

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>
            Sync attendance
          </h1>
          <p className="text-xs" style={{ color: tokens.muted }}>
            Scan the front-desk code when you arrive and again before you leave.
          </p>
        </div>
        <Button size="sm" variant="secondary" icon={<RefreshCw size={14} />} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {error ? (
        <div className="mb-3">
          <Banner tone="error">{error}</Banner>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading attendance shifts" />
        </div>
      ) : pending.length === 0 ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState
            icon={<ClipboardList size={20} />}
            title="No shift to sync"
            body="Claim a shift and scan the front-desk code on the day."
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {pending.map((shift) => {
            const state = shiftAttendanceState(shift);
            const syncable = isShiftDayReached(shift);
            return (
              <div
                key={shift.id}
                className="rounded-2xl p-4 shadow-sm"
                style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold" style={{ color: tokens.ink }}>
                        {shift.unitName}
                      </span>
                      <Pill tone={attendanceTone(state)}>{state}</Pill>
                      {shift.attendance?.flagged ? <Pill tone="open">Flagged</Pill> : null}
                    </div>
                    <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                      {longDateLabel(shift.slotDate)} · {timeOnly(shift.startAt, shift.timezone)} to{" "}
                      {timeOnly(shift.endAt, shift.timezone)}
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                      {shift.attendance?.signInAt
                        ? `Signed in ${clockTime(shift.attendance.signInAt)}`
                        : "Not signed in"}
                      {shift.attendance?.signOutAt
                        ? ` · Signed out ${clockTime(shift.attendance.signOutAt)}`
                        : ""}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Camera size={14} />}
                    disabled={busy || !syncable}
                    onClick={() => openScanner(shift)}
                  >
                    {!syncable
                      ? "Scan on shift day"
                      : shift.attendance?.signInAt
                        ? "Scan to sign out"
                        : "Scan to sign in"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {linkToken && !chooseOpen ? (
        <div className="mb-3">
          <Banner tone="info">Syncing attendance from the scanned QR code…</Banner>
        </div>
      ) : null}

      <Modal
        open={chooseOpen && pending.length > 1}
        title="Choose shift to sync"
        subtitle="Pick the shift this QR scan is for. Shifts on a future day can only be synced on the day."
        onClose={cancelLink}
      >
        <div className="flex flex-col gap-2">
          {pending.map((shift) => {
            const syncable = isShiftDayReached(shift);
            return (
              <button
                key={shift.id}
                type="button"
                onClick={() => syncFromLink(shift)}
                disabled={busy || !syncable}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left disabled:cursor-not-allowed disabled:opacity-50"
                style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold" style={{ color: tokens.ink }}>
                    {shift.unitName}
                  </span>
                  <span className="block text-xs" style={{ color: tokens.muted }}>
                    {longDateLabel(shift.slotDate)} · {timeOnly(shift.startAt, shift.timezone)} to{" "}
                    {timeOnly(shift.endAt, shift.timezone)}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-bold" style={{ color: tokens.primary }}>
                  {!syncable
                    ? "Shift day not reached"
                    : shift.attendance?.signInAt
                      ? "Sign out"
                      : "Sign in"}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>

      <Modal
        open={Boolean(result)}
        title={result?.action === "sign_in" ? "Sign-in recorded" : "Sign-out recorded"}
        subtitle={
          result
            ? `${result.assignment.staffName} · ${result.assignment.unitName}`
            : undefined
        }
        onClose={() => setResult(null)}
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setResult(null)}>
              Done
            </Button>
          </div>
        }
      >
        {result ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full"
              style={{
                background: tokens.successTint,
                color: tokens.success,
                border: `1px solid ${tokens.successBorder}`,
              }}
            >
              <CheckCircle2 size={36} />
            </div>
            <div
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: tokens.muted }}
            >
              {result.action === "sign_in" ? "Sign-in successful" : "Sign-out successful"}
            </div>
            <div
              className="text-5xl font-extrabold leading-none tabular-nums"
              style={{ color: tokens.ink }}
            >
              {recordedTime}
            </div>
            <div className="text-sm font-semibold" style={{ color: tokens.ink }}>
              {recordedDate}
            </div>
            <div
              className="mt-1 w-full rounded-xl px-4 py-3 text-sm"
              style={{
                background: tokens.successTint,
                border: `1px solid ${tokens.successBorder}`,
                color: tokens.success,
              }}
            >
              <div className="font-extrabold">Attendance logged</div>
              <div className="mt-1 text-xs" style={{ color: tokens.ink }}>
                Recorded for {result.assignment.staffName} · {result.assignment.unitName}
                {resultShift
                  ? ` · ${timeOnly(resultShift.startAt, resultShift.timezone)}–${timeOnly(resultShift.endAt, resultShift.timezone)}`
                  : ""}
              </div>
              <div className="mt-1 text-xs">
                {result.action === "sign_in"
                  ? "Your sign-in time has been saved."
                  : "Your sign-out time has been saved and the shift is complete."}
              </div>
            </div>
            {result.late ? <Pill tone="open">Arrived late</Pill> : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={cameraOpen}
        title="Scan the desk code"
        subtitle={selectedShift ? `${selectedShift.unitName} · ${longDateLabel(selectedShift.slotDate)}` : undefined}
        onClose={stopCamera}
      >
        <div className="flex flex-col items-center gap-3">
          {busy ? (
            <Spinner label="Recording attendance" />
          ) : (
            <>
              <video
                ref={videoRef}
                className="w-full rounded-xl"
                style={{ background: "#000", aspectRatio: "4 / 3" }}
                muted
                playsInline
              />
              <p className="text-center text-xs" style={{ color: tokens.muted }}>
                Point your camera at the QR code on the front-desk screen.
              </p>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
