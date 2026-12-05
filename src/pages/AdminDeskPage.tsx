import { useCallback, useEffect, useState } from "react";
import { Copy, Monitor, RefreshCw } from "lucide-react";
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
} from "../components/ui";
import { api, ApiError } from "../lib/api";
import { relativeTime } from "../lib/format";
import { tokens } from "../lib/tokens";
import type {
  DeskDevice,
  DeskDeviceMutationResponse,
  DeskDevicesResponse,
  RosterListResponse,
} from "../types";

type HospitalOption = { id: string; name: string };

export function AdminDeskPage() {
  const [devices, setDevices] = useState<DeskDevice[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [name, setName] = useState("");
  const [hospitalId, setHospitalId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<{ device: DeskDevice; value: string } | null>(null);
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [deviceResponse, rosterResponse] = await Promise.all([
        api<DeskDevicesResponse>("/admin/desk-devices"),
        api<RosterListResponse>("/rosters"),
      ]);
      setDevices(deviceResponse.devices);
      const unique = new Map<string, string>();
      for (const roster of rosterResponse.rosters) {
        unique.set(roster.hospitalId, roster.hospitalName);
      }
      const options = Array.from(unique, ([id, label]) => ({ id, name: label }));
      setHospitals(options);
      setHospitalId((current) => current || options[0]?.id || "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load desk devices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!name.trim() || !hospitalId) return;
    setBusy(true);
    setError("");
    try {
      const response = await api<DeskDeviceMutationResponse>("/admin/desk-devices", {
        method: "POST",
        body: { name: name.trim(), hospitalId },
      });
      setSecret({ device: response.device, value: response.secret });
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the desk device.");
    } finally {
      setBusy(false);
    }
  };

  const rotate = async (device: DeskDevice) => {
    if (
      !window.confirm(
        `Rotate the secret for ${device.name}? The old secret will stop working, and any tablet signed in with it will be signed out.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await api<DeskDeviceMutationResponse>(
        `/admin/desk-devices/${device.id}/rotate`,
        { method: "POST" },
      );
      setSecret({ device: response.device, value: response.secret });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not rotate the secret.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (device: DeskDevice) => {
    setBusy(true);
    setError("");
    try {
      await api(`/admin/desk-devices/${device.id}`, {
        method: "PATCH",
        body: { active: !device.active },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the desk device.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 1800);
    } catch {
      setError("Clipboard access failed. Select and copy the text manually.");
    }
  };

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>
          Front-desk devices
        </h1>
        <p className="text-xs" style={{ color: tokens.muted }}>
          Create the tablet sign-in details used on the front-desk screen.
        </p>
      </div>

      {error ? (
        <div className="mb-3">
          <Banner tone="error">{error}</Banner>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <section
          className="rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
            Add a desk device
          </div>
          <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
            The secret is shown once. Copy it into the tablet before closing the dialog.
          </div>
          <div className="mt-4 flex flex-col gap-4">
            <Field label="Device name" required>
              <TextInput
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Reception tablet"
              />
            </Field>
            <Field label="Hospital" required>
              <Select value={hospitalId} onChange={(event) => setHospitalId(event.target.value)}>
                {hospitals.map((hospital) => (
                  <option key={hospital.id} value={hospital.id}>
                    {hospital.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              variant="primary"
              loading={busy}
              disabled={!name.trim() || !hospitalId}
              onClick={() => void create()}
            >
              Create device
            </Button>
          </div>
        </section>

        <section
          className="rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
                Registered devices
              </div>
              <div className="text-xs" style={{ color: tokens.muted }}>
                {devices.length} total
              </div>
            </div>
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={() => void load()}>
              Refresh
            </Button>
          </div>
          {loading && devices.length === 0 ? (
            <Spinner label="Loading devices" />
          ) : devices.length === 0 ? (
            <EmptyState
              icon={<Monitor size={20} />}
              title="No desk devices yet"
              body="Create one above, then sign in on the front-desk tablet."
            />
          ) : (
            <div className="flex flex-col gap-2">
              {devices.map((device) => (
                <div
                  key={device.id}
                  className="rounded-xl px-3 py-3"
                  style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold" style={{ color: tokens.ink }}>
                          {device.name}
                        </span>
                        <Pill tone={device.active ? "filled" : "danger"}>
                          {device.active ? "Active" : "Disabled"}
                        </Pill>
                      </div>
                      <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                        {device.hospitalName ?? device.hospitalId}
                      </div>
                      <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                        Last seen {device.lastSeenAt ? relativeTime(device.lastSeenAt) : "never"}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <code className="rounded-lg px-2 py-1 text-[11px]" style={{ background: tokens.surface }}>
                          {device.id}
                        </code>
                        <Button size="sm" variant="ghost" onClick={() => void copy(device.id, device.id)}>
                          {copied === device.id ? "Copied" : "Copy ID"}
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} loading={busy} onClick={() => void rotate(device)}>
                        Rotate secret
                      </Button>
                      <Button size="sm" variant={device.active ? "ghost" : "secondary"} loading={busy} onClick={() => void toggle(device)}>
                        {device.active ? "Disable" : "Enable"}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal
        open={Boolean(secret)}
        title="Save this device secret"
        subtitle="It will not be shown again."
        onClose={() => setSecret(null)}
      >
        {secret ? (
          <div className="flex flex-col gap-4">
            <div>
              <div className="text-xs font-semibold" style={{ color: tokens.muted }}>
                Device ID
              </div>
              <div className="mt-1 break-all text-sm font-bold" style={{ color: tokens.ink }}>
                {secret.device.id}
              </div>
              <Button size="sm" variant="ghost" icon={<Copy size={13} />} onClick={() => void copy("device-id", secret.device.id)}>
                {copied === "device-id" ? "Copied" : "Copy ID"}
              </Button>
            </div>
            <div>
              <div className="text-xs font-semibold" style={{ color: tokens.muted }}>
                One-time secret
              </div>
              <div className="mt-1 break-all rounded-xl px-3 py-2 text-sm font-bold" style={{ background: tokens.bg, color: tokens.ink }}>
                {secret.value}
              </div>
              <Button size="sm" variant="ghost" icon={<Copy size={13} />} onClick={() => void copy("secret", secret.value)}>
                {copied === "secret" ? "Copied" : "Copy secret"}
              </Button>
            </div>
            <div>
              <div className="text-xs font-semibold" style={{ color: tokens.muted }}>
                Easiest setup
              </div>
              <p className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                Copy this link, then open it on the front-desk tablet. It signs the device in
                automatically and removes the secret from the address bar.
              </p>
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy size={13} />}
                onClick={() =>
                  void copy(
                    "signin-link",
                    `${window.location.origin}/desk#device=${encodeURIComponent(secret.device.id)}&secret=${encodeURIComponent(secret.value)}`,
                  )
                }
              >
                {copied === "signin-link" ? "Copied" : "Copy sign-in link"}
              </Button>
            </div>
            <Button variant="primary" onClick={() => setSecret(null)}>
              Done
            </Button>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
