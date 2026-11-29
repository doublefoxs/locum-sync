import React, { useState, useRef, useEffect } from "react";
import {
  Stethoscope,
  ClipboardList,
  Check,
  X,
  Info,
  Plus,
  Zap,
  CalendarDays,
  Minus,
  Trash2,
  AlertTriangle,
} from "lucide-react";

const tokens = {
  bg: "#FAFAF8",
  surface: "#FFFFFF",
  ink: "#14181B",
  muted: "#5B6570",
  border: "#E4E7E5",
  primary: "#0B6E4F",
  primaryDark: "#06422F",
  primaryTint: "#E7F2ED",
  amber: "#C4791F",
  amberTint: "#FBF0E1",
  amberBorder: "#E9C48C",
  staffed: "#EEF0EF",
  staffedText: "#B7BDBA",
  selectRing: "#2A5FA0",
};

const Font = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
    * { font-family: 'Manrope', sans-serif; box-sizing: border-box; user-select: none; }
  `}</style>
);

const YOU = "You";
const doctorPool = ["Dr. Tunde Bankole", "Dr. Chiamaka Obi", "Dr. Ifeanyi Nwosu", "Dr. Kelechi Eze"];

const defaultColumns = [
  { key: "ipd", label: "IPD", sub: "24h", defTime: "8am – 8am", defPay: "₦30,000" },
  { key: "floating", label: "Floating", sub: "24h", defTime: "8am – 8am", defPay: "₦28,000" },
  { key: "opd1", label: "OPD 1", sub: "24h", defTime: "8am – 8am", defPay: "₦25,000" },
  { key: "opd2", label: "OPD 2", sub: "9am–5pm", defTime: "9am – 5pm", defPay: "₦20,000" },
  { key: "opd3", label: "OPD 3", sub: "10am–7pm", defTime: "10am – 7pm", defPay: "₦22,000" },
  { key: "er", label: "ER", sub: "24h", defTime: "8am – 8am", defPay: "₦35,000" },
];

const dates = [
  "Tue, Sep 1", "Wed, Sep 2", "Thu, Sep 3", "Fri, Sep 4", "Sat, Sep 5",
  "Sun, Sep 6", "Mon, Sep 7", "Tue, Sep 8", "Wed, Sep 9", "Thu, Sep 10",
  "Fri, Sep 11", "Sat, Sep 12", "Sun, Sep 13", "Mon, Sep 14",
];

function staffedCell() {
  return { kind: "staffed" };
}
function locumCell(col, overrides = {}) {
  return {
    kind: "locum",
    time: col.defTime,
    pay: col.defPay,
    capacity: 1,
    claims: [],
    visibility: "broadcast",
    targetDoctor: null,
    ...overrides,
  };
}

function buildInitialGrid(columns) {
  const grid = dates.map(() => columns.map(() => staffedCell()));
  const set = (r, c, cell) => (grid[r][c] = cell);
  set(2, 1, locumCell(columns[1]));
  set(3, 5, locumCell(columns[5]));
  set(4, 3, locumCell(columns[3], { capacity: 1, claims: [{ name: "Dr. Bankole", isYou: false }] }));
  set(5, 3, locumCell(columns[3]));
  set(7, 2, locumCell(columns[2]));
  set(8, 0, locumCell(columns[0]));
  set(9, 1, locumCell(columns[1], { capacity: 2 }));
  set(9, 3, locumCell(columns[3]));
  set(9, 5, locumCell(columns[5], { visibility: "targeted", targetDoctor: YOU }));
  set(11, 1, locumCell(columns[1]));
  set(11, 3, locumCell(columns[3]));
  set(12, 2, locumCell(columns[2]));
  set(13, 4, locumCell(columns[4]));
  return grid;
}

function keyOf(r, c) {
  return `${r}-${c}`;
}

function payToNumber(pay) {
  return Number(String(pay).replace(/[^\d]/g, "")) || 0;
}
function numberToPay(n) {
  return `₦${n.toLocaleString()}`;
}

export default function LocumGridV2() {
  const [role, setRole] = useState("doctor");
  const [doctorTab, setDoctorTab] = useState("grid");
  const [columns, setColumns] = useState(defaultColumns);
  const [grid, setGrid] = useState(() => buildInitialGrid(defaultColumns));
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState(new Set());
  const [editingCell, setEditingCell] = useState(null); // {r,c}
  const [claimingCell, setClaimingCell] = useState(null); // {r,c}
  const [addingUnit, setAddingUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState("");
  const [newUnitSub, setNewUnitSub] = useState("24h");
  const [removingUnit, setRemovingUnit] = useState(null); // column index pending removal
  const movedRef = useRef(false);

  useEffect(() => {
    const up = () => handleMouseUp();
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
    // eslint-disable-next-line
  }, [dragging, selection, role]);

  function eligible(cell) {
    if (role === "admin") return true;
    if (cell.kind !== "locum") return false;
    if (cell.visibility === "targeted" && cell.targetDoctor !== YOU) return false;
    if (cell.claims.length >= cell.capacity) return false;
    if (cell.claims.some((c) => c.isYou)) return false;
    return true;
  }

  function startDrag(r, c) {
    const cell = grid[r][c];
    if (!eligible(cell)) return;
    movedRef.current = false;
    setDragging(true);
    setSelection(new Set([keyOf(r, c)]));
  }

  function enterDrag(r, c) {
    if (!dragging) return;
    const cell = grid[r][c];
    if (!eligible(cell)) return;
    const k = keyOf(r, c);
    setSelection((prev) => {
      if (!prev.has(k)) movedRef.current = true;
      return new Set(prev).add(k);
    });
  }

  function handleMouseUp() {
    setDragging((wasDragging) => {
      if (!wasDragging) return false;
      // decide action after drag ends
      setSelection((sel) => {
        if (sel.size === 1) {
          const [only] = Array.from(sel);
          const [r, c] = only.split("-").map(Number);
          const cell = grid[r][c];
          if (role === "admin") {
            if (cell.kind === "staffed") {
              setGrid((g) => {
                const next = g.map((row) => row.slice());
                next[r][c] = locumCell(columns[c]);
                return next;
              });
              setEditingCell({ r, c });
            } else {
              setEditingCell({ r, c });
            }
          } else {
            setClaimingCell({ r, c });
          }
          return new Set();
        }
        return sel; // keep multi-selection for bulk bar
      });
      return false;
    });
  }

  function cancelSelection() {
    setSelection(new Set());
  }

  function confirmBulk() {
    setGrid((prev) => {
      const next = prev.map((row) => row.slice());
      selection.forEach((k) => {
        const [r, c] = k.split("-").map(Number);
        if (role === "admin") {
          if (next[r][c].kind === "staffed") next[r][c] = locumCell(columns[c]);
        } else {
          const cell = next[r][c];
          next[r][c] = { ...cell, claims: [...cell.claims, { name: YOU, isYou: true }] };
        }
      });
      return next;
    });
    setSelection(new Set());
  }

  function addUnit() {
    if (!newUnitName.trim()) return;
    const col = {
      key: newUnitName.toLowerCase().replace(/\s+/g, "-"),
      label: newUnitName.trim(),
      sub: newUnitSub,
      defTime: newUnitSub === "24h" ? "8am – 8am" : newUnitSub,
      defPay: "₦20,000",
    };
    setColumns((prev) => [...prev, col]);
    setGrid((prev) => prev.map((row) => [...row, staffedCell()]));
    setNewUnitName("");
    setAddingUnit(false);
  }

  function unitActivity(c) {
    let openCount = 0;
    let claimedCount = 0;
    grid.forEach((row) => {
      const cell = row[c];
      if (cell.kind === "locum") {
        if (cell.claims.length > 0) claimedCount += cell.claims.length;
        else openCount += 1;
      }
    });
    return { openCount, claimedCount };
  }

  function removeUnit(c) {
    setColumns((prev) => prev.filter((_, i) => i !== c));
    setGrid((prev) => prev.map((row) => row.filter((_, i) => i !== c)));
    setSelection(new Set());
    setEditingCell(null);
    setClaimingCell(null);
    setRemovingUnit(null);
  }

  function bumpCapacity(r, c, delta) {
    setGrid((prev) => {
      const next = prev.map((row) => row.slice());
      const cell = next[r][c];
      const newCap = Math.max(1, cell.capacity + delta);
      next[r][c] = { ...cell, capacity: newCap };
      return next;
    });
  }

  function updateCell(r, c, patch) {
    setGrid((prev) => {
      const next = prev.map((row) => row.slice());
      next[r][c] = { ...next[r][c], ...patch };
      return next;
    });
  }

  function claimCell(r, c) {
    updateCell(r, c, {
      claims: [...grid[r][c].claims, { name: YOU, isYou: true }],
    });
    setClaimingCell(null);
  }

  const editCell = editingCell ? grid[editingCell.r][editingCell.c] : null;
  const claimCellData = claimingCell ? grid[claimingCell.r][claimingCell.c] : null;

  // My shifts (doctor) derived list
  const myShifts = [];
  grid.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell.kind === "locum" && cell.claims.some((cl) => cl.isYou)) {
        myShifts.push({ date: dates[r], unit: columns[c].label, time: cell.time, pay: cell.pay });
      }
    });
  });
  const totalPay = myShifts.reduce((sum, s) => sum + payToNumber(s.pay), 0);

  function cellVisual(cell, r, c) {
    const hideForDoctor =
      role === "doctor" &&
      (cell.kind === "staffed" ||
        (cell.kind === "locum" && cell.visibility === "targeted" && cell.targetDoctor !== YOU));

    if (hideForDoctor) {
      return { bg: tokens.staffed, border: tokens.border, color: tokens.staffedText, cursor: "default", label: "" };
    }
    if (cell.kind === "staffed") {
      return {
        bg: tokens.staffed,
        border: tokens.border,
        color: tokens.staffedText,
        cursor: role === "admin" ? "pointer" : "default",
        label: role === "admin" ? ["FA", "TB", "CO", "AA", "IN", "KE"][(r + c) % 6] : "",
      };
    }
    const full = cell.claims.length >= cell.capacity;
    const youIn = cell.claims.some((cl) => cl.isYou);
    let bg = tokens.amberTint,
      border = tokens.amberBorder,
      color = tokens.amber;
    if (full) {
      bg = tokens.primaryTint;
      border = tokens.primary;
      color = tokens.primary;
    }
    let label = cell.capacity > 1 ? `Needs locum (${cell.claims.length}/${cell.capacity})` : full ? "Filled" : "Needs locum";
    if (youIn) label = cell.capacity > 1 ? `You + ${cell.claims.length - 1} more` : "You";
    return {
      bg,
      border,
      color,
      cursor: full && role === "doctor" && !youIn ? "default" : "pointer",
      label,
    };
  }

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="max-w-6xl mx-auto">
        <div className="mb-8 text-center">
          <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
          <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>
            Add units, cover more seats per slot, and reach one doctor urgently
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 mb-6">
          {[
            ["doctor", "Doctor view", Stethoscope],
            ["admin", "Admin view", ClipboardList],
          ].map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => { setRole(key); setSelection(new Set()); setEditingCell(null); setClaimingCell(null); }}
              className="flex items-center gap-2 px-4 py-2 rounded-full font-semibold text-sm"
              style={{
                background: role === key ? tokens.primary : tokens.surface,
                color: role === key ? "white" : tokens.muted,
                border: `1px solid ${role === key ? tokens.primary : tokens.border}`,
              }}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>

        {role === "doctor" && (
          <div className="flex items-center justify-center gap-2 mb-8">
            {[
              ["grid", "Roster", CalendarDays],
              ["mine", "My shifts", Check],
            ].map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setDoctorTab(key)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  background: doctorTab === key ? tokens.primaryTint : "transparent",
                  color: doctorTab === key ? tokens.primary : tokens.muted,
                }}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        )}

        {role === "doctor" && doctorTab === "mine" ? (
          <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
              <div className="text-white font-bold">My shifts — September 2026</div>
              <div className="text-sm text-white opacity-90">{myShifts.length} shifts · {numberToPay(totalPay)}</div>
            </div>
            {myShifts.length === 0 ? (
              <div className="p-10 text-center text-sm" style={{ color: tokens.muted }}>
                You haven't picked up any shifts yet — head to the roster tab to select some.
              </div>
            ) : (
              <div className="p-6 flex flex-col gap-3">
                {myShifts.map((s, i) => (
                  <div key={i} className="rounded-xl p-4 flex items-center justify-between" style={{ background: tokens.primaryTint }}>
                    <div>
                      <div className="font-bold" style={{ color: tokens.ink }}>{s.unit}</div>
                      <div className="text-sm mt-0.5" style={{ color: tokens.muted }}>{s.date} · {s.time}</div>
                    </div>
                    <div className="font-bold" style={{ color: tokens.primary }}>{s.pay}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
              <div className="text-white font-bold">September 2026 · Locum roster</div>
              <div className="text-xs text-white opacity-80">
                {role === "admin" ? "Click a cell to edit it, or drag to bulk-mark units needing cover" : "Click a shift for details, or drag to select several"}
              </div>
            </div>

            <div className="px-6 pt-4 flex items-start justify-between gap-2 text-xs" style={{ color: tokens.muted }}>
              <div className="flex items-start gap-2">
                <Info size={14} style={{ marginTop: 1 }} />
                {role === "admin"
                  ? "Click a needs-locum cell to set its time, pay, seats, and sharing. Use the + on a cell to open a second seat without losing the first."
                  : "Cells marked \u26A1 were shared with you specifically — usually an urgent, short-notice cover request."}
              </div>
              {role === "admin" && (
                <button
                  onClick={() => setAddingUnit((v) => !v)}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold shrink-0"
                  style={{ background: tokens.primaryTint, color: tokens.primary }}
                >
                  <Plus size={13} /> Add unit
                </button>
              )}
            </div>

            {addingUnit && (
              <div className="mx-6 mt-3 rounded-xl p-3 flex items-center gap-2 flex-wrap" style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}>
                <input
                  autoFocus
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="Unit name, e.g. Maternity"
                  className="rounded-lg px-3 py-1.5 text-sm"
                  style={{ border: `1px solid ${tokens.border}`, flex: "1 1 180px" }}
                />
                <select
                  value={newUnitSub}
                  onChange={(e) => setNewUnitSub(e.target.value)}
                  className="rounded-lg px-3 py-1.5 text-sm"
                  style={{ border: `1px solid ${tokens.border}` }}
                >
                  <option value="24h">24 hours</option>
                  <option value="9am–5pm">9am – 5pm</option>
                  <option value="10am–7pm">10am – 7pm</option>
                </select>
                <button onClick={addUnit} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: tokens.primary }}>
                  Add
                </button>
                <button onClick={() => setAddingUnit(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ color: tokens.muted }}>
                  Cancel
                </button>
              </div>
            )}

            <div className="p-6 overflow-x-auto">
              <table style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr>
                    <th style={{ position: "sticky", left: 0, background: tokens.surface, minWidth: "100px", textAlign: "left", padding: "8px", fontSize: "12px", color: tokens.muted }}>
                      Date
                    </th>
                    {columns.map((col, c) => (
                      <th key={col.key} style={{ minWidth: "128px", padding: "8px", textAlign: "left" }}>
                        <div className="flex items-start justify-between gap-1">
                          <div>
                            <div className="text-sm font-bold" style={{ color: tokens.ink }}>{col.label}</div>
                            <div className="text-xs font-normal" style={{ color: tokens.muted }}>{col.sub}</div>
                          </div>
                          {role === "admin" && (
                            <button
                              onClick={() => setRemovingUnit(c)}
                              title={`Remove ${col.label}`}
                              style={{ color: tokens.muted, marginTop: 2 }}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.map((row, r) => (
                    <tr key={dates[r]}>
                      <td style={{ position: "sticky", left: 0, background: tokens.surface, padding: "6px 8px", fontSize: "13px", fontWeight: 600, color: tokens.ink, whiteSpace: "nowrap", borderTop: `1px solid ${tokens.border}` }}>
                        {dates[r]}
                      </td>
                      {row.map((cell, c) => {
                        const isSelected = selection.has(keyOf(r, c));
                        const v = cellVisual(cell, r, c);
                        const isTargetedForYou = role === "doctor" && cell.kind === "locum" && cell.visibility === "targeted" && cell.targetDoctor === YOU;
                        return (
                          <td key={c} onMouseDown={() => startDrag(r, c)} onMouseEnter={() => enterDrag(r, c)} style={{ padding: "4px", borderTop: `1px solid ${tokens.border}` }}>
                            <div
                              className="rounded-lg flex items-center justify-center text-xs font-semibold relative"
                              style={{
                                background: v.bg,
                                border: `${isSelected ? "2px" : "1px"} solid ${isSelected ? tokens.selectRing : v.border}`,
                                color: v.color,
                                height: "48px",
                                cursor: v.cursor,
                                padding: "0 6px",
                                textAlign: "center",
                              }}
                            >
                              {isTargetedForYou && (
                                <span style={{ position: "absolute", top: 3, left: 4 }}>
                                  <Zap size={11} color={tokens.amber} fill={tokens.amber} />
                                </span>
                              )}
                              {role === "admin" && cell.kind === "locum" && cell.visibility === "targeted" && (
                                <span style={{ position: "absolute", top: 3, left: 4 }} title={`Shared only with ${cell.targetDoctor}`}>
                                  <Zap size={11} color={tokens.amber} fill={tokens.amber} />
                                </span>
                              )}
                              <span>{v.label}</span>
                              {role === "admin" && cell.kind === "locum" && (
                                <button
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => { e.stopPropagation(); bumpCapacity(r, c, 1); }}
                                  title="Add another seat to this slot"
                                  style={{
                                    position: "absolute",
                                    bottom: 2,
                                    right: 2,
                                    width: 16,
                                    height: 16,
                                    borderRadius: 999,
                                    background: tokens.ink,
                                    color: "white",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                  }}
                                >
                                  <Plus size={10} />
                                </button>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-6 pb-5 flex items-center gap-4 text-xs flex-wrap" style={{ color: tokens.muted }}>
              <div className="flex items-center gap-1.5">
                <span style={{ width: 12, height: 12, background: tokens.staffed, border: `1px solid ${tokens.border}`, display: "inline-block", borderRadius: 3 }} />
                {role === "admin" ? "Staffed" : "Regular shift (hidden)"}
              </div>
              <div className="flex items-center gap-1.5">
                <span style={{ width: 12, height: 12, background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}`, display: "inline-block", borderRadius: 3 }} />
                Needs locum
              </div>
              <div className="flex items-center gap-1.5">
                <span style={{ width: 12, height: 12, background: tokens.primaryTint, border: `1px solid ${tokens.primary}`, display: "inline-block", borderRadius: 3 }} />
                Filled / claimed by you
              </div>
              <div className="flex items-center gap-1.5">
                <Zap size={12} color={tokens.amber} fill={tokens.amber} /> Shared with one doctor only
              </div>
            </div>

            {selection.size > 1 && (
              <div className="sticky bottom-0 mx-6 mb-6 rounded-xl px-5 py-3 flex items-center justify-between" style={{ background: tokens.ink }}>
                <span className="text-sm font-semibold text-white">{selection.size} shifts selected</span>
                <div className="flex items-center gap-2">
                  <button onClick={cancelSelection} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white opacity-80">
                    <X size={14} /> Cancel
                  </button>
                  <button onClick={confirmBulk} className="flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white" style={{ background: role === "admin" ? tokens.amber : tokens.primary }}>
                    <Check size={14} /> {role === "admin" ? "Mark as needing locum" : "Confirm and claim shifts"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {editingCell && editCell && (
        <EditModal
          date={dates[editingCell.r]}
          unit={columns[editingCell.c].label}
          cell={editCell}
          onClose={() => setEditingCell(null)}
          onSave={(patch) => { updateCell(editingCell.r, editingCell.c, patch); setEditingCell(null); }}
        />
      )}

      {claimingCell && claimCellData && (
        <ClaimModal
          date={dates[claimingCell.r]}
          unit={columns[claimingCell.c].label}
          cell={claimCellData}
          onClose={() => setClaimingCell(null)}
          onClaim={() => claimCell(claimingCell.r, claimingCell.c)}
        />
      )}

      {removingUnit !== null && (
        <RemoveUnitModal
          unit={columns[removingUnit].label}
          activity={unitActivity(removingUnit)}
          onClose={() => setRemovingUnit(null)}
          onConfirm={() => removeUnit(removingUnit)}
        />
      )}
    </div>
  );
}

function RemoveUnitModal({ unit, activity, onClose, onConfirm }) {
  const hasActivity = activity.openCount > 0 || activity.claimedCount > 0;
  return (
    <ModalShell onClose={onClose}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}` }}>
        <div className="font-bold" style={{ color: tokens.ink }}>Remove {unit}?</div>
        <button onClick={onClose}><X size={18} color={tokens.muted} /></button>
      </div>
      <div className="p-5">
        {hasActivity ? (
          <div className="flex items-start gap-2 text-sm rounded-lg p-3" style={{ background: tokens.amberTint, color: tokens.amber }}>
            <AlertTriangle size={16} style={{ marginTop: 1, flexShrink: 0 }} />
            <span>
              This unit still has {activity.openCount > 0 && <>{activity.openCount} open {activity.openCount === 1 ? "slot" : "slots"}</>}
              {activity.openCount > 0 && activity.claimedCount > 0 && " and "}
              {activity.claimedCount > 0 && <>{activity.claimedCount} claimed {activity.claimedCount === 1 ? "shift" : "shifts"}</>}
              {" "}across the month. Removing it takes the whole column off the roster, including anything already picked up.
            </span>
          </div>
        ) : (
          <div className="text-sm" style={{ color: tokens.muted }}>
            This unit has no open or claimed shifts this month — it's safe to remove.
          </div>
        )}
      </div>
      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        <button onClick={onConfirm} className="rounded-lg px-4 py-2 text-sm font-semibold text-white flex items-center gap-1.5" style={{ background: "#B23B32" }}>
          <Trash2 size={14} /> Remove unit
        </button>
      </div>
    </ModalShell>
  );
}

function ModalShell({ children, onClose }) {
  return (
    <div className="fixed inset-0 flex items-center justify-center p-4" style={{ background: "rgba(10,14,12,0.45)", zIndex: 50 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="rounded-2xl w-full" style={{ maxWidth: "420px", background: tokens.surface }}>
        {children}
      </div>
    </div>
  );
}

function EditModal({ date, unit, cell, onClose, onSave }) {
  const [time, setTime] = useState(cell.time);
  const [pay, setPay] = useState(cell.pay);
  const [capacity, setCapacity] = useState(cell.capacity);
  const [shareTarget, setShareTarget] = useState(cell.targetDoctor || "");

  return (
    <ModalShell onClose={onClose}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}` }}>
        <div>
          <div className="text-xs" style={{ color: tokens.muted }}>{date}</div>
          <div className="font-bold" style={{ color: tokens.ink }}>{unit}</div>
        </div>
        <button onClick={onClose}><X size={18} color={tokens.muted} /></button>
      </div>

      <div className="p-5 flex flex-col gap-4">
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Time & duration</label>
          <input value={time} onChange={(e) => setTime(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }} />
        </div>
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Pay for this shift</label>
          <input value={pay} onChange={(e) => setPay(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }} />
        </div>
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Doctors needed for this slot</label>
          <div className="flex items-center gap-3 mt-1">
            <button onClick={() => setCapacity((n) => Math.max(1, n - 1))} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${tokens.border}` }}>
              <Minus size={14} />
            </button>
            <span className="font-semibold text-sm" style={{ color: tokens.ink }}>{capacity} {capacity === 1 ? "seat" : "seats"}</span>
            <button onClick={() => setCapacity((n) => n + 1)} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${tokens.border}` }}>
              <Plus size={14} />
            </button>
          </div>
          <div className="text-xs mt-1" style={{ color: tokens.muted }}>{cell.claims.length} already claimed — the rest stays open to others.</div>
        </div>
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Share urgently with one doctor only</label>
          <select value={shareTarget} onChange={(e) => setShareTarget(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }}>
            <option value="">Visible to whole eligible pool</option>
            {doctorPool.map((d) => (
              <option key={d} value={d}>{d} only</option>
            ))}
          </select>
        </div>
      </div>

      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        <button
          onClick={() => onSave({ time, pay, capacity, visibility: shareTarget ? "targeted" : "broadcast", targetDoctor: shareTarget || null })}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
          style={{ background: tokens.primary }}
        >
          Save slot
        </button>
      </div>
    </ModalShell>
  );
}

