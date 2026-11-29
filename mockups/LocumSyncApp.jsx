import React, { useState, useRef, useEffect } from "react";
import {
  Stethoscope,
  ClipboardList,
  Wallet,
  Monitor,
  UserPlus,
  GraduationCap,
  Building2,
  BadgeCheck,
  Check,
  X,
  ChevronDown,
  Plus,
  Minus,
  Zap,
  Info,
  Trash2,
  AlertTriangle,
  QrCode,
  Smartphone,
  Keyboard,
  LogIn,
  LogOut,
  Clock,
  ShieldOff,
  ShieldCheck,
  CalendarDays,
} from "lucide-react";

/* ============================== DESIGN TOKENS ============================== */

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
  danger: "#B23B32",
};

const Font = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
    * { font-family: 'Manrope', sans-serif; box-sizing: border-box; }
  `}</style>
);

/* ============================== SHARED DATA ============================== */

const PROFESSIONS = [
  { value: "medical_officer", label: "Medical Officer (General)", body: "MDCN", roster: "medical_officers" },
  { value: "pediatrician", label: "Pediatrician", body: "MDCN", roster: "pediatrics" },
  { value: "cardiologist", label: "Cardiologist", body: "MDCN", roster: "medical_officers" },
  { value: "obgyn", label: "Obstetrician / Gynaecologist", body: "MDCN", roster: "medical_officers" },
  { value: "surgeon", label: "General Surgeon", body: "MDCN", roster: "medical_officers" },
  { value: "nurse", label: "Nurse / Midwife", body: "NMCN", roster: "nursing" },
  { value: "lab_scientist", label: "Medical Lab Scientist", body: "MLSCN", roster: "pharmacy" },
  { value: "pharmacist", label: "Pharmacist", body: "PCN", roster: "pharmacy" },
  { value: "radiographer", label: "Radiographer", body: "RRBN", roster: "pharmacy" },
  { value: "other", label: "Other (specify)", body: "registration body", roster: "medical_officers" },
];

const DATES = ["Mon, Sep 7", "Tue, Sep 8", "Wed, Sep 9", "Thu, Sep 10", "Fri, Sep 11", "Sat, Sep 12", "Sun, Sep 13"];

const ROSTER_DEFS = {
  medical_officers: {
    label: "Medical Officers",
    columns: [
      { key: "ipd", label: "IPD", sub: "24h", defTime: "8am – 8am", defPay: "₦30,000" },
      { key: "floating", label: "Floating", sub: "24h", defTime: "8am – 8am", defPay: "₦28,000" },
      { key: "opd1", label: "OPD 1", sub: "24h", defTime: "8am – 8am", defPay: "₦25,000" },
      { key: "er", label: "ER", sub: "24h", defTime: "8am – 8am", defPay: "₦35,000" },
    ],
    seed: (cols) => ({
      "0-1": "open",
      "1-2": "open",
      "2-0": "open",
      "3-3": "open",
      "4-2": ["locum", { claims: [{ name: "Dr. Bankole", isYou: false }] }],
    }),
  },
  pediatrics: {
    label: "Pediatrics",
    columns: [
      { key: "peds_ward", label: "Peds Ward", sub: "24h", defTime: "8am – 8am", defPay: "₦27,000" },
      { key: "peds_opd", label: "Peds OPD", sub: "9am–5pm", defTime: "9am – 5pm", defPay: "₦20,000" },
      { key: "nicu", label: "NICU", sub: "24h", defTime: "8am – 8am", defPay: "₦32,000" },
    ],
    seed: () => ({ "1-1": "open", "3-2": "open", "5-0": "open" }),
  },
  nursing: {
    label: "Nursing",
    columns: [
      { key: "ward_a", label: "Ward A", sub: "12h", defTime: "8am – 8pm", defPay: "₦14,000" },
      { key: "ward_b", label: "Ward B", sub: "12h", defTime: "8pm – 8am", defPay: "₦15,000" },
      { key: "icu", label: "ICU", sub: "12h", defTime: "8am – 8pm", defPay: "₦18,000" },
    ],
    seed: () => ({ "0-2": "open", "2-1": "open", "4-0": "open", "6-2": "open" }),
  },
  pharmacy: {
    label: "Pharmacy & Lab",
    columns: [
      { key: "dispensary", label: "Dispensary", sub: "12h", defTime: "8am – 8pm", defPay: "₦13,000" },
      { key: "inpatient_pharm", label: "Inpatient Pharmacy", sub: "12h", defTime: "8pm – 8am", defPay: "₦14,000" },
    ],
    seed: () => ({ "1-0": "open", "3-1": "open" }),
  },
};

const YOU = "You";

const MOCK_EXISTING_USERS = [
  { name: "Dr. Ngozi Umeh", profession: "pharmacist", professionLabel: "Pharmacist", bank: "UBA · 2011239987" },
  { name: "Nurse Amaka Chukwu", profession: "nurse", professionLabel: "Nurse / Midwife", bank: "GTBank · 0145522310" },
  { name: "Dr. Segun Okafor", profession: "pediatrician", professionLabel: "Pediatrician", bank: "Access · 0067712245" },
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

function buildRosterState(key) {
  const def = ROSTER_DEFS[key];
  const grid = DATES.map(() => def.columns.map(() => staffedCell()));
  const seed = def.seed(def.columns);
  Object.entries(seed).forEach(([k, val]) => {
    const [r, c] = k.split("-").map(Number);
    if (val === "open") grid[r][c] = locumCell(def.columns[c]);
    else if (Array.isArray(val)) grid[r][c] = locumCell(def.columns[c], val[1]);
  });
  return {
    columns: def.columns,
    grid,
    joinRequests: [],
    active: [
      { name: "Dr. Bankole", status: "active" },
      { name: "Dr. Obi", status: "active" },
    ],
  };
}

function payToNumber(pay) {
  return Number(String(pay).replace(/[^\d]/g, "")) || 0;
}
function numberToPay(n) {
  return `₦${n.toLocaleString()}`;
}
function keyOf(r, c) {
  return `${r}-${c}`;
}

const GRACE_MINUTES = 15;

function parseStartTime(timeStr) {
  const first = String(timeStr).split(/[–-]/)[0].trim();
  const m = first.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!m) return { hour: 8, minute: 0 };
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const period = m[3].toLowerCase();
  if (period === "pm" && hour !== 12) hour += 12;
  if (period === "am" && hour === 12) hour = 0;
  return { hour, minute };
}
function withTime(base, hour, minute) {
  const d = new Date(base);
  d.setHours(hour, minute, 0, 0);
  return d;
}
function attendanceStatus(cell, claim, now) {
  if (claim.signedOut) return { label: "Shift complete", tone: "confirmed" };
  if (claim.signedIn) return claim.arrivedLate ? { label: "On duty · arrived late", tone: "danger" } : { label: "On duty · on time", tone: "filled" };
  const { hour, minute } = parseStartTime(cell.time);
  const scheduledStart = withTime(now, hour, minute);
  const graceEnd = new Date(scheduledStart.getTime() + GRACE_MINUTES * 60000);
  if (now < scheduledStart) return { label: "Upcoming", tone: "muted" };
  if (now < graceEnd) return { label: "Start time passed · grace period", tone: "pending" };
  return { label: "Not arrived · overdue", tone: "danger" };
}

/* ============================== SMALL UI PRIMITIVES ============================== */

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: "10px",
  border: `1px solid ${tokens.border}`,
  fontSize: "14px",
  color: tokens.ink,
  background: tokens.surface,
};
function TextInput(props) {
  return <input {...props} style={inputStyle} />;
}
function Select({ value, onChange, options, placeholder }) {
  return (
    <div style={{ position: "relative" }}>
      <select value={value} onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, appearance: "none", cursor: "pointer" }}>
        <option value="" disabled>{placeholder}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      <ChevronDown size={16} color={tokens.muted} style={{ position: "absolute", right: 12, top: 12, pointerEvents: "none" }} />
    </div>
  );
}
function Field({ label, hint, children }) {
  return (
    <div className="mb-5">
      <label className="text-sm font-semibold block mb-1.5" style={{ color: tokens.ink }}>{label}</label>
      {children}
      {hint && <div className="text-xs mt-1" style={{ color: tokens.muted }}>{hint}</div>}
    </div>
  );
}
function YesNo({ value, onChange, yesLabel = "Yes", noLabel = "No" }) {
  return (
    <div className="flex gap-2">
      {[[true, yesLabel], [false, noLabel]].map(([val, label]) => (
        <button
          key={label}
          type="button"
          onClick={() => onChange(val)}
          className="flex-1 rounded-xl py-2.5 text-sm font-semibold flex items-center justify-center gap-1.5"
          style={{
            background: value === val ? tokens.primaryTint : tokens.surface,
            color: value === val ? tokens.primary : tokens.muted,
            border: `1px solid ${value === val ? tokens.primary : tokens.border}`,
          }}
        >
          {value === val && <Check size={14} />}
          {label}
        </button>
      ))}
    </div>
  );
}
function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <div className="mb-8">
      <div className="flex items-center gap-2 mb-1">
        <Icon size={16} color={tokens.primary} />
        <div className="font-bold text-sm" style={{ color: tokens.ink }}>{title}</div>
      </div>
      {subtitle && <div className="text-xs mb-4" style={{ color: tokens.muted }}>{subtitle}</div>}
      {children}
    </div>
  );
}
function Pill({ children, tone = "muted" }) {
  const tones = {
    muted: { bg: "#F0F1F0", fg: tokens.muted },
    open: { bg: tokens.amberTint, fg: tokens.amber },
    filled: { bg: tokens.primaryTint, fg: tokens.primary },
    pending: { bg: tokens.amberTint, fg: tokens.amber },
    confirmed: { bg: tokens.primaryTint, fg: tokens.primary },
    paid: { bg: "#E5EEFB", fg: "#2A5FA0" },
    danger: { bg: "#F8E9E7", fg: tokens.danger },
  };
  const t = tones[tone] || tones.muted;
  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-semibold" style={{ background: t.bg, color: t.fg }}>
      {children}
    </span>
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
function NavButton({ active, onClick, icon: Icon, label }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 px-4 py-2 rounded-full font-semibold text-sm"
      style={{
        background: active ? tokens.primary : tokens.surface,
        color: active ? "white" : tokens.muted,
        border: `1px solid ${active ? tokens.primary : tokens.border}`,
      }}
    >
      <Icon size={16} /> {label}
    </button>
  );
}

/* ============================== JOIN GATE (new vs returning) ============================== */

function JoinGate({ onSubmit }) {
  const [mode, setMode] = useState("new"); // "new" | "returning"

  return (
    <div className="max-w-lg mx-auto">
      <div className="text-center mb-6">
        <div className="w-11 h-11 rounded-2xl mx-auto mb-3 flex items-center justify-center" style={{ background: tokens.primary }}>
          <UserPlus size={20} color="white" />
        </div>
        <div className="text-sm font-semibold" style={{ color: tokens.primary }}>locum.app/join/onehealth-x7q2</div>
        <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>One Health Medical Centre wants to add you</div>
      </div>

      <div className="flex gap-2 mb-6 justify-center">
        <button
          onClick={() => setMode("new")}
          className="px-4 py-2 rounded-full text-sm font-semibold"
          style={{ background: mode === "new" ? tokens.primary : tokens.surface, color: mode === "new" ? "white" : tokens.muted, border: `1px solid ${mode === "new" ? tokens.primary : tokens.border}` }}
        >
          I'm new here
        </button>
        <button
          onClick={() => setMode("returning")}
          className="px-4 py-2 rounded-full text-sm font-semibold"
          style={{ background: mode === "returning" ? tokens.primary : tokens.surface, color: mode === "returning" ? "white" : tokens.muted, border: `1px solid ${mode === "returning" ? tokens.primary : tokens.border}` }}
        >
          I already have a profile
        </button>
      </div>

      {mode === "new" ? <Onboarding onSubmit={onSubmit} isNew /> : <ReturningUserAccept onAccept={onSubmit} />}
    </div>
  );
}

function ReturningUserAccept({ onAccept }) {
  const [selected, setSelected] = useState(null);

  if (!selected) {
    return (
      <div className="rounded-2xl p-6" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        <div className="text-sm mb-4" style={{ color: tokens.muted }}>
          Since you're already on Locum Sync from another hospital, there's no form to fill — just confirm which profile is yours.
        </div>
        <div className="flex flex-col gap-2">
          {MOCK_EXISTING_USERS.map((u) => (
            <button
              key={u.name}
              onClick={() => setSelected(u)}
              className="flex items-center justify-between rounded-xl p-3 text-left"
              style={{ border: `1px solid ${tokens.border}` }}
            >
              <div>
                <div className="text-sm font-semibold" style={{ color: tokens.ink }}>{u.name}</div>
                <div className="text-xs" style={{ color: tokens.muted }}>{u.professionLabel} · already on Locum Sync</div>
              </div>
              <ChevronDown size={16} color={tokens.muted} style={{ transform: "rotate(-90deg)" }} />
            </button>
          ))}
        </div>
      </div>
    );
  }

  const rosterKey = (PROFESSIONS.find((p) => p.value === selected.profession) || {}).roster || "medical_officers";
  const rosterLabel = ROSTER_DEFS[rosterKey].label;

  return (
    <div className="rounded-2xl p-6" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: tokens.primaryTint }}>
          <Stethoscope size={16} color={tokens.primary} />
        </div>
        <div>
          <div className="font-bold" style={{ color: tokens.ink }}>{selected.name}</div>
          <div className="text-xs" style={{ color: tokens.muted }}>{selected.professionLabel}</div>
        </div>
      </div>
      <div className="text-sm rounded-xl p-4 mb-5" style={{ background: tokens.amberTint, color: tokens.amber }}>
        Your profile, training details, and payment info carry straight over — One Health will only add you to their <strong>{rosterLabel}</strong> roster.
      </div>
      <div className="flex gap-2">
        <button onClick={() => setSelected(null)} className="flex-1 rounded-xl py-2.5 text-sm font-semibold" style={{ border: `1px solid ${tokens.border}`, color: tokens.muted }}>
          Not me
        </button>
        <button
          onClick={() => onAccept({ name: selected.name, profession: selected.profession, professionLabel: selected.professionLabel, rosterKey, bank: selected.bank })}
          className="flex-1 rounded-xl py-2.5 text-sm font-semibold text-white"
          style={{ background: tokens.primary }}
        >
          Accept invite
        </button>
      </div>
    </div>
  );
}

/* ============================== ONBOARDING ============================== */

function Onboarding({ onSubmit }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [profession, setProfession] = useState("");
  const [otherProfession, setOtherProfession] = useState("");
  const [gradYear, setGradYear] = useState("");
  const [school, setSchool] = useState("");
  const [housejobYear, setHousejobYear] = useState("");
  const [housejobPlace, setHousejobPlace] = useState("");
  const [didNysc, setDidNysc] = useState(null);
  const [nyscYear, setNyscYear] = useState("");
  const [nyscPlace, setNyscPlace] = useState("");
  const [currentlyWorking, setCurrentlyWorking] = useState(null);
  const [currentWorkplace, setCurrentWorkplace] = useState("");
  const [fullReg, setFullReg] = useState(null);
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseYear, setLicenseYear] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");

  const selectedProfession = PROFESSIONS.find((p) => p.value === profession);
  const regBody = selectedProfession ? selectedProfession.body : "registration body";
  const canSubmit = name && profession && (profession !== "other" || otherProfession);

  return (
    <>
      <div className="text-center mb-2 text-sm" style={{ color: tokens.muted }}>
        No profile on Locum Sync yet — fill this in once, it carries to every hospital you join after.
      </div>
      <div className="rounded-2xl p-6 mt-4" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        <Section icon={Stethoscope} title="Basic details">
          <Field label="Full name"><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Folasade Adeyemi" /></Field>
          <Field label="Email address"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
          <Field label="Phone number"><TextInput type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="080X XXX XXXX" /></Field>
          <Field label="Profession" hint="This decides which hospital roster you'll be routed into.">
            <Select value={profession} onChange={setProfession} options={PROFESSIONS} placeholder="Select your profession" />
          </Field>
          {profession === "other" && (
            <Field label="Please specify"><TextInput value={otherProfession} onChange={(e) => setOtherProfession(e.target.value)} placeholder="e.g. Physiotherapist" /></Field>
          )}
        </Section>

        <Section icon={GraduationCap} title="Training background" subtitle="School, housejob/internship, and NYSC">
          <Field label="Where did you school?"><TextInput value={school} onChange={(e) => setSchool(e.target.value)} placeholder="e.g. University of Ibadan" /></Field>
          <Field label="Year of graduation"><TextInput value={gradYear} onChange={(e) => setGradYear(e.target.value)} placeholder="e.g. 2019" inputMode="numeric" /></Field>
          <Field label="Year you finished housejob/internship"><TextInput value={housejobYear} onChange={(e) => setHousejobYear(e.target.value)} placeholder="e.g. 2020" inputMode="numeric" /></Field>
          <Field label="Where you did housejob/internship"><TextInput value={housejobPlace} onChange={(e) => setHousejobPlace(e.target.value)} placeholder="e.g. LUTH, Lagos" /></Field>
          <Field label="Have you done your NYSC?"><YesNo value={didNysc} onChange={setDidNysc} /></Field>
          {didNysc === true && (
            <>
              <Field label="Year you finished NYSC"><TextInput value={nyscYear} onChange={(e) => setNyscYear(e.target.value)} placeholder="e.g. 2021" inputMode="numeric" /></Field>
              <Field label="Where you served"><TextInput value={nyscPlace} onChange={(e) => setNyscPlace(e.target.value)} placeholder="e.g. General Hospital, Minna" /></Field>
            </>
          )}
        </Section>

        <Section icon={Building2} title="Current practice">
          <Field label="Are you currently working somewhere?"><YesNo value={currentlyWorking} onChange={setCurrentlyWorking} /></Field>
          {currentlyWorking === true && (
            <Field label="Where do you currently work?"><TextInput value={currentWorkplace} onChange={(e) => setCurrentWorkplace(e.target.value)} placeholder="e.g. Reddington Hospital" /></Field>
          )}
        </Section>

        <Section icon={BadgeCheck} title="Registration & license">
          <Field label={`Do you have full registration with ${regBody}?`}><YesNo value={fullReg} onChange={setFullReg} /></Field>
          {fullReg === true && (
            <>
              <Field label="License number"><TextInput value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder={`e.g. ${regBody}-88213`} /></Field>
              <Field label="License valid through"><TextInput value={licenseYear} onChange={(e) => setLicenseYear(e.target.value)} placeholder="e.g. 2027" inputMode="numeric" /></Field>
            </>
          )}
        </Section>

        <Section icon={Wallet} title="Payment details" subtitle="So finance can pay you after a shift, and confirm it was you">
          <Field label="Bank name"><TextInput value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. GTBank" /></Field>
          <Field label="Account number"><TextInput value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="e.g. 0123456789" inputMode="numeric" /></Field>
        </Section>

        <button
          disabled={!canSubmit}
          onClick={() =>
            onSubmit({
              name: name || "New Staff",
              profession,
              professionLabel: selectedProfession ? (profession === "other" ? otherProfession : selectedProfession.label) : otherProfession,
              rosterKey: selectedProfession ? selectedProfession.roster : "medical_officers",
              bank: bankName && accountNumber ? `${bankName} · ${accountNumber}` : "Not yet provided",
            })
          }
          className="w-full rounded-xl py-3 font-semibold text-white flex items-center justify-center gap-2"
          style={{ background: canSubmit ? tokens.primary : tokens.staffedText }}
        >
          Create profile
        </button>
        <div className="text-xs text-center mt-3" style={{ color: tokens.muted }}>
          One Health will review your request before you can see their rosters.
        </div>
      </div>
    </>
  );
}

/* ============================== ROSTER BOARD (shared by staff + admin) ============================== */

function RosterBoard({ rosterKey, rosters, setRosters, role, viewerName, onSyncTargetAvailable }) {
  const roster = rosters[rosterKey];
  const { columns, grid } = roster;

  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState(new Set());
  const [editingCell, setEditingCell] = useState(null);
  const [claimingCell, setClaimingCell] = useState(null);
  const [addingUnit, setAddingUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState("");
  const [newUnitSub, setNewUnitSub] = useState("24h");
  const [removingUnit, setRemovingUnit] = useState(null);

  function updateRoster(updater) {
    setRosters((prev) => ({ ...prev, [rosterKey]: updater(prev[rosterKey]) }));
  }
  function setGrid(updater) {
    updateRoster((r) => ({ ...r, grid: typeof updater === "function" ? updater(r.grid) : updater }));
  }
  function setColumns(updater) {
    updateRoster((r) => ({ ...r, columns: typeof updater === "function" ? updater(r.columns) : updater }));
  }

  useEffect(() => {
    const up = () => handleMouseUp();
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
    // eslint-disable-next-line
  }, [dragging, selection, role, grid]);

  function eligible(cell) {
    if (role === "admin") return true;
    if (cell.kind !== "locum") return false;
    if (cell.visibility === "targeted" && cell.targetDoctor !== viewerName) return false;
    if (cell.claims.length >= cell.capacity) return false;
    if (cell.claims.some((c) => c.isYou)) return false;
    return true;
  }

  function startDrag(r, c) {
    const cell = grid[r][c];
    if (!eligible(cell)) return;
    setDragging(true);
    setSelection(new Set([keyOf(r, c)]));
  }
  function enterDrag(r, c) {
    if (!dragging) return;
    const cell = grid[r][c];
    if (!eligible(cell)) return;
    setSelection((prev) => new Set(prev).add(keyOf(r, c)));
  }
  function handleMouseUp() {
    setDragging((was) => {
      if (!was) return false;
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
        return sel;
      });
      return false;
    });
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
          next[r][c] = { ...cell, claims: [...cell.claims, { name: viewerName, isYou: true }] };
        }
      });
      return next;
    });
    setSelection(new Set());
  }
  function addUnit() {
    if (!newUnitName.trim()) return;
    const col = { key: newUnitName.toLowerCase().replace(/\s+/g, "-"), label: newUnitName.trim(), sub: newUnitSub, defTime: newUnitSub === "24h" ? "8am – 8am" : newUnitSub, defPay: "₦20,000" };
    setColumns((prev) => [...prev, col]);
    setGrid((prev) => prev.map((row) => [...row, staffedCell()]));
    setNewUnitName("");
    setAddingUnit(false);
  }
  function unitActivity(c) {
    let openCount = 0, claimedCount = 0;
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
      next[r][c] = { ...cell, capacity: Math.max(1, cell.capacity + delta) };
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
    updateCell(r, c, { claims: [...grid[r][c].claims, { name: viewerName, isYou: true }] });
    setClaimingCell(null);
  }

  const editCell = editingCell ? grid[editingCell.r][editingCell.c] : null;
  const claimCellData = claimingCell ? grid[claimingCell.r][claimingCell.c] : null;
  const activeDoctors = roster.active.map((d) => d.name);

  function cellVisual(cell, r, c) {
    const hideForDoctor = role === "doctor" && (cell.kind === "staffed" || (cell.kind === "locum" && cell.visibility === "targeted" && cell.targetDoctor !== viewerName));
    if (hideForDoctor) return { bg: tokens.staffed, border: tokens.border, color: tokens.staffedText, cursor: "default", label: "" };
    if (cell.kind === "staffed") {
      return { bg: tokens.staffed, border: tokens.border, color: tokens.staffedText, cursor: role === "admin" ? "pointer" : "default", label: role === "admin" ? ["FA", "TB", "CO", "AA"][(r + c) % 4] : "" };
    }
    const full = cell.claims.length >= cell.capacity;
    const youIn = cell.claims.some((cl) => cl.isYou);
    let bg = tokens.amberTint, border = tokens.amberBorder, color = tokens.amber;
    if (full) { bg = tokens.primaryTint; border = tokens.primary; color = tokens.primary; }
    let label = cell.capacity > 1 ? `Needs cover (${cell.claims.length}/${cell.capacity})` : full ? "Filled" : "Needs cover";
    if (youIn) label = cell.capacity > 1 ? `You + ${cell.claims.length - 1} more` : "You";
    return { bg, border, color, cursor: full && role === "doctor" && !youIn ? "default" : "pointer", label };
  }

  return (
    <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
      <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
        <div className="text-white font-bold">{roster.label} · This week</div>
        <div className="text-xs text-white opacity-80">{role === "admin" ? "Click to edit, drag to bulk-mark" : "Click a shift for details, or drag to select several"}</div>
      </div>

      <div className="px-6 pt-4 flex items-start justify-between gap-2 text-xs" style={{ color: tokens.muted }}>
        <div className="flex items-start gap-2">
          <Info size={14} style={{ marginTop: 1 }} />
          {role === "admin"
            ? "Click a needs-cover cell to set time, pay, seats, and sharing. Use the + on a cell to open a second seat."
            : "Cells marked \u26A1 were shared with you specifically for urgent cover."}
        </div>
        {role === "admin" && (
          <button onClick={() => setAddingUnit((v) => !v)} className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold shrink-0" style={{ background: tokens.primaryTint, color: tokens.primary }}>
            <Plus size={13} /> Add unit
          </button>
        )}
      </div>

      {addingUnit && (
        <div className="mx-6 mt-3 rounded-xl p-3 flex items-center gap-2 flex-wrap" style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}>
          <input autoFocus value={newUnitName} onChange={(e) => setNewUnitName(e.target.value)} placeholder="Unit name" className="rounded-lg px-3 py-1.5 text-sm" style={{ border: `1px solid ${tokens.border}`, flex: "1 1 160px" }} />
          <select value={newUnitSub} onChange={(e) => setNewUnitSub(e.target.value)} className="rounded-lg px-3 py-1.5 text-sm" style={{ border: `1px solid ${tokens.border}` }}>
            <option value="24h">24 hours</option>
            <option value="12h">12 hours</option>
            <option value="9am–5pm">9am – 5pm</option>
          </select>
          <button onClick={addUnit} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: tokens.primary }}>Add</button>
          <button onClick={() => setAddingUnit(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        </div>
      )}

      <div className="p-6 overflow-x-auto">
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th style={{ position: "sticky", left: 0, background: tokens.surface, minWidth: "100px", textAlign: "left", padding: "8px", fontSize: "12px", color: tokens.muted }}>Date</th>
              {columns.map((col, c) => (
                <th key={col.key} style={{ minWidth: "130px", padding: "8px", textAlign: "left" }}>
                  <div className="flex items-start justify-between gap-1">
                    <div>
                      <div className="text-sm font-bold" style={{ color: tokens.ink }}>{col.label}</div>
                      <div className="text-xs font-normal" style={{ color: tokens.muted }}>{col.sub}</div>
                    </div>
                    {role === "admin" && (
                      <button onClick={() => setRemovingUnit(c)} title={`Remove ${col.label}`} style={{ color: tokens.muted, marginTop: 2 }}>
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
              <tr key={DATES[r]}>
                <td style={{ position: "sticky", left: 0, background: tokens.surface, padding: "6px 8px", fontSize: "13px", fontWeight: 600, color: tokens.ink, whiteSpace: "nowrap", borderTop: `1px solid ${tokens.border}` }}>{DATES[r]}</td>
                {row.map((cell, c) => {
                  const isSelected = selection.has(keyOf(r, c));
                  const v = cellVisual(cell, r, c);
                  const isTargetedForYou = role === "doctor" && cell.kind === "locum" && cell.visibility === "targeted" && cell.targetDoctor === viewerName;
                  return (
                    <td key={c} onMouseDown={() => startDrag(r, c)} onMouseEnter={() => enterDrag(r, c)} style={{ padding: "4px", borderTop: `1px solid ${tokens.border}` }}>
                      <div className="rounded-lg flex items-center justify-center text-xs font-semibold relative" style={{ background: v.bg, border: `${isSelected ? "2px" : "1px"} solid ${isSelected ? tokens.selectRing : v.border}`, color: v.color, height: "48px", cursor: v.cursor, padding: "0 6px", textAlign: "center" }}>
                        {(isTargetedForYou || (role === "admin" && cell.kind === "locum" && cell.visibility === "targeted")) && (
                          <span style={{ position: "absolute", top: 3, left: 4 }} title={role === "admin" ? `Shared only with ${cell.targetDoctor}` : undefined}>
                            <Zap size={11} color={tokens.amber} fill={tokens.amber} />
                          </span>
                        )}
                        <span>{v.label}</span>
                        {role === "admin" && cell.kind === "locum" && (
                          <button onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); bumpCapacity(r, c, 1); }} title="Add another seat" style={{ position: "absolute", bottom: 2, right: 2, width: 16, height: 16, borderRadius: 999, background: tokens.ink, color: "white", display: "flex", alignItems: "center", justifyContent: "center" }}>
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
        <div className="flex items-center gap-1.5"><span style={{ width: 12, height: 12, background: tokens.staffed, border: `1px solid ${tokens.border}`, display: "inline-block", borderRadius: 3 }} />{role === "admin" ? "Staffed" : "Regular shift (hidden)"}</div>
        <div className="flex items-center gap-1.5"><span style={{ width: 12, height: 12, background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}`, display: "inline-block", borderRadius: 3 }} />Needs cover</div>
        <div className="flex items-center gap-1.5"><span style={{ width: 12, height: 12, background: tokens.primaryTint, border: `1px solid ${tokens.primary}`, display: "inline-block", borderRadius: 3 }} />Filled / claimed by you</div>
        <div className="flex items-center gap-1.5"><Zap size={12} color={tokens.amber} fill={tokens.amber} /> Shared with one person only</div>
      </div>

      {selection.size > 1 && (
        <div className="sticky bottom-0 mx-6 mb-6 rounded-xl px-5 py-3 flex items-center justify-between" style={{ background: tokens.ink }}>
          <span className="text-sm font-semibold text-white">{selection.size} shifts selected</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setSelection(new Set())} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white opacity-80"><X size={14} /> Cancel</button>
            <button onClick={confirmBulk} className="flex items-center gap-1 rounded-lg px-4 py-1.5 text-xs font-semibold text-white" style={{ background: role === "admin" ? tokens.amber : tokens.primary }}>
              <Check size={14} /> {role === "admin" ? "Mark as needing cover" : "Confirm and claim shifts"}
            </button>
          </div>
        </div>
      )}

      {editingCell && editCell && (
        <EditModal date={DATES[editingCell.r]} unit={columns[editingCell.c].label} cell={editCell} doctorPool={activeDoctors} onClose={() => setEditingCell(null)} onSave={(patch) => { updateCell(editingCell.r, editingCell.c, patch); setEditingCell(null); }} />
      )}
      {claimingCell && claimCellData && (
        <ClaimModal date={DATES[claimingCell.r]} unit={columns[claimingCell.c].label} cell={claimCellData} onClose={() => setClaimingCell(null)} onClaim={() => claimCell(claimingCell.r, claimingCell.c)} />
      )}
      {removingUnit !== null && (
        <RemoveUnitModal unit={columns[removingUnit].label} activity={unitActivity(removingUnit)} onClose={() => setRemovingUnit(null)} onConfirm={() => removeUnit(removingUnit)} />
      )}
    </div>
  );
}

