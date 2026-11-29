import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, ClipboardList, RefreshCw } from "lucide-react";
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
                void submitScan(code.data, selectedShift.id);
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

  const eligible = (data?.shifts ?? []).filter(canSyncAttendance);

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
      {result ? (
        <div className="mb-3">
          <Banner tone="success">
            {result.action === "sign_in" ? "Signed in" : "Signed out"} at{" "}
            {clockTime(result.at)}
            {result.late ? " · Arrived late" : ""}
          </Banner>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading attendance shifts" />
        </div>
      ) : eligible.length === 0 ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState
            icon={<ClipboardList size={20} />}
            title="No shift to sync"
            body="Claim a shift and scan the front-desk code on the day."
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {eligible.map((shift) => {
            const state = shiftAttendanceState(shift);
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
                    disabled={busy}
                    onClick={() => openScanner(shift)}
                  >
                    {shift.attendance?.signInAt ? "Scan to sign out" : "Scan to sign in"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