function ClaimModal({ date, unit, cell, onClose, onClaim }) {
  return (
    <ModalShell onClose={onClose}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}` }}>
        <div>
          <div className="text-xs" style={{ color: tokens.muted }}>{date}</div>
          <div className="font-bold" style={{ color: tokens.ink }}>{unit}</div>
        </div>
        <button onClick={onClose}><X size={18} color={tokens.muted} /></button>
      </div>
      <div className="p-5 flex flex-col gap-2">
        {cell.visibility === "targeted" && (
          <div className="flex items-center gap-1.5 text-xs font-semibold mb-1" style={{ color: tokens.amber }}>
            <Zap size={13} fill={tokens.amber} /> Shared with you for urgent cover
          </div>
        )}
        <div className="flex items-center justify-between text-sm">
          <span style={{ color: tokens.muted }}>Time</span>
          <span className="font-semibold" style={{ color: tokens.ink }}>{cell.time}</span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span style={{ color: tokens.muted }}>Pay</span>
          <span className="font-semibold" style={{ color: tokens.primary }}>{cell.pay}</span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span style={{ color: tokens.muted }}>Seats open</span>
          <span className="font-semibold" style={{ color: tokens.ink }}>{cell.capacity - cell.claims.length} of {cell.capacity}</span>
        </div>
      </div>
      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Not now</button>
        <button onClick={onClaim} className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: tokens.primary }}>Claim this shift</button>
      </div>
    </ModalShell>
  );
}