function EditModal({ date, unit, cell, doctorPool, onClose, onSave }) {
  const [time, setTime] = useState(cell.time);
  const [pay, setPay] = useState(cell.pay);
  const [capacity, setCapacity] = useState(cell.capacity);
  const [shareTarget, setShareTarget] = useState(cell.targetDoctor || "");
  return (
    <ModalShell onClose={onClose}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}` }}>
        <div><div className="text-xs" style={{ color: tokens.muted }}>{date}</div><div className="font-bold" style={{ color: tokens.ink }}>{unit}</div></div>
        <button onClick={onClose}><X size={18} color={tokens.muted} /></button>
      </div>
      <div className="p-5 flex flex-col gap-4">
        <div><label className="text-xs font-semibold" style={{ color: tokens.muted }}>Time & duration</label><input value={time} onChange={(e) => setTime(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }} /></div>
        <div><label className="text-xs font-semibold" style={{ color: tokens.muted }}>Pay for this shift</label><input value={pay} onChange={(e) => setPay(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }} /></div>
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Doctors/staff needed for this slot</label>
          <div className="flex items-center gap-3 mt-1">
            <button onClick={() => setCapacity((n) => Math.max(1, n - 1))} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${tokens.border}` }}><Minus size={14} /></button>
            <span className="font-semibold text-sm" style={{ color: tokens.ink }}>{capacity} {capacity === 1 ? "seat" : "seats"}</span>
            <button onClick={() => setCapacity((n) => n + 1)} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${tokens.border}` }}><Plus size={14} /></button>
          </div>
          <div className="text-xs mt-1" style={{ color: tokens.muted }}>{cell.claims.length} already claimed — the rest stays open to others.</div>
        </div>
        <div>
          <label className="text-xs font-semibold" style={{ color: tokens.muted }}>Share urgently with one person only</label>
          <select value={shareTarget} onChange={(e) => setShareTarget(e.target.value)} className="w-full mt-1 rounded-lg px-3 py-2 text-sm" style={{ border: `1px solid ${tokens.border}` }}>
            <option value="">Visible to whole eligible pool</option>
            {doctorPool.map((d) => (<option key={d} value={d}>{d} only</option>))}
          </select>
        </div>
      </div>
      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        <button onClick={() => onSave({ time, pay, capacity, visibility: shareTarget ? "targeted" : "broadcast", targetDoctor: shareTarget || null })} className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: tokens.primary }}>Save slot</button>
      </div>
    </ModalShell>
  );
}

function ClaimModal({ date, unit, cell, onClose, onClaim }) {
  return (
    <ModalShell onClose={onClose}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}` }}>
        <div><div className="text-xs" style={{ color: tokens.muted }}>{date}</div><div className="font-bold" style={{ color: tokens.ink }}>{unit}</div></div>
        <button onClick={onClose}><X size={18} color={tokens.muted} /></button>
      </div>
      <div className="p-5 flex flex-col gap-2">
        {cell.visibility === "targeted" && (<div className="flex items-center gap-1.5 text-xs font-semibold mb-1" style={{ color: tokens.amber }}><Zap size={13} fill={tokens.amber} /> Shared with you for urgent cover</div>)}
        <div className="flex items-center justify-between text-sm"><span style={{ color: tokens.muted }}>Time</span><span className="font-semibold" style={{ color: tokens.ink }}>{cell.time}</span></div>
        <div className="flex items-center justify-between text-sm"><span style={{ color: tokens.muted }}>Pay</span><span className="font-semibold" style={{ color: tokens.primary }}>{cell.pay}</span></div>
        <div className="flex items-center justify-between text-sm"><span style={{ color: tokens.muted }}>Seats open</span><span className="font-semibold" style={{ color: tokens.ink }}>{cell.capacity - cell.claims.length} of {cell.capacity}</span></div>
      </div>
      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Not now</button>
        <button onClick={onClaim} className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: tokens.primary }}>Claim this shift</button>
      </div>
    </ModalShell>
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
              {activity.claimedCount > 0 && <>{activity.claimedCount} claimed {activity.claimedCount === 1 ? "shift" : "shifts"}</>} this week. Removing it takes the whole column off the roster.
            </span>
          </div>
        ) : (
          <div className="text-sm" style={{ color: tokens.muted }}>This unit has no open or claimed shifts — it's safe to remove.</div>
        )}
      </div>
      <div className="px-5 py-4 flex justify-end gap-2" style={{ borderTop: `1px solid ${tokens.border}` }}>
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        <button onClick={onConfirm} className="rounded-lg px-4 py-2 text-sm font-semibold text-white flex items-center gap-1.5" style={{ background: tokens.danger }}><Trash2 size={14} /> Remove unit</button>
      </div>
    </ModalShell>
  );
}

