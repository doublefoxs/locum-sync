import { useEffect, useState } from "react";
import { api, ApiError } from "../lib/api";
import { durationLabel, naira } from "../lib/format";
import type { BoardUnit } from "../types";
import { Banner, Button, Field, Modal, TextInput } from "./ui";

export function UnitEditorModal({
  open,
  mode,
  rosterId,
  unit,
  nextPosition,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  rosterId: string;
  unit: BoardUnit | null;
  nextPosition: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [durationText, setDurationText] = useState("24h");
  const [defaultStart, setDefaultStart] = useState("08:00");
  const [minutes, setMinutes] = useState(1440);
  const [pay, setPay] = useState(0);
  const [position, setPosition] = useState(nextPosition);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(unit?.name ?? "");
    setDurationText(unit?.durationLabel ?? "24h");
    setDefaultStart(unit?.defaultStart ?? "08:00");
    setMinutes(unit?.defaultDurationMinutes ?? 1440);
    setPay(unit?.defaultPayNgn ?? 0);
    setPosition(unit?.position ?? nextPosition);
    setError("");
  }, [open, unit, nextPosition]);

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      const body = {
        name,
        durationLabel: durationText,
        defaultStart,
        defaultDurationMinutes: minutes,
        defaultPayNgn: pay,
        position,
      };
      if (mode === "create") {
        await api(`/rosters/${rosterId}/units`, { method: "POST", body });
      } else if (unit) {
        await api(`/units/${unit.id}`, { method: "PATCH", body });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the unit.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Add a unit" : `Edit ${unit?.name ?? "unit"}`}
      subtitle="A unit is a column on the roster board."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={save}
            disabled={!name.trim()}
          >
            {mode === "create" ? "Add unit" : "Save unit"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Field label="Unit name" hint="For example: IPD, OPD 2, ER" required>
          <TextInput
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Unit name"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Header label" hint="Shown under the unit name">
            <TextInput
              value={durationText}
              onChange={(event) => setDurationText(event.target.value)}
              placeholder="24h or 9am-5pm"
            />
          </Field>
          <Field label="Default start" required>
            <TextInput
              type="time"
              value={defaultStart}
              onChange={(event) => setDefaultStart(event.target.value)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default duration (minutes)" hint={durationLabel(minutes)}>
            <TextInput
              type="number"
              min={1}
              max={2880}
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
            />
          </Field>
          <Field label="Default pay (NGN)" hint={pay > 0 ? naira(pay) : "New slots copy this. Pay 0 is not claimable."}>
            <TextInput
              type="number"
              min={0}
              step={500}
              value={pay}
              onChange={(event) => setPay(Number(event.target.value))}
            />
          </Field>
        </div>
        <Field label="Column position" hint="Lower numbers appear first.">
          <TextInput
            type="number"
            min={0}
            max={999}
            value={position}
            onChange={(event) => setPosition(Number(event.target.value))}
          />
        </Field>
      </div>
    </Modal>
  );
}
