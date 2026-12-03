import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, LockKeyhole } from "lucide-react";
import {
  ProfileForm,
  toProfileBody,
  type ProfileDraft,
} from "../components/ProfileForm";
import { Banner, Button, Field, LogoMark, TextInput } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { authErrorMessage, signUpEmail } from "../lib/authClient";
import { longDateLabel, naira } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { DoctorInviteInfo } from "../types";

export function DoctorInvitePage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const { me, sessionUser, loading: sessionLoading, refresh } = useSession();

  const [invite, setInvite] = useState<DoctorInviteInfo | null>(null);
  const [draft, setDraft] = useState<ProfileDraft>({});
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const info = await api<DoctorInviteInfo>(
          `/invite/doctor/${encodeURIComponent(token)}`,
          { auth: false },
        );
        setInvite(info);
        if (!info.accepted && info.doctor) {
          setDraft({
            fullName: info.doctor.fullName,
            phone: info.doctor.phone ?? "",
            professionCode: info.doctor.professionCode ?? "",
            professionOther: info.doctor.professionOther ?? "",
            nyscStatus: info.doctor.nyscStatus,
          });
          setEmail(info.doctor.email ?? "");
        }
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Could not open this invite.",
        );
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [token]);

  // If the admin did not capture a field, fall back to the signed-in account.
  useEffect(() => {
    if (!me) return;
    setEmail((previous) => previous || me.staff.email || "");
    setDraft((previous) => ({
      ...previous,
      fullName: previous.fullName || me.staff.fullName,
      phone: previous.phone || me.staff.phone,
      professionCode: previous.professionCode || me.staff.professionCode,
      professionOther: previous.professionOther || me.staff.professionOther,
      nyscStatus: previous.nyscStatus ?? me.staff.nyscStatus,
    }));
  }, [me]);

  const roster = invite?.roster ?? null;
  const shifts = invite?.shifts ?? [];
  const allowedProfessions = roster?.professionCodes.length
    ? roster.professionCodes
    : undefined;
  const signedInAsAdmin = Boolean(me?.isAdmin);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!invite || !roster || invite.accepted) return;
    if (!draft.fullName?.trim()) {
      setError("Confirm your full name.");
      return;
    }
    if (!draft.professionCode) {
      setError("Choose your profession.");
      return;
    }

    setError("");
    setBusy(true);
    try {
      if (!me) {
        const result = await signUpEmail(
          draft.fullName.trim(),
          email.trim(),
          password,
        );
        if (result.error) {
          setError(authErrorMessage(result.error));
          return;
        }
        await refresh();
      }

      await api(`/invite/doctor/${encodeURIComponent(token)}/join`, {
        method: "POST",
        body: toProfileBody(draft),
      });
      await refresh();
      navigate("/app", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading || sessionLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center text-sm"
        style={{ color: tokens.muted }}
      >
        Opening invite
      </div>
    );
  }

  if (error && !invite) {
    return (
      <div
        className="flex min-h-screen items-center justify-center px-4"
        style={{ background: tokens.bg }}
      >
        <div
          className="w-full max-w-sm rounded-2xl p-5"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <Banner tone="error">{error}</Banner>
          <Button
            variant="secondary"
            className="mt-4 w-full"
            onClick={() => navigate("/login")}
          >
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }

  if (invite?.accepted) {
    return (
      <div
        className="flex min-h-screen items-center justify-center px-4"
        style={{ background: tokens.bg }}
      >
        <div
          className="w-full max-w-md rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="flex items-center gap-2 text-base font-bold" style={{ color: tokens.primary }}>
            <CheckCircle2 size={19} /> This invite has already been used
          </div>
          <p className="mt-2 text-sm" style={{ color: tokens.muted }}>
            {invite.doctorName ? `${invite.doctorName}'s` : "This"} profile is
            already linked to an account. Sign in to see the roster and shifts.
          </p>
          <Button
            className="mt-4"
            icon={<ArrowRight size={15} />}
            onClick={() => navigate(me ? "/app" : "/login")}
          >
            {me ? "Open my board" : "Sign in"}
          </Button>
        </div>
      </div>
    );
  }

  if (!invite || !roster) {
    return (
      <div
        className="flex min-h-screen items-center justify-center px-4"
        style={{ background: tokens.bg }}
      >
        <div
          className="w-full max-w-sm rounded-2xl p-5"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <Banner tone="error">{error || "This invite is not available."}</Banner>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-8" style={{ background: tokens.bg }}>
      <div className="mx-auto max-w-2xl">
        <div className="mb-5 flex items-center gap-2">
          <LogoMark size={34} />
          <div className="text-sm font-extrabold" style={{ color: tokens.ink }}>
            Locum Sync
          </div>
        </div>

        <div
          className="mb-4 rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.primaryDark }}
        >
          <div className="text-[11px] font-bold uppercase tracking-wide text-white/70">
            Confirm your details
          </div>
          <h1 className="mt-1 text-xl font-extrabold text-white">{roster.name}</h1>
          <div className="mt-1 text-xs text-white/80">
            {invite.hospital?.name} · {invite.hospital?.timezone}
          </div>
          <div className="mt-3 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ background: "rgba(255,255,255,0.14)", color: "#fff" }}>
            {shifts.length} {shifts.length === 1 ? "shift" : "shifts"} recorded
            for you
          </div>
        </div>

        {shifts.length > 0 ? (
          <div
            className="mb-4 rounded-2xl p-4 shadow-sm"
            style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
          >
            <div className="text-sm font-bold" style={{ color: tokens.ink }}>
              Shifts your roster admin recorded
            </div>
            <div className="mt-2 flex flex-col gap-1.5">
              {shifts.map((shift) => (
                <div
                  key={shift.assignmentId}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ color: tokens.muted }}
                >
                  <span style={{ color: tokens.ink }}>
                    {shift.unitName} · {longDateLabel(shift.slotDate)}
                  </span>
                  <span>
                    {shift.status.replaceAll("_", " ")} · {naira(shift.payNgn)}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px]" style={{ color: tokens.muted }}>
              These shifts will be linked to your profile when you confirm.
            </p>
          </div>
        ) : null}

        <form
          onSubmit={submit}
          className="rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <h2 className="text-lg font-bold" style={{ color: tokens.ink }}>
            {me ? "Confirm and create your profile" : "Create your account and confirm"}
          </h2>
          <p className="mb-5 mt-1 text-xs" style={{ color: tokens.muted }}>
            Your roster admin entered the details below. Correct anything that is
            wrong before you confirm.
          </p>

          {error ? (
            <div className="mb-4">
              <Banner tone="error">{error}</Banner>
            </div>
          ) : null}
          {signedInAsAdmin ? (
            <div className="mb-4">
              <Banner tone="warning">
                You're signed in as an admin account. Sign out and open this link
                again from the doctor's own account so the shifts are linked to the
                right profile.
              </Banner>
            </div>
          ) : null}

          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: tokens.primary }}>
                Account
              </h3>
              {!me ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Email" required>
                    <TextInput
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Password" hint="At least 8 characters." required>
                    <TextInput
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      minLength={8}
                      required
                    />
                  </Field>
                </div>
              ) : (
                <div
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
                  style={{ background: tokens.bg, color: tokens.muted }}
                >
                  <LockKeyhole size={14} /> Signed in as{" "}
                  {me.staff.email ?? sessionUser?.email ?? "your account"}
                </div>
              )}
            </div>

            <ProfileForm
              draft={draft}
              onChange={(patch) =>
                setDraft((previous) => ({ ...previous, ...patch }))
              }
              allowedProfessions={allowedProfessions}
              requireBank={false}
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={busy}
              disabled={signedInAsAdmin}
              icon={<ArrowRight size={16} />}
            >
              {me ? "Confirm details and join" : "Create account and join"}
            </Button>
            {!me ? (
              <p className="text-center text-[11px]" style={{ color: tokens.muted }}>
                Already have an account?{" "}
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={() => navigate("/login")}
                >
                  Sign in instead
                </button>{" "}
                and reopen this link.
              </p>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
