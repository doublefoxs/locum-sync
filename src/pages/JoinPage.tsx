import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, LockKeyhole } from "lucide-react";
import { ProfileForm, toProfileBody, type ProfileDraft } from "../components/ProfileForm";
import { Banner, Button, Field, LogoMark, Select, TextInput } from "../components/ui";

import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { authErrorMessage, signUpEmail } from "../lib/authClient";
import { tokens } from "../lib/tokens";
import type { InviteInfo } from "../types";

export function JoinPage() {
  const { slug = "", rosterSlug } = useParams();
  const navigate = useNavigate();
  const { me, sessionUser, loading: sessionLoading, refresh } = useSession();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [chosenRosterId, setChosenRosterId] = useState("");
  const [draft, setDraft] = useState<ProfileDraft>({});

  const [email, setEmail] = useState(sessionUser?.email ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const path = rosterSlug
          ? `/invite/${encodeURIComponent(slug)}/${encodeURIComponent(rosterSlug)}`
          : `/invite/${encodeURIComponent(slug)}`;
        const info = await api<InviteInfo>(path, { auth: false });
        setInvite(info);
        setChosenRosterId(
          info.selectedRosterId ?? info.rosters[0]?.id ?? "",
        );

      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not open this invite.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [slug, rosterSlug]);

  useEffect(() => {
    if (!me) return;
    setDraft((previous) => ({
      fullName: previous.fullName || me.staff.fullName,
      phone: previous.phone || me.staff.phone,
      professionCode: previous.professionCode || me.staff.professionCode,
      professionOther: previous.professionOther || me.staff.professionOther,
      school: previous.school || me.staff.school,
      graduationYear: previous.graduationYear ?? me.staff.graduationYear,
      trainingFinishedYear:
        previous.trainingFinishedYear ?? me.staff.trainingFinishedYear,
      trainingPlace: previous.trainingPlace || me.staff.trainingPlace,
      nyscStatus: previous.nyscStatus ?? me.staff.nyscStatus,
      nyscYear: previous.nyscYear ?? me.staff.nyscYear,
      nyscPlace: previous.nyscPlace || me.staff.nyscPlace,
      currentlyWorking: previous.currentlyWorking ?? me.staff.currentlyWorking,
      currentWorkplace: previous.currentWorkplace || me.staff.currentWorkplace,
      hasFullRegistration:
        previous.hasFullRegistration ?? me.staff.hasFullRegistration,
      licenseNumber: previous.licenseNumber || me.staff.licenseNumber,
      licenseValidThrough:
        previous.licenseValidThrough ?? me.staff.licenseValidThrough,
      bankName: previous.bankName || me.staff.bankName,
      accountNumber: previous.accountNumber || me.staff.accountNumber,
      accountName: previous.accountName || me.staff.accountName,
    }));
    setEmail((previous) => previous || me.staff.email || "");
  }, [me]);

  const roster =
    invite?.rosters.find((item) => item.id === chosenRosterId) ??
    invite?.rosters[0] ??
    null;

  const membership = me?.rosters.find((item) => item.id === roster?.id);
  const allowedProfessions = roster?.professionCodes.length
    ? roster.professionCodes
    : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!invite || !roster) return;
    const missingBankFields = [
      !draft.bankName?.trim() ? "bank name" : null,
      !draft.accountNumber?.trim() ? "account number" : null,
      !draft.accountName?.trim() ? "account name" : null,
    ].filter(Boolean);
    if (missingBankFields.length > 0) {
      setError(`Bank details are required: ${missingBankFields.join(", ")}.`);
      return;
    }
    setError("");
    setBusy(true);

    try {
      if (!me) {
        const result = await signUpEmail(
          (draft.fullName ?? "").trim(),
          email.trim(),
          password,
        );
        if (result.error) {
          setError(authErrorMessage(result.error));
          return;
        }
        await refresh();
      }

      const path = rosterSlug
        ? `/invite/${encodeURIComponent(slug)}/${encodeURIComponent(rosterSlug)}/join`
        : `/invite/${encodeURIComponent(slug)}/join`;
      const response = await api<{ status: string }>(
        path,
        {
          method: "POST",
          body: {
            rosterId: roster.id,
            ...toProfileBody(draft),
          },
        },
      );
      const next = await refresh();
      if (response.status === "active") {
        navigate(next?.isAdmin ? "/admin" : "/app", { replace: true });
      } else {
        navigate("/pending", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading || sessionLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm" style={{ color: tokens.muted }}>
        Opening invite
      </div>
    );
  }

  if (error && !invite) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4" style={{ background: tokens.bg }}>
        <div className="w-full max-w-sm rounded-2xl p-5" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Banner tone="error">{error}</Banner>
          <Button variant="secondary" className="mt-4 w-full" onClick={() => navigate("/login")}>
            Back to sign in
          </Button>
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
            You are invited to join
          </div>
          <h1 className="mt-1 text-xl font-extrabold text-white">
            {roster?.name ?? "a roster"}
          </h1>
          {invite && invite.rosters.length > 1 ? (
            <label className="mt-3 block">
              <span className="text-[11px] font-bold uppercase tracking-wide text-white/70">
                Choose roster
              </span>
              <Select
                aria-label="Roster"
                value={chosenRosterId}
                onChange={(event) => setChosenRosterId(event.target.value)}
                className="mt-1"
              >
                {invite.rosters.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <div className="mt-1 text-xs text-white/80">

            {invite?.hospital.name} · {invite?.hospital.timezone}
          </div>
          {roster?.professionCodes.length ? (
            <div className="mt-3 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ background: "rgba(255,255,255,0.14)", color: "#fff" }}>
              For: {roster.professionCodes.map((code) => code.replaceAll("_", " ")).join(", ")}
            </div>
          ) : null}
        </div>

        {invite && (!invite.hospital.inviteActive || !roster?.inviteActive) ? (
          <Banner tone="warning">This invite link is no longer active. Ask a roster admin for a new link.</Banner>
        ) : null}

        {membership?.status === "active" ? (
          <div className="rounded-2xl p-5" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <div className="flex items-center gap-2 text-base font-bold" style={{ color: tokens.primary }}>
              <CheckCircle2 size={19} /> You're already on this roster
            </div>
            <p className="mt-2 text-sm" style={{ color: tokens.muted }}>
              Your access is approved. Head to the board to see open shifts.
            </p>
            <Button className="mt-4" onClick={() => navigate(membership.roleOnRoster === "roster_admin" ? "/admin" : "/app")} icon={<ArrowRight size={15} />}>
              Open board
            </Button>
          </div>
        ) : (
          <form
            onSubmit={submit}
            className="rounded-2xl p-5 shadow-sm"
            style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
          >
            <h2 className="text-lg font-bold" style={{ color: tokens.ink }}>
              {me ? "Request to join" : "Create your account and request to join"}
            </h2>
            <p className="mb-5 mt-1 text-xs" style={{ color: tokens.muted }}>
              A roster admin must approve your request before you can claim shifts.
            </p>

            {error ? (
              <div className="mb-4">
                <Banner tone="error">{error}</Banner>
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
                  <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs" style={{ background: tokens.bg, color: tokens.muted }}>
                    <LockKeyhole size={14} /> Signed in as {me.staff.email ?? sessionUser?.email ?? "your account"}
                  </div>
                )}
              </div>

              <ProfileForm
                draft={draft}
                onChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
                allowedProfessions={allowedProfessions}
                requireBank
              />


              <Button type="submit" variant="primary" size="lg" loading={busy} icon={<ArrowRight size={16} />}>
                {me ? "Send request" : "Create account and request"}
              </Button>
              <p className="text-center text-[11px]" style={{ color: tokens.muted }}>
                Already have an account?{" "}
                <button type="button" className="font-bold underline" onClick={() => navigate("/login")}>
                  Sign in instead
                </button>
              </p>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

