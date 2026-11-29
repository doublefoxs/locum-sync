import React, { useState, useEffect, useRef } from "react";
import { QrCode, Check, Clock, Building2, Smartphone, Keyboard, LogIn, LogOut } from "lucide-react";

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
};

const Font = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
    * { font-family: 'Manrope', sans-serif; box-sizing: border-box; }
  `}</style>
);

const CYCLE_SECONDS = 20;

// deterministic fake-QR pattern from a seed, purely visual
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
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${size}, 1fr)`,
        gap: "3px",
        width: "140px",
        height: "140px",
        padding: "10px",
        background: "white",
        borderRadius: "12px",
      }}
    >
      {cells.map((filled, i) => (
        <div key={i} style={{ background: filled ? tokens.ink : "transparent", borderRadius: "1px" }} />
      ))}
    </div>
  );
}

function TabletFrame({ children }) {
  return (
    <div className="rounded-3xl p-3 shadow-lg" style={{ background: "#1E2422", width: "420px" }}>
      <div className="rounded-2xl overflow-hidden flex flex-col" style={{ background: tokens.primaryDark, height: "560px" }}>
        {children}
      </div>
    </div>
  );
}

function PhoneFrame({ children }) {
  return (
    <div className="rounded-3xl p-3 shadow-lg" style={{ background: "#1E2422", width: "320px" }}>
      <div className="rounded-2xl overflow-hidden flex flex-col" style={{ background: tokens.bg, height: "560px" }}>
        {children}
      </div>
    </div>
  );
}

