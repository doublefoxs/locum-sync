import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Clock3, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { Banner, Button, LogoMark, Pill } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { tokens } from "../lib/tokens";

export function PendingPage() {
  const { me, loading, refresh, signOut } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !me) navigate("/login", { replace: true });
    if (!loading && me?.isAdmin) navigate("/admin", { replace: true });
  }, [loading, me, navigate]);

  if (loading || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm" style={{ color: tokens.muted }}>
        Loading
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-start justify-center px-4 py-10" style={{ background: tokens.bg }}>
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center gap-2">
          <LogoMark size={34} />
          <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>Locum Sync</div>
        </div>

        <div className="rounded-2xl p-5 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <div className="flex items-center gap-2 text-lg font-bold" style={{ color: tokens.primary }}>
            <Clock3 size={20} /> Waiting for approval
          </div>
          <p className="mt-2 text-sm" style={{ color: tokens.muted }}>
            Your request has been sent to a roster admin. You can come back here once it is approved.
          </p>

          {me.completeness.missing.length ? (
            <div className="mt-4">
              <Banner tone="warning">
                Your profile is {me.completeness.percent}% complete. Admins review profiles before approving. Missing:{" "}
                {me.completeness.missing.join(", ")}.
              </Banner>
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.muted }}>
              Your requests
            </h2>
            {me.rosters.length === 0 ? (
              <div className="rounded-xl px-3 py-3 text-sm" style={{ background: tokens.bg, color: tokens.muted }}>
                No roster requests yet. Open your invite link to request access.
              </div>
            ) : (
              me.rosters.map((roster) => (
                <div key={roster.id} className="flex items-center justify-between gap-2 rounded-xl px-3 py-3" style={{ background: tokens.bg }}>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold" style={{ color: tokens.ink }}>
                      {roster.name}
                    </div>
                    <div className="truncate text-[11px]" style={{ color: tokens.muted }}>
                      {roster.hospitalName}
                    </div>
                  </div>
                  <Pill tone={roster.status === "active" ? "filled" : roster.status === "suspended" ? "danger" : "open"}>
                    {roster.status}
                  </Pill>
                </div>
              ))
            )}
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" icon={<RefreshCw size={15} />} onClick={() => void refresh()}>
              Check again
            </Button>
            <Button
              variant="secondary"
              icon={<LogOut size={15} />}
              onClick={async () => {
                await signOut();
                navigate("/login", { replace: true });
              }}
            >
              Sign out
            </Button>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-xl px-3 py-3 text-xs" style={{ background: tokens.primaryTint, color: tokens.primary }}>
          <ShieldCheck size={15} className="shrink-0" />
          You do not need to refresh constantly. Approved access appears here the next time you open the app.
        </div>
      </div>
    </div>
  );
}

