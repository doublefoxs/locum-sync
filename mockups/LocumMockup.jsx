import React, { useState } from "react";
import {
  Stethoscope,
  ClipboardList,
  Wallet,
  QrCode,
  Check,
  Clock,
  MapPin,
  ChevronRight,
  Plus,
  UserPlus,
  ShieldCheck,
  ShieldOff,
  X,
  Search,
  Building2,
  ArrowUpRight,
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
  danger: "#B23B32",
  dangerTint: "#F8E9E7",
};

const Font = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
    * { font-family: 'Manrope', sans-serif; box-sizing: border-box; }
  `}</style>
);

function Pill({ children, tone = "muted" }) {
  const tones = {
    muted: { bg: "#F0F1F0", fg: tokens.muted },
    open: { bg: tokens.amberTint, fg: tokens.amber },
    filled: { bg: tokens.primaryTint, fg: tokens.primary },
    pending: { bg: tokens.amberTint, fg: tokens.amber },
    confirmed: { bg: tokens.primaryTint, fg: tokens.primary },
    paid: { bg: "#E5EEFB", fg: "#2A5FA0" },
    danger: { bg: tokens.dangerTint, fg: tokens.danger },
  };
  const t = tones[tone] || tones.muted;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-semibold"
      style={{ background: t.bg, color: t.fg }}
    >
      {children}
    </span>
  );
}

function SectionLabel({ children }) {
  return (
    <div className="text-sm font-semibold mb-3" style={{ color: tokens.ink }}>
      {children}
    </div>
  );
}

/* ---------------- DOCTOR APP ---------------- */

function PhoneFrame({ children }) {
  return (
    <div
      className="rounded-3xl p-3 shadow-lg mx-auto"
      style={{ background: "#1E2422", width: "360px" }}
    >
      <div
        className="rounded-2xl overflow-hidden flex flex-col"
        style={{ background: tokens.bg, height: "680px" }}
      >
        {children}
      </div>
    </div>
  );
}

const openSlots = [
  { id: 1, type: "OPD Morning", date: "Mon, Sep 8", time: "8:00am – 2:00pm", rate: "₦25,000" },
  { id: 2, type: "Theatre Weekend", date: "Sat, Sep 13", time: "9:00am – 5:00pm", rate: "₦45,000" },
  { id: 3, type: "OPD Night", date: "Tue, Sep 16", time: "8:00pm – 8:00am", rate: "₦35,000" },
];

const myShifts = [
  { id: 1, type: "OPD Morning", date: "Today, Sep 4", time: "8:00am – 2:00pm", status: "in_range" },
  { id: 2, type: "Theatre Weekend", date: "Sat, Sep 13", time: "9:00am – 5:00pm", status: "booked" },
];

function DoctorApp() {
  const [tab, setTab] = useState("slots");
  const [syncing, setSyncing] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  return (
    <PhoneFrame>
      <div
        className="px-5 pt-6 pb-4 flex items-center justify-between"
        style={{ background: tokens.primaryDark }}
      >
        <div>
          <div className="text-xs" style={{ color: "#AFD2C3" }}>One Health Medical Centre</div>
          <div className="text-lg font-bold text-white">Hi, Dr. Adeyemi</div>
        </div>
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-sm"
          style={{ background: tokens.primary }}
        >
          FA
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {tab === "slots" && (
          <>
            <SectionLabel>Open slots shared with you</SectionLabel>
            <div className="flex flex-col gap-3">
              {openSlots.map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl p-4"
                  style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-bold" style={{ color: tokens.ink }}>{s.type}</div>
                      <div className="text-sm mt-1" style={{ color: tokens.muted }}>{s.date}</div>
                      <div className="flex items-center gap-1 text-sm mt-1" style={{ color: tokens.muted }}>
                        <Clock size={14} /> {s.time}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold" style={{ color: tokens.primary }}>{s.rate}</div>
                    </div>
                  </div>
                  <button
                    className="w-full mt-3 rounded-xl py-2 font-semibold text-sm text-white"
                    style={{ background: tokens.primary }}
                  >
                    Pick this shift
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "shifts" && !syncing && (
          <>
            <SectionLabel>My shifts</SectionLabel>
            <div className="flex flex-col gap-3">
              {myShifts.map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl p-4"
                  style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-bold" style={{ color: tokens.ink }}>{s.type}</div>
                      <div className="text-sm mt-1" style={{ color: tokens.muted }}>{s.date}</div>
                      <div className="flex items-center gap-1 text-sm mt-1" style={{ color: tokens.muted }}>
                        <Clock size={14} /> {s.time}
                      </div>
                    </div>
                    {s.status === "in_range" ? (
                      <Pill tone="open">Today</Pill>
                    ) : (
                      <Pill tone="filled">Booked</Pill>
                    )}
                  </div>
                  {s.status === "in_range" && (
                    <button
                      onClick={() => setSyncing(true)}
                      className="w-full mt-3 rounded-xl py-2 font-semibold text-sm text-white flex items-center justify-center gap-2"
                      style={{ background: tokens.amber }}
                    >
                      <QrCode size={16} /> Scan to {signedIn ? "sign out" : "sign in"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "shifts" && syncing && (
          <div className="flex flex-col items-center pt-6 text-center">
            <div className="text-sm font-semibold mb-1" style={{ color: tokens.muted }}>
              OPD Morning · Today
            </div>
            <div className="font-bold text-lg mb-6" style={{ color: tokens.ink }}>
              Point your camera at the front desk screen
            </div>
            <div
              className="w-48 h-48 rounded-2xl flex items-center justify-center mb-6"
              style={{ background: tokens.surface, border: `2px dashed ${tokens.border}` }}
            >
              <QrCode size={64} color={tokens.muted} />
            </div>
            {!signedIn ? (
              <button
                onClick={() => setSignedIn(true)}
                className="rounded-xl px-6 py-3 font-semibold text-sm text-white"
                style={{ background: tokens.primary }}
              >
                Simulate scan — sign in
              </button>
            ) : (
              <div
                className="rounded-2xl p-5 w-full"
                style={{ background: tokens.primaryTint }}
              >
                <div className="flex items-center gap-2 font-bold mb-1" style={{ color: tokens.primary }}>
                  <Check size={18} /> Signed in at 8:02am
                </div>
                <div className="text-sm" style={{ color: tokens.muted }}>
                  Come back here at the end of your shift to sync your sign-out.
                </div>
              </div>
            )}
            <button
              onClick={() => setSyncing(false)}
              className="mt-4 text-sm font-semibold"
              style={{ color: tokens.muted }}
            >
              Back to my shifts
            </button>
          </div>
        )}

        {tab === "profile" && (
          <>
            <SectionLabel>Profile</SectionLabel>
            <div
              className="rounded-2xl p-4 flex flex-col gap-3"
              style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
            >
              {[
                ["Name", "Dr. Folasade Adeyemi"],
                ["Specialty", "Family Medicine"],
                ["License No.", "MDCN-88213"],
                ["Bank", "GTBank · •••• 4471"],
              ].map(([label, val]) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="text-sm" style={{ color: tokens.muted }}>{label}</span>
                  <span className="text-sm font-semibold" style={{ color: tokens.ink }}>{val}</span>
                </div>
              ))}
            </div>
            <SectionLabel>Hospitals</SectionLabel>
            <div
              className="rounded-2xl p-4 flex items-center justify-between"
              style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center"
                  style={{ background: tokens.primaryTint }}
                >
                  <Building2 size={16} color={tokens.primary} />
                </div>
                <div>
                  <div className="text-sm font-semibold" style={{ color: tokens.ink }}>One Health Medical Centre</div>
                  <div className="text-xs" style={{ color: tokens.muted }}>Active</div>
                </div>
              </div>
              <Pill tone="filled">Active</Pill>
            </div>
          </>
        )}
      </div>

      <div
        className="flex items-center justify-around py-3"
        style={{ borderTop: `1px solid ${tokens.border}`, background: tokens.surface }}
      >
        {[
          ["slots", "Slots", ClipboardList],
          ["shifts", "My shifts", QrCode],
          ["profile", "Profile", Stethoscope],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => { setTab(key); setSyncing(false); }}
            className="flex flex-col items-center gap-1"
          >
            <Icon size={20} color={tab === key ? tokens.primary : tokens.muted} />
            <span
              className="text-xs font-semibold"
              style={{ color: tab === key ? tokens.primary : tokens.muted }}
            >
              {label}
            </span>
          </button>
        ))}
      </div>
    </PhoneFrame>
  );
}

/* ---------------- ADMIN APP ---------------- */

const calendarSlots = [
  { date: "Mon 8", type: "OPD Morning", visibility: "Targeted (3)", status: "open" },
  { date: "Wed 10", type: "OPD Night", visibility: "Broadcast", status: "filled", doctor: "Dr. Adeyemi" },
  { date: "Sat 13", type: "Theatre Weekend", visibility: "Targeted (5)", status: "open" },
  { date: "Tue 16", type: "OPD Night", visibility: "Broadcast", status: "open" },
];

const doctorPool = [
  { name: "Dr. Folasade Adeyemi", specialty: "Family Medicine", status: "active" },
  { name: "Dr. Tunde Bankole", specialty: "Internal Medicine", status: "active" },
  { name: "Dr. Chiamaka Obi", specialty: "General Surgery", status: "suspended" },
];

const joinRequests = [
  { name: "Dr. Ifeanyi Nwosu", specialty: "Anaesthesia", requested: "2 days ago" },
];

function AdminApp() {
  const [tab, setTab] = useState("slots");

  return (
    <div
      className="rounded-2xl overflow-hidden shadow-lg"
      style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
    >
      <div
        className="px-6 py-4 flex items-center justify-between"
        style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}
      >
        <div className="flex items-center gap-2 text-white font-bold">
          <Building2 size={18} /> One Health Medical Centre — Admin
        </div>
        <div className="flex gap-6 text-sm font-semibold">
          {[
            ["slots", "Slot calendar"],
            ["pool", "Doctor pool"],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className="pb-1"
              style={{
                color: tab === key ? "white" : "#AFD2C3",
                borderBottom: tab === key ? "2px solid white" : "2px solid transparent",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "slots" && (
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="font-bold text-lg" style={{ color: tokens.ink }}>September 2026</div>
              <div className="text-sm" style={{ color: tokens.muted }}>4 slots · 1 filled</div>
            </div>
            <button
              className="flex items-center gap-2 rounded-xl px-4 py-2 font-semibold text-sm text-white"
              style={{ background: tokens.primary }}
            >
              <Plus size={16} /> New slot
            </button>
          </div>
          <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
            <div
              className="grid grid-cols-5 px-4 py-2 text-xs font-semibold"
              style={{ background: tokens.bg, color: tokens.muted }}
            >
              <div>Date</div>
              <div>Shift type</div>
              <div>Visible to</div>
              <div>Status</div>
              <div></div>
            </div>
            {calendarSlots.map((s, i) => (
              <div
                key={i}
                className="grid grid-cols-5 px-4 py-3 items-center text-sm"
                style={{ borderTop: `1px solid ${tokens.border}` }}
              >
                <div className="font-semibold" style={{ color: tokens.ink }}>{s.date}</div>
                <div style={{ color: tokens.ink }}>{s.type}</div>
                <div style={{ color: tokens.muted }}>{s.visibility}</div>
                <div>
                  {s.status === "filled" ? (
                    <Pill tone="filled">{s.doctor}</Pill>
                  ) : (
                    <Pill tone="open">Open</Pill>
                  )}
                </div>
                <div className="flex justify-end">
                  <ChevronRight size={16} color={tokens.muted} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "pool" && (
        <div className="p-6">
          {joinRequests.length > 0 && (
            <div className="mb-6">
              <SectionLabel>Join requests</SectionLabel>
              {joinRequests.map((r, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-xl p-3"
                  style={{ background: tokens.amberTint }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center"
                      style={{ background: "white" }}
                    >
                      <UserPlus size={16} color={tokens.amber} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold" style={{ color: tokens.ink }}>{r.name}</div>
                      <div className="text-xs" style={{ color: tokens.muted }}>{r.specialty} · requested {r.requested}</div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                      style={{ background: tokens.primary }}
                    >
                      Approve
                    </button>
                    <button
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                      style={{ background: "white", color: tokens.muted, border: `1px solid ${tokens.border}` }}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between mb-3">
            <SectionLabel>Doctor pool</SectionLabel>
            <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm" style={{ border: `1px solid ${tokens.border}`, color: tokens.muted }}>
              <Search size={14} /> Search doctors
            </div>
          </div>
          <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
            {doctorPool.map((d, i) => (
              <div
                key={i}
                className="flex items-center justify-between px-4 py-3"
                style={{ borderTop: i === 0 ? "none" : `1px solid ${tokens.border}` }}
              >
                <div>
                  <div className="text-sm font-semibold" style={{ color: tokens.ink }}>{d.name}</div>
                  <div className="text-xs" style={{ color: tokens.muted }}>{d.specialty}</div>
                </div>
                <div className="flex items-center gap-3">
                  {d.status === "active" ? (
                    <Pill tone="filled">Active</Pill>
                  ) : (
                    <Pill tone="danger">Suspended</Pill>
                  )}
                  <button className="flex items-center gap-1 text-xs font-semibold" style={{ color: tokens.muted }}>
                    {d.status === "active" ? (
                      <>
                        <ShieldOff size={14} /> Suspend
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={14} /> Reactivate
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- FINANCE APP ---------------- */

const financeRows = [
  {
    doctor: "Dr. Folasade Adeyemi",
    bank: "GTBank · 0123456789",
    shift: "OPD Morning, Sep 4",
    inOut: "8:02am → 2:05pm",
    amount: "₦25,000",
    status: "confirmed",
  },
  {
    doctor: "Dr. Tunde Bankole",
    bank: "Zenith · 2039981122",
    shift: "OPD Night, Sep 1",
    inOut: "8:00pm → 8:11am",
    amount: "₦35,000",
    status: "paid",
  },
  {
    doctor: "Dr. Chiamaka Obi",
    bank: "Access · 0098213456",
    shift: "Theatre Weekend, Aug 30",
    inOut: "Manual entry",
    amount: "₦45,000",
    status: "pending",
  },
];

function FinanceApp() {
  return (
    <div
      className="rounded-2xl overflow-hidden shadow-lg"
      style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
    >
      <div
        className="px-6 py-4 flex items-center justify-between"
        style={{ borderBottom: `1px solid ${tokens.border}`, background: tokens.primaryDark }}
      >
        <div className="flex items-center gap-2 text-white font-bold">
          <Wallet size={18} /> One Health Medical Centre — Finance
        </div>
        <div className="text-sm font-semibold text-white">September 2026</div>
      </div>

      <div className="p-6">
        <div className="grid grid-cols-3 gap-4 mb-6">
          {[
            ["Pending review", "1", tokens.amber, tokens.amberTint],
            ["Confirmed", "1", tokens.primary, tokens.primaryTint],
            ["Paid", "1", "#2A5FA0", "#E5EEFB"],
          ].map(([label, val, fg, bg]) => (
            <div key={label} className="rounded-xl p-4" style={{ background: bg }}>
              <div className="text-2xl font-extrabold" style={{ color: fg }}>{val}</div>
              <div className="text-sm font-semibold" style={{ color: fg }}>{label}</div>
            </div>
          ))}
        </div>

        <SectionLabel>Shifts completed this month</SectionLabel>
        <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${tokens.border}` }}>
          <div
            className="grid grid-cols-6 px-4 py-2 text-xs font-semibold"
            style={{ background: tokens.bg, color: tokens.muted }}
          >
            <div className="col-span-2">Doctor</div>
            <div>Shift</div>
            <div>Sign in / out</div>
            <div>Amount</div>
            <div>Status</div>
          </div>
          {financeRows.map((r, i) => (
            <div
              key={i}
              className="grid grid-cols-6 px-4 py-3 items-center text-sm"
              style={{ borderTop: `1px solid ${tokens.border}` }}
            >
              <div className="col-span-2">
                <div className="font-semibold" style={{ color: tokens.ink }}>{r.doctor}</div>
                <div className="text-xs" style={{ color: tokens.muted }}>{r.bank}</div>
              </div>
              <div style={{ color: tokens.ink }}>{r.shift}</div>
              <div
                className="flex items-center gap-1"
                style={{ color: r.inOut === "Manual entry" ? tokens.danger : tokens.muted }}
              >
                <Clock size={13} /> {r.inOut}
              </div>
              <div className="font-semibold" style={{ color: tokens.ink }}>{r.amount}</div>
              <div>
                {r.status === "paid" && <Pill tone="paid">Paid</Pill>}
                {r.status === "confirmed" && <Pill tone="confirmed">Confirmed</Pill>}
                {r.status === "pending" && <Pill tone="pending">Needs review</Pill>}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end mt-4">
          <button
            className="flex items-center gap-2 rounded-xl px-4 py-2 font-semibold text-sm text-white"
            style={{ background: tokens.primary }}
          >
            Export payment batch <ArrowUpRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- ROOT ---------------- */

export default function LocumMockup() {
  const [role, setRole] = useState("doctor");

  const roles = [
    ["doctor", "Doctor", Stethoscope],
    ["admin", "Hospital admin", ClipboardList],
    ["finance", "Finance", Wallet],
  ];

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="max-w-5xl mx-auto">
        <div className="mb-8 text-center">
          <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
          <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>
            One app, three views of the same shift
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 mb-10">
          {roles.map(([key, label, Icon]) => (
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

        {role === "doctor" && <DoctorApp />}
        {role === "admin" && <AdminApp />}
        {role === "finance" && <FinanceApp />}
      </div>
    </div>
  );
}
