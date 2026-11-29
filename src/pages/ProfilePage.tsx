import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { ProfileForm, toProfileBody, type ProfileDraft } from "../components/ProfileForm";
import { Banner, Button, Progress } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { tokens } from "../lib/tokens";
import type { StaffProfile } from "../types";

function draftFrom(profile: StaffProfile): ProfileDraft {
  return { ...profile };
}

export function ProfilePage() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ProfileDraft>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !me) navigate("/login", { replace: true });
    if (me) setDraft(draftFrom(me.staff));
  }, [me, loading, navigate]);

  if (loading || !me) {
    return (
      <div className="flex min-h-40 items-center justify-center text-sm" style={{ color: tokens.muted }}>
        Loading profile
      </div>
    );
  }

  const save = async () => {
    setError("");
    setSaved(false);
    setBusy(true);
    try {
      await api("/me/profile", { method: "PUT", body: toProfileBody(draft) });
      await refresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your profile.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 rounded-2xl p-5 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold" style={{ color: tokens.ink }}>Your profile</h1>
            <p className="text-xs" style={{ color: tokens.muted }}>
              Admins see completeness only. Your bank details stay private to you and Finance.
            </p>
          </div>
          <div className="min-w-32 text-right">
            <div className="text-lg font-extrabold" style={{ color: me.completeness.percent === 100 ? tokens.primary : tokens.amberInk }}>
              {me.completeness.percent}%
            </div>
            <div className="text-[10px]" style={{ color: tokens.muted }}>complete</div>
          </div>
        </div>
        <div className="mt-3">
          <Progress
            percent={me.completeness.percent}
            color={me.completeness.percent === 100 ? tokens.primary : tokens.amber}
          />
        </div>
        {me.completeness.missing.length ? (
          <p className="mt-2 text-[11px]" style={{ color: tokens.muted }}>
            Still needed: {me.completeness.missing.join(", ")}
          </p>
        ) : (
          <p className="mt-2 flex items-center gap-1 text-[11px] font-semibold" style={{ color: tokens.primary }}>
            <CheckCircle2 size={13} /> All required details provided
          </p>
        )}
      </div>

      <div className="rounded-2xl p-5 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        {error ? <div className="mb-4"><Banner tone="error">{error}</Banner></div> : null}
        {saved ? <div className="mb-4"><Banner tone="success">Profile saved.</Banner></div> : null}
        <ProfileForm
          draft={draft}
          onChange={(patch) => {
            setDraft((previous) => ({ ...previous, ...patch }));
            setSaved(false);
          }}
        />
        <div className="mt-6 flex justify-end">
          <Button variant="primary" loading={busy} onClick={save} disabled={!draft.fullName?.trim() || !draft.professionCode}>
            Save profile
          </Button>
        </div>
      </div>
    </div>
  );
}

