import React, { useState, useRef, useEffect } from "react";
import { Stethoscope, ClipboardList, Check, X, Info } from "lucide-react";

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

const columns = [
  { key: "ipd", label: "IPD", sub: "24h" },
  { key: "floating", label: "Floating", sub: "24h" },
  { key: "opd1", label: "OPD 1", sub: "24h" },
  { key: "opd2", label: "OPD 2", sub: "9am–5pm" },
  { key: "opd3", label: "OPD 3", sub: "10am–7pm" },
  { key: "er", label: "ER", sub: "24h" },
];

// status: "staffed" | "open" | "claimed_you" | "claimed_other"
const initialRows = [
  { date: "Tue, Sep 1", cells: ["staffed", "staffed", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Wed, Sep 2", cells: ["staffed", "staffed", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Thu, Sep 3", cells: ["staffed", "open", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Fri, Sep 4", cells: ["staffed", "staffed", "staffed", "staffed", "staffed", "open"] },
  { date: "Sat, Sep 5", cells: ["staffed", "staffed", "staffed", "claimed_other", "staffed", "staffed"] },
  { date: "Sun, Sep 6", cells: ["staffed", "staffed", "staffed", "open", "staffed", "staffed"] },
  { date: "Mon, Sep 7", cells: ["staffed", "staffed", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Tue, Sep 8", cells: ["staffed", "staffed", "open", "staffed", "staffed", "staffed"] },
  { date: "Wed, Sep 9", cells: ["open", "staffed", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Thu, Sep 10", cells: ["staffed", "open", "staffed", "open", "staffed", "open"] },
  { date: "Fri, Sep 11", cells: ["staffed", "staffed", "staffed", "staffed", "staffed", "staffed"] },
  { date: "Sat, Sep 12", cells: ["staffed", "open", "staffed", "open", "staffed", "staffed"] },
  { date: "Sun, Sep 13", cells: ["staffed", "staffed", "open", "staffed", "staffed", "staffed"] },
  { date: "Mon, Sep 14", cells: ["staffed", "staffed", "staffed", "staffed", "open", "staffed"] },
];

function keyOf(r, c) {
  return `${r}-${c}`;
}

function GridScheduler({ role }) {
  const [grid, setGrid] = useState(initialRows);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState(new Set());

  useEffect(() => {
    const up = () => setDragging(false);
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  function eligible(status) {
    if (role === "admin") return status === "staffed" || status === "open";
    return status === "open";
  }

  function startDrag(r, c) {
    const status = grid[r].cells[c];
    if (!eligible(status)) return;
    setDragging(true);
    setSelection(new Set([keyOf(r, c)]));
  }

  function enterDrag(r, c) {
    if (!dragging) return;
    const status = grid[r].cells[c];
    if (!eligible(status)) return;
    setSelection((prev) => new Set(prev).add(keyOf(r, c)));
  }

  function cancelSelection() {
    setSelection(new Set());
  }

  function confirmSelection() {
    setGrid((prev) =>
      prev.map((row, r) => ({
        ...row,
        cells: row.cells.map((status, c) => {
          if (!selection.has(keyOf(r, c))) return status;
          return role === "admin" ? "open" : "claimed_you";
        }),
      }))
    );
    setSelection(new Set());
  }

  function cellStyle(status, isSelected) {
    let bg = tokens.staffed;
    let border = tokens.border;
    let color = tokens.staffedText;
    let cursor = "default";

    if (status === "open") {
      bg = tokens.amberTint;
      border = tokens.amberBorder;
      color = tokens.amber;
      cursor = "pointer";
    }
    if (status === "claimed_you") {
      bg = tokens.primaryTint;
      border = tokens.primary;
      color = tokens.primary;
    }
    if (status === "claimed_other") {
      bg = "#F0F1F0";
      border = tokens.border;
      color = tokens.muted;
    }
    if (status === "staffed" && role === "admin") {
      cursor = "pointer";
    }

    if (isSelected) {
      border = tokens.selectRing;
    }

    return { bg, border, color, cursor, ring: isSelected };
  }

  function cellLabel(status, r, c) {
    if (status === "open") return "Needs locum";
    if (status === "claimed_you") return "You";
    if (status === "claimed_other") return role === "admin" ? "Dr. Bankole" : "Taken";
    if (status === "staffed") return role === "admin" ? ["FA", "TB", "CO", "AA", "IN", "KE"][(r + c) % 6] : "";
    return "";
  }

  return (
    <div
      className="rounded-2xl overflow-hidden shadow-lg"
      style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
    >
      <div
        className="px-6 py-4 flex items-center justify-between"
        style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}
      >
        <div className="text-white font-bold">September 2026 · Locum roster</div>
        <div className="text-xs text-white opacity-80">
          {role === "admin" ? "Click and drag to mark units needing cover" : "Click and drag to select shifts, then confirm"}
        </div>
      </div>

      <div className="px-6 pt-4 flex items-start gap-2 text-xs" style={{ color: tokens.muted }}>
        <Info size={14} style={{ marginTop: 1 }} />
        {role === "admin"
          ? "Staffed cells show who's rostered. Drag across any cells to flip them to \u201cneeds locum\u201d in one go."
          : "Regular staff cells are hidden. Only shifts marked \u201cneeds locum\u201d are visible and selectable — drag across several to claim them together."}
      </div>

      <div className="p-6 overflow-x-auto">
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th
                style={{
                  position: "sticky",
                  left: 0,
                  background: tokens.surface,
                  minWidth: "100px",
                  textAlign: "left",
                  padding: "8px",
                  fontSize: "12px",
                  color: tokens.muted,
                }}
              >
                Date
              </th>
              {columns.map((col) => (
                <th key={col.key} style={{ minWidth: "120px", padding: "8px", textAlign: "left" }}>
                  <div className="text-sm font-bold" style={{ color: tokens.ink }}>{col.label}</div>
                  <div className="text-xs font-normal" style={{ color: tokens.muted }}>{col.sub}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, r) => (
              <tr key={row.date}>
                <td
                  style={{
                    position: "sticky",
                    left: 0,
                    background: tokens.surface,
                    padding: "6px 8px",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: tokens.ink,
                    whiteSpace: "nowrap",
                    borderTop: `1px solid ${tokens.border}`,
                  }}
                >
                  {row.date}
                </td>
                {row.cells.map((status, c) => {
                  const isSelected = selection.has(keyOf(r, c));
                  const s = cellStyle(status, isSelected);
                  const hideLabel = role === "doctor" && status === "staffed";
                  return (
                    <td
                      key={c}
                      onMouseDown={() => startDrag(r, c)}
                      onMouseEnter={() => enterDrag(r, c)}
                      style={{ padding: "4px", borderTop: `1px solid ${tokens.border}` }}
                    >
                      <div
                        className="rounded-lg flex items-center justify-center text-xs font-semibold"
                        style={{
                          background: hideLabel ? tokens.staffed : s.bg,
                          border: `${s.ring ? "2px" : "1px"} solid ${s.ring ? s.border : (hideLabel ? tokens.border : s.border)}`,
                          color: s.color,
                          height: "44px",
                          cursor: s.cursor,
                        }}
                      >
                        {hideLabel ? "" : cellLabel(status, r, c)}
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
          <span className="rounded" style={{ width: 12, height: 12, background: tokens.staffed, border: `1px solid ${tokens.border}`, display: "inline-block" }} />
          {role === "admin" ? "Staffed" : "Regular shift (hidden)"}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded" style={{ width: 12, height: 12, background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}`, display: "inline-block" }} />
          Needs locum
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded" style={{ width: 12, height: 12, background: tokens.primaryTint, border: `1px solid ${tokens.primary}`, display: "inline-block" }} />
          Claimed by you
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded" style={{ width: 12, height: 12, background: "#F0F1F0", border: `1px solid ${tokens.border}`, display: "inline-block" }} />
          Taken by another doctor
        </div>
      </div>

      {selection.size > 0 && (
        <div
          className="sticky bottom-0 mx-6 mb-6 rounded-xl px-5 py-3 flex items-center justify-between"
          style={{ background: tokens.ink }}
        >
          <span className="text-sm font-semibold text-white">
            {selection.size} {selection.size === 1 ? "shift" : "shifts"} selected
          </span>
          <div className="flex items-center gap-2">
            <button onClick={cancelSelection} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white opacity-80">
              <X size={14} /> Cancel
            </button>
            <button
              onClick={confirmSelection}
              className="flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
              style={{ background: role === "admin" ? tokens.amber : tokens.primary }}
            >
              <Check size={14} />
              {role === "admin" ? "Mark as needing locum" : "Confirm and claim shifts"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LocumGridMockup() {
  const [role, setRole] = useState("doctor");

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="max-w-6xl mx-auto">
        <div className="mb-8 text-center">
          <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
          <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>
            The whole roster, one view — drag to select instead of tapping one shift at a time
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 mb-10">
          {[
            ["doctor", "Doctor view", Stethoscope],
            ["admin", "Admin view", ClipboardList],
          ].map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setRole(key)}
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

        <GridScheduler role={role} />
      </div>
    </div>
  );
}