/* ============================== STAFF APP ============================== */

function findMySync(rosterGrid, columns, viewerName) {
  for (let r = 0; r < rosterGrid.length; r++) {
    for (let c = 0; c < rosterGrid[r].length; c++) {
      const cell = rosterGrid[r][c];
      if (cell.kind === "locum") {
        const claim = cell.claims.find((cl) => cl.isYou && !cl.signedOut);
        if (claim) return { r, c, claim, unit: columns[c].label, date: DATES[r], time: cell.time, pay: cell.pay };
      }
    }
  }
  return null;
}

function StaffApp({ profile, rosters, setRosters, onSyncEvent }) {
  const [tab, setTab] = useState("grid");
  const [scanning, setScanning] = useState(false);
  const roster = rosters[profile.rosterKey];
  const target = findMySync(roster.grid, roster.columns, YOU);

  const myShifts = [];
  roster.grid.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell.kind === "locum" && cell.claims.some((cl) => cl.isYou)) {
        myShifts.push({ date: DATES[r], unit: roster.columns[c].label, time: cell.time, pay: cell.pay, r, c });
      }
    });
  });
  const totalPay = myShifts.reduce((sum, s) => sum + payToNumber(s.pay), 0);

  function handleScan() {
    if (!target) return;
    const now = new Date();
    const t = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    let lateThisScan = false;
    setRosters((prev) => {
      const next = { ...prev };
      const g = next[profile.rosterKey].grid.map((row) => row.slice());
      const cell = { ...g[target.r][target.c] };
      cell.claims = cell.claims.map((cl) => {
        if (!cl.isYou) return cl;
        if (!cl.signedIn) {
          const { hour, minute } = parseStartTime(cell.time);
          const scheduledStart = withTime(now, hour, minute);
          const graceEnd = new Date(scheduledStart.getTime() + GRACE_MINUTES * 60000);
          lateThisScan = now > graceEnd;
          return { ...cl, signedIn: true, signInTime: t, arrivedLate: lateThisScan };
        }
        return { ...cl, signedOut: true, signOutTime: t };
      });
      g[target.r][target.c] = cell;
      next[profile.rosterKey] = { ...next[profile.rosterKey], grid: g };
      return next;
    });

    const claim = target.claim;
    if (!claim.signedIn) {
      onSyncEvent({ type: "sign_in", name: profile.name, unit: target.unit, time: t, late: lateThisScan });
    } else {
      onSyncEvent({ type: "sign_out", name: profile.name, unit: target.unit, date: target.date, time: t, signInTime: claim.signInTime, pay: target.pay, bank: profile.bank });
    }
    setScanning(false);
  }

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6 rounded-2xl p-4" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        <div>
          <div className="text-xs" style={{ color: tokens.muted }}>Signed in as</div>
          <div className="font-bold" style={{ color: tokens.ink }}>{profile.name} · {profile.professionLabel}</div>
        </div>
        <Pill tone="filled">{roster.label}</Pill>
      </div>

      <div className="flex items-center gap-2 mb-6">
        {[["grid", "Roster", CalendarDays], ["mine", "My shifts", Check], ["sync", "Sync attendance", QrCode]].map(([key, label, Icon]) => (
          <button key={key} onClick={() => setTab(key)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: tab === key ? tokens.primaryTint : "transparent", color: tab === key ? tokens.primary : tokens.muted }}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {tab === "grid" && <RosterBoard rosterKey={profile.rosterKey} rosters={rosters} setRosters={setRosters} role="doctor" viewerName={YOU} />}

      {tab === "mine" && (
        <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
            <div className="text-white font-bold">My shifts</div>
            <div className="text-sm text-white opacity-90">{myShifts.length} shifts · {numberToPay(totalPay)}</div>
          </div>
          {myShifts.length === 0 ? (
            <div className="p-10 text-center text-sm" style={{ color: tokens.muted }}>You haven't picked up any shifts yet — head to the roster tab.</div>
          ) : (
            <div className="p-6 flex flex-col gap-3">
              {myShifts.map((s, i) => (
                <div key={i} className="rounded-xl p-4 flex items-center justify-between" style={{ background: tokens.primaryTint }}>
                  <div><div className="font-bold" style={{ color: tokens.ink }}>{s.unit}</div><div className="text-sm mt-0.5" style={{ color: tokens.muted }}>{s.date} · {s.time}</div></div>
                  <div className="font-bold" style={{ color: tokens.primary }}>{s.pay}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "sync" && (
        <div className="rounded-2xl overflow-hidden shadow-lg mx-auto" style={{ background: tokens.surface, border: `1px solid ${tokens.border}`, maxWidth: 380 }}>
          <div className="px-5 py-4" style={{ background: tokens.primaryDark }}>
            <div className="text-xs" style={{ color: "#AFD2C3" }}>{target ? `${target.date} · ${target.unit}` : "Nothing to sync"}</div>
            <div className="text-lg font-bold text-white">{target ? target.time : "—"}</div>
          </div>
          <div className="p-8 flex flex-col items-center text-center" style={{ minHeight: 320 }}>
            {!target && <div className="text-sm" style={{ color: tokens.muted }}>Claim a shift on the roster tab first — you'll sync it here on the day.</div>}

            {target && !scanning && !target.claim.signedIn && (
              <>
                <Clock size={36} color={tokens.muted} className="mb-4" />
                <div className="font-bold mb-1" style={{ color: tokens.ink }}>You haven't signed in yet</div>
                <div className="text-sm mb-6" style={{ color: tokens.muted }}>Scan the code at the front desk when you arrive.</div>
                <button onClick={() => setScanning(true)} className="flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-sm text-white" style={{ background: tokens.amber }}><QrCode size={16} /> Scan to sign in</button>
              </>
            )}

            {target && !scanning && target.claim.signedIn && (
              <>
                <div className="rounded-2xl p-4 mb-4 w-full" style={{ background: tokens.primaryTint }}>
                  <div className="flex items-center gap-2 font-bold" style={{ color: tokens.primary }}><Check size={16} /> Signed in at {target.claim.signInTime}</div>
                </div>
                <div className="text-sm mb-6" style={{ color: tokens.muted }}>Scan again when your shift ends.</div>
                <button onClick={() => setScanning(true)} className="flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-sm text-white" style={{ background: tokens.primary }}><QrCode size={16} /> Scan to sign out</button>
              </>
            )}

            {scanning && (
              <>
                <div className="w-44 h-44 rounded-2xl flex items-center justify-center mb-6" style={{ background: tokens.bg, border: `2px dashed ${tokens.border}` }}><Smartphone size={40} color={tokens.muted} /></div>
                <div className="text-sm font-semibold mb-6" style={{ color: tokens.ink }}>Point your camera at the front-desk screen</div>
                <button onClick={handleScan} className="rounded-xl px-5 py-3 font-semibold text-sm text-white" style={{ background: tokens.primary }}>Simulate scan</button>
                <button onClick={() => setScanning(false)} className="text-xs font-semibold mt-3" style={{ color: tokens.muted }}>Cancel</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AttendanceTab({ roster }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  const rows = [];
  roster.grid.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell.kind === "locum" && cell.claims.length > 0) {
        cell.claims.forEach((claim) => {
          rows.push({ date: DATES[r], unit: roster.columns[c].label, time: cell.time, claim, status: attendanceStatus(cell, claim, now) });
        });
      }
    });
  });

  return (
    <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
      <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
        <div className="text-white font-bold">{roster.label} — attendance</div>
        <div className="text-xs text-white opacity-80">Updates live as staff sync at the front desk</div>
      </div>
      {rows.length === 0 ? (
        <div className="p-10 text-center text-sm" style={{ color: tokens.muted }}>No shifts claimed on this roster yet.</div>
      ) : (
        <div className="p-6">
          <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
            <div className="grid grid-cols-6 px-4 py-2 text-xs font-semibold" style={{ background: tokens.bg, color: tokens.muted }}>
              <div>Staff</div><div>Unit</div><div>Scheduled</div><div>Status</div><div>Signed in</div><div>Signed out</div>
            </div>
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-6 px-4 py-3 items-center text-sm" style={{ borderTop: `1px solid ${tokens.border}` }}>
                <div className="font-semibold" style={{ color: tokens.ink }}>{row.claim.name}</div>
                <div style={{ color: tokens.ink }}>{row.unit}</div>
                <div style={{ color: tokens.muted }}>{row.date} · {row.time}</div>
                <div><Pill tone={row.status.tone}>{row.status.label}</Pill></div>
                <div style={{ color: tokens.muted }}>{row.claim.signInTime || "—"}</div>
                <div style={{ color: tokens.muted }}>{row.claim.signOutTime || "—"}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== ADMIN APP ============================== */

function AdminApp({ rosters, setRosters, rosterKey, setRosterKey }) {
  const [tab, setTab] = useState("board");
  const [addingRoster, setAddingRoster] = useState(false);
  const [newRosterName, setNewRosterName] = useState("");
  const roster = rosters[rosterKey];

  function approve(reqName) {
    setRosters((prev) => {
      const r = prev[rosterKey];
      return {
        ...prev,
        [rosterKey]: {
          ...r,
          joinRequests: r.joinRequests.filter((j) => j.name !== reqName),
          active: [...r.active, { name: reqName, status: "active" }],
        },
      };
    });
  }
  function decline(reqName) {
    setRosters((prev) => ({ ...prev, [rosterKey]: { ...prev[rosterKey], joinRequests: prev[rosterKey].joinRequests.filter((j) => j.name !== reqName) } }));
  }
  function toggleSuspend(name) {
    setRosters((prev) => ({
      ...prev,
      [rosterKey]: {
        ...prev[rosterKey],
        active: prev[rosterKey].active.map((d) => (d.name === name ? { ...d, status: d.status === "active" ? "suspended" : "active" } : d)),
      },
    }));
  }
  function addRoster() {
    if (!newRosterName.trim()) return;
    const key = newRosterName.toLowerCase().replace(/\s+/g, "_");
    setRosters((prev) => ({ ...prev, [key]: { label: newRosterName.trim(), columns: [], grid: DATES.map(() => []), joinRequests: [], active: [] } }));
    setRosterKey(key);
    setNewRosterName("");
    setAddingRoster(false);
  }

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        {Object.entries(rosters).map(([key, r]) => (
          <button key={key} onClick={() => setRosterKey(key)} className="px-3 py-1.5 rounded-full text-xs font-semibold" style={{ background: rosterKey === key ? tokens.primary : tokens.surface, color: rosterKey === key ? "white" : tokens.muted, border: `1px solid ${rosterKey === key ? tokens.primary : tokens.border}` }}>
            {r.label} {r.joinRequests.length > 0 && `(${r.joinRequests.length})`}
          </button>
        ))}
        <button onClick={() => setAddingRoster((v) => !v)} className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold" style={{ background: tokens.primaryTint, color: tokens.primary }}><Plus size={13} /> New roster</button>
      </div>

      {addingRoster && (
        <div className="mb-4 rounded-xl p-3 flex items-center gap-2" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <input autoFocus value={newRosterName} onChange={(e) => setNewRosterName(e.target.value)} placeholder="e.g. Radiography" className="rounded-lg px-3 py-1.5 text-sm flex-1" style={{ border: `1px solid ${tokens.border}` }} />
          <button onClick={addRoster} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: tokens.primary }}>Create</button>
          <button onClick={() => setAddingRoster(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ color: tokens.muted }}>Cancel</button>
        </div>
      )}

      <div className="flex items-center gap-2 mb-4">
        {[["board", "Roster board", ClipboardList], ["pool", "Staff pool", UserPlus], ["attendance", "Attendance", Clock]].map(([key, label, Icon]) => (
          <button key={key} onClick={() => setTab(key)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: tab === key ? tokens.primaryTint : "transparent", color: tab === key ? tokens.primary : tokens.muted }}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {tab === "board" &&
        (roster.columns.length > 0 ? (
          <RosterBoard rosterKey={rosterKey} rosters={rosters} setRosters={setRosters} role="admin" viewerName="Admin" />
        ) : (
          <div className="rounded-2xl p-10 text-center text-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}`, color: tokens.muted }}>
            This roster has no units yet — switch to it and use "Add unit" once you're viewing its board.
          </div>
        ))}

      {tab === "pool" && (
        <div className="rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <div className="px-6 py-4" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
            <div className="text-white font-bold">{roster.label} — staff pool</div>
          </div>
          <div className="p-6">
            {roster.joinRequests.length > 0 && (
              <div className="mb-6">
                <div className="text-sm font-semibold mb-3" style={{ color: tokens.ink }}>Join requests</div>
                {roster.joinRequests.map((r, i) => (
                  <div key={i} className="flex items-center justify-between rounded-xl p-3 mb-2" style={{ background: tokens.amberTint }}>
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "white" }}><UserPlus size={16} color={tokens.amber} /></div>
                      <div><div className="text-sm font-semibold" style={{ color: tokens.ink }}>{r.name}</div><div className="text-xs" style={{ color: tokens.muted }}>{r.professionLabel}</div></div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => approve(r.name)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: tokens.primary }}>Approve</button>
                      <button onClick={() => decline(r.name)} className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ background: "white", color: tokens.muted, border: `1px solid ${tokens.border}` }}>Decline</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="text-sm font-semibold mb-3" style={{ color: tokens.ink }}>Active pool</div>
            <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
              {roster.active.length === 0 && <div className="px-4 py-6 text-sm text-center" style={{ color: tokens.muted }}>No one active on this roster yet.</div>}
              {roster.active.map((d, i) => (
                <div key={i} className="flex items-center justify-between px-4 py-3" style={{ borderTop: i === 0 ? "none" : `1px solid ${tokens.border}` }}>
                  <div className="text-sm font-semibold" style={{ color: tokens.ink }}>{d.name}</div>
                  <div className="flex items-center gap-3">
                    {d.status === "active" ? <Pill tone="filled">Active</Pill> : <Pill tone="danger">Suspended</Pill>}
                    <button onClick={() => toggleSuspend(d.name)} className="flex items-center gap-1 text-xs font-semibold" style={{ color: tokens.muted }}>
                      {d.status === "active" ? (<><ShieldOff size={14} /> Suspend</>) : (<><ShieldCheck size={14} /> Reactivate</>)}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "attendance" && <AttendanceTab roster={roster} />}
    </div>
  );
}

/* ============================== FRONT DESK ============================== */

function pattern(seed, size = 7) {
  let x = seed;
  const cells = [];
  for (let i = 0; i < size * size; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    cells.push(x % 5 === 0 || x % 7 === 0);
  }
  return cells;
}
function FakeQr({ seed }) {
  const size = 7;
  const cells = pattern(seed, size);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${size}, 1fr)`, gap: "3px", width: "140px", height: "140px", padding: "10px", background: "white", borderRadius: "12px" }}>
      {cells.map((filled, i) => (<div key={i} style={{ background: filled ? tokens.ink : "transparent", borderRadius: "1px" }} />))}
    </div>
  );
}

function FrontDesk({ feed }) {
  const [seed, setSeed] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(20);
  useEffect(() => {
    const t = setInterval(() => setSecondsLeft((s) => (s <= 1 ? (setSeed((v) => v + 1), 20) : s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  const progress = (secondsLeft / 20) * 100;
  return (
    <div className="max-w-md mx-auto">
      <div className="rounded-3xl p-3 shadow-lg" style={{ background: "#1E2422" }}>
        <div className="rounded-2xl overflow-hidden flex flex-col" style={{ background: tokens.primaryDark, height: "560px" }}>
          <div className="px-6 pt-6 pb-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.12)" }}>
            <Monitor size={16} color="white" /><div className="text-sm font-bold text-white">One Health Medical Centre — Front Desk</div>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center px-6">
            <div className="text-xs mb-3" style={{ color: "#AFD2C3" }}>Scan with the Locum Sync app to sign in or out</div>
            <FakeQr seed={seed} />
            <div className="w-40 h-1.5 rounded-full mt-4 overflow-hidden" style={{ background: "rgba(255,255,255,0.15)" }}>
              <div className="h-full rounded-full" style={{ width: `${progress}%`, background: tokens.amber, transition: "width 1s linear" }} />
            </div>
            <div className="text-xs mt-2" style={{ color: "#AFD2C3" }}>Code refreshes in {secondsLeft}s</div>
            <button className="flex items-center gap-1.5 text-xs font-semibold mt-6" style={{ color: "#AFD2C3" }}><Keyboard size={13} /> Device offline? Use manual entry</button>
          </div>
          <div className="px-5 py-4" style={{ borderTop: "1px solid rgba(255,255,255,0.12)", background: "rgba(0,0,0,0.15)" }}>
            <div className="text-xs font-semibold mb-2" style={{ color: "#AFD2C3" }}>Today's activity</div>
            <div className="flex flex-col gap-2 max-h-32 overflow-y-auto">
              {feed.length === 0 && <div className="text-xs" style={{ color: "#7FA894" }}>No activity yet — sync a shift from the staff app.</div>}
              {feed.slice(0, 6).map((e, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-white">
                    {e.type === "sign_in" ? <LogIn size={12} color={tokens.amber} /> : <LogOut size={12} color="#AFD2C3" />}
                    {e.name} <span style={{ color: "#7FA894" }}>· {e.unit}</span>
                    {e.late && <span style={{ color: "#F2A0A0" }}>· late</span>}
                  </div>
                  <span style={{ color: "#AFD2C3" }}>{e.time}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================== FINANCE ============================== */

function FinanceApp({ rows }) {
  const pendingCount = rows.filter((r) => r.status === "pending").length;
  const confirmedCount = rows.filter((r) => r.status === "confirmed").length;
  const paidCount = rows.filter((r) => r.status === "paid").length;
  return (
    <div className="max-w-5xl mx-auto rounded-2xl overflow-hidden shadow-lg" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
      <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}>
        <div className="flex items-center gap-2 text-white font-bold"><Wallet size={18} /> One Health Medical Centre — Finance</div>
      </div>
      <div className="p-6">
        <div className="grid grid-cols-3 gap-4 mb-6">
          {[["Pending review", pendingCount, tokens.amber, tokens.amberTint], ["Confirmed", confirmedCount, tokens.primary, tokens.primaryTint], ["Paid", paidCount, "#2A5FA0", "#E5EEFB"]].map(([label, val, fg, bg]) => (
            <div key={label} className="rounded-xl p-4" style={{ background: bg }}>
              <div className="text-2xl font-extrabold" style={{ color: fg }}>{val}</div>
              <div className="text-sm font-semibold" style={{ color: fg }}>{label}</div>
            </div>
          ))}
        </div>
        <div className="text-sm font-semibold mb-3" style={{ color: tokens.ink }}>Shifts completed</div>
        <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
          <div className="grid grid-cols-6 px-4 py-2 text-xs font-semibold" style={{ background: tokens.bg, color: tokens.muted }}>
            <div className="col-span-2">Staff</div><div>Shift</div><div>Sign in / out</div><div>Amount</div><div>Status</div>
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-6 px-4 py-3 items-center text-sm" style={{ borderTop: `1px solid ${tokens.border}` }}>
              <div className="col-span-2"><div className="font-semibold" style={{ color: tokens.ink }}>{r.doctor}</div><div className="text-xs" style={{ color: tokens.muted }}>{r.bank}</div></div>
              <div style={{ color: tokens.ink }}>{r.shift}</div>
              <div className="flex items-center gap-1" style={{ color: r.inOut === "Manual entry" ? tokens.danger : tokens.muted }}><Clock size={13} /> {r.inOut}</div>
              <div className="font-semibold" style={{ color: tokens.ink }}>{r.amount}</div>
              <div>{r.status === "paid" && <Pill tone="paid">Paid</Pill>}{r.status === "confirmed" && <Pill tone="confirmed">Confirmed</Pill>}{r.status === "pending" && <Pill tone="pending">Needs review</Pill>}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================== ROOT APP ============================== */

export default function LocumSyncApp() {
  const [screen, setScreen] = useState("onboard");
  const [profile, setProfile] = useState(null);
  const [rosters, setRosters] = useState(() => {
    const r = {};
    Object.keys(ROSTER_DEFS).forEach((key) => (r[key] = buildRosterState(key)));
    return r;
  });
  const [adminRosterKey, setAdminRosterKey] = useState("medical_officers");
  const [feed, setFeed] = useState([]);
  const [financeRows, setFinanceRows] = useState([
    { doctor: "Dr. Bankole", bank: "Zenith · 2039981122", shift: "OPD Night, Sep 1", inOut: "8:00pm → 8:11am", amount: "₦35,000", status: "paid" },
    { doctor: "Dr. Obi", bank: "Access · 0098213456", shift: "Theatre, Aug 30", inOut: "Manual entry", amount: "₦45,000", status: "pending" },
  ]);

  function handleRegister(data) {
    setProfile({ ...data, status: "pending" });
    setRosters((prev) => ({
      ...prev,
      [data.rosterKey]: { ...prev[data.rosterKey], joinRequests: [...prev[data.rosterKey].joinRequests, { name: data.name, professionLabel: data.professionLabel }] },
    }));
    setScreen("staff");
  }

  function handleSyncEvent(evt) {
    setFeed((f) => [evt, ...f]);
    if (evt.type === "sign_out") {
      setFinanceRows((rows) => [
        { doctor: evt.name, bank: evt.bank, shift: `${evt.unit}, ${evt.date}`, inOut: `${evt.signInTime} → ${evt.time}`, amount: evt.pay, status: "pending" },
        ...rows,
      ]);
    }
  }

  // reflect admin approvals back onto the demo profile
  useEffect(() => {
    if (!profile || profile.status !== "pending") return;
    const roster = rosters[profile.rosterKey];
    const stillPending = roster.joinRequests.some((j) => j.name === profile.name);
    const nowActive = roster.active.some((a) => a.name === profile.name);
    if (!stillPending && nowActive) setProfile((p) => ({ ...p, status: "active" }));
    // eslint-disable-next-line
  }, [rosters]);

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="mb-8 text-center">
        <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
        <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>One connected flow: join, get approved, pick a shift, sync it, get paid</div>
      </div>

      <div className="flex items-center justify-center gap-2 mb-10 flex-wrap">
        <NavButton active={screen === "onboard"} onClick={() => setScreen("onboard")} icon={UserPlus} label="Join link" />
        <NavButton active={screen === "staff"} onClick={() => setScreen("staff")} icon={Stethoscope} label="Staff app" />
        <NavButton active={screen === "admin"} onClick={() => setScreen("admin")} icon={ClipboardList} label="Roster admin" />
        <NavButton active={screen === "frontdesk"} onClick={() => setScreen("frontdesk")} icon={Monitor} label="Front desk" />
        <NavButton active={screen === "finance"} onClick={() => setScreen("finance")} icon={Wallet} label="Finance" />
      </div>

      {screen === "onboard" && <JoinGate onSubmit={handleRegister} />}

      {screen === "staff" &&
        (!profile ? (
          <div className="max-w-md mx-auto rounded-2xl p-10 text-center" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <div className="text-sm" style={{ color: tokens.muted }}>You haven't registered yet.</div>
            <button onClick={() => setScreen("onboard")} className="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-white" style={{ background: tokens.primary }}>Go to join link</button>
          </div>
        ) : profile.status === "pending" ? (
          <div className="max-w-md mx-auto rounded-2xl p-10 text-center" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <div className="w-11 h-11 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: tokens.amberTint }}><Clock size={20} color={tokens.amber} /></div>
            <div className="font-bold mb-1" style={{ color: tokens.ink }}>Waiting for approval</div>
            <div className="text-sm" style={{ color: tokens.muted }}>
              One Health hasn't approved your {rosters[profile.rosterKey].label} request yet. Try approving it from Roster admin → Staff pool.
            </div>
          </div>
        ) : (
          <StaffApp profile={profile} rosters={rosters} setRosters={setRosters} onSyncEvent={handleSyncEvent} />
        ))}

      {screen === "admin" && <AdminApp rosters={rosters} setRosters={setRosters} rosterKey={adminRosterKey} setRosterKey={setAdminRosterKey} />}
      {screen === "frontdesk" && <FrontDesk feed={feed} />}
      {screen === "finance" && <FinanceApp rows={financeRows} />}
    </div>
  );
}