export default function FrontDeskSync() {
  const [seed, setSeed] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(CYCLE_SECONDS);
  const [status, setStatus] = useState("not_signed_in"); // not_signed_in | signed_in | signed_out
  const [signInTime, setSignInTime] = useState(null);
  const [signOutTime, setSignOutTime] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [feed, setFeed] = useState([
    { name: "Dr. Bankole", action: "Signed out", time: "6:58am", unit: "ER" },
    { name: "Dr. Obi", action: "Signed in", time: "6:02am", unit: "Theatre" },
  ]);

  useEffect(() => {
    const t = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setSeed((v) => v + 1);
          return CYCLE_SECONDS;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  function timeNow() {
    return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function handleScan() {
    const t = timeNow();
    if (status === "not_signed_in") {
      setSignInTime(t);
      setStatus("signed_in");
      setFeed((f) => [{ name: "Dr. Adeyemi", action: "Signed in", time: t, unit: "OPD Morning" }, ...f]);
    } else if (status === "signed_in") {
      setSignOutTime(t);
      setStatus("signed_out");
      setFeed((f) => [{ name: "Dr. Adeyemi", action: "Signed out", time: t, unit: "OPD Morning" }, ...f]);
    }
    setScanning(false);
  }

  const progress = (secondsLeft / CYCLE_SECONDS) * 100;

  return (
    <div className="min-h-screen w-full py-10 px-4" style={{ background: tokens.bg }}>
      <Font />
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-10">
          <div className="text-sm font-semibold" style={{ color: tokens.primary }}>Locum Sync</div>
          <div className="text-2xl font-extrabold mt-1" style={{ color: tokens.ink }}>
            Two screens, one handshake
          </div>
          <div className="text-sm mt-1" style={{ color: tokens.muted }}>
            The front-desk device on the left, the doctor's phone on the right — scanning updates both at once.
          </div>
        </div>

        <div className="flex flex-wrap items-start justify-center gap-8">
          {/* FRONT DESK */}
          <div>
            <div className="text-center text-xs font-semibold mb-3" style={{ color: tokens.muted }}>FRONT DESK DEVICE</div>
            <TabletFrame>
              <div className="px-6 pt-6 pb-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.12)" }}>
                <Building2 size={16} color="white" />
                <div className="text-sm font-bold text-white">One Health Medical Centre — Front Desk</div>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center px-6">
                <div className="text-xs mb-3" style={{ color: "#AFD2C3" }}>
                  Scan with the Locum Sync app to sign in or out
                </div>
                <FakeQr seed={seed} />
                <div className="w-40 h-1.5 rounded-full mt-4 overflow-hidden" style={{ background: "rgba(255,255,255,0.15)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${progress}%`, background: tokens.amber, transition: "width 1s linear" }}
                  />
                </div>
                <div className="text-xs mt-2" style={{ color: "#AFD2C3" }}>Code refreshes in {secondsLeft}s</div>
                <button className="flex items-center gap-1.5 text-xs font-semibold mt-6" style={{ color: "#AFD2C3" }}>
                  <Keyboard size={13} /> Device offline? Use manual entry
                </button>
              </div>

              <div className="px-5 py-4" style={{ borderTop: "1px solid rgba(255,255,255,0.12)", background: "rgba(0,0,0,0.15)" }}>
                <div className="text-xs font-semibold mb-2" style={{ color: "#AFD2C3" }}>Today's activity</div>
                <div className="flex flex-col gap-2 max-h-28 overflow-y-auto">
                  {feed.slice(0, 4).map((e, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 text-white">
                        {e.action === "Signed in" ? <LogIn size={12} color={tokens.amber} /> : <LogOut size={12} color="#AFD2C3" />}
                        {e.name} <span style={{ color: "#7FA894" }}>· {e.unit}</span>
                      </div>
                      <span style={{ color: "#AFD2C3" }}>{e.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            </TabletFrame>
          </div>

          {/* DOCTOR PHONE */}
          <div>
            <div className="text-center text-xs font-semibold mb-3" style={{ color: tokens.muted }}>DOCTOR'S PHONE</div>
            <PhoneFrame>
              <div className="px-5 pt-6 pb-4" style={{ background: tokens.primaryDark }}>
                <div className="text-xs" style={{ color: "#AFD2C3" }}>Today · OPD Morning</div>
                <div className="text-lg font-bold text-white">8:00am – 2:00pm</div>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
                {!scanning && status === "not_signed_in" && (
                  <>
                    <Clock size={36} color={tokens.muted} className="mb-4" />
                    <div className="font-bold mb-1" style={{ color: tokens.ink }}>You haven't signed in yet</div>
                    <div className="text-sm mb-6" style={{ color: tokens.muted }}>
                      Scan the code at the front desk when you arrive.
                    </div>
                    <button
                      onClick={() => setScanning(true)}
                      className="flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-sm text-white"
                      style={{ background: tokens.amber }}
                    >
                      <QrCode size={16} /> Scan to sign in
                    </button>
                  </>
                )}

                {!scanning && status === "signed_in" && (
                  <>
                    <div className="rounded-2xl p-4 mb-4 w-full" style={{ background: tokens.primaryTint }}>
                      <div className="flex items-center gap-2 font-bold" style={{ color: tokens.primary }}>
                        <Check size={16} /> Signed in at {signInTime}
                      </div>
                    </div>
                    <div className="text-sm mb-6" style={{ color: tokens.muted }}>
                      Scan again at the front desk when your shift ends.
                    </div>
                    <button
                      onClick={() => setScanning(true)}
                      className="flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-sm text-white"
                      style={{ background: tokens.primary }}
                    >
                      <QrCode size={16} /> Scan to sign out
                    </button>
                  </>
                )}

                {!scanning && status === "signed_out" && (
                  <>
                    <div className="rounded-2xl p-4 w-full" style={{ background: tokens.primaryTint }}>
                      <div className="flex items-center gap-2 font-bold mb-1" style={{ color: tokens.primary }}>
                        <Check size={16} /> Shift complete
                      </div>
                      <div className="text-sm" style={{ color: tokens.muted }}>
                        {signInTime} → {signOutTime}
                      </div>
                    </div>
                    <div className="text-xs mt-4" style={{ color: tokens.muted }}>
                      This shift is now queued for finance to confirm payment.
                    </div>
                  </>
                )}

                {scanning && (
                  <>
                    <div
                      className="w-44 h-44 rounded-2xl flex items-center justify-center mb-6"
                      style={{ background: tokens.surface, border: `2px dashed ${tokens.border}` }}
                    >
                      <Smartphone size={40} color={tokens.muted} />
                    </div>
                    <div className="text-sm font-semibold mb-6" style={{ color: tokens.ink }}>
                      Point your camera at the front-desk screen
                    </div>
                    <button
                      onClick={handleScan}
                      className="rounded-xl px-5 py-3 font-semibold text-sm text-white"
                      style={{ background: tokens.primary }}
                    >
                      Simulate scan
                    </button>
                    <button
                      onClick={() => setScanning(false)}
                      className="text-xs font-semibold mt-3"
                      style={{ color: tokens.muted }}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </PhoneFrame>
          </div>
        </div>
      </div>
    </div>
  );
}
