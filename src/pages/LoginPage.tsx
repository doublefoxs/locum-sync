import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useSession } from "../context/SessionContext";
import { authErrorMessage, signInEmail } from "../lib/authClient";
import { tokens } from "../lib/tokens";
import { Banner, Button, Field, LogoMark, TextInput } from "../components/ui";

export function LoginPage() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (
    location.state as {
      from?: { pathname: string; search?: string; hash?: string };
    } | null
  )?.from;
  const returnTo = from ? `${from.pathname}${from.search ?? ""}${from.hash ?? ""}` : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && me) {
      navigate(returnTo ?? (me.isAdmin ? "/admin" : "/app"), { replace: true });
    }
  }, [loading, me, navigate, returnTo]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await signInEmail(email.trim(), password);
      if (result.error) {
        setError(authErrorMessage(result.error));
        return;
      }
      const next = await refresh();
      if (!next) {
        navigate("/pending", { replace: true });
        return;
      }
      navigate(returnTo ?? (next.isAdmin ? "/admin" : "/app"), { replace: true });
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center px-4 py-10"
      style={{ background: tokens.bg }}
    >
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center text-center">
          <LogoMark size={54} />
          <h1 className="mt-3 text-2xl font-extrabold" style={{ color: tokens.ink }}>
            Locum Sync
          </h1>
          <p className="mt-1 text-sm" style={{ color: tokens.muted }}>
            One Health Medical Centre shift board
          </p>
        </div>

        <form
          onSubmit={submit}
          className="rounded-2xl p-5 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <h2 className="text-base font-bold" style={{ color: tokens.ink }}>
            Sign in
          </h2>
          <p className="mb-4 mt-1 text-xs" style={{ color: tokens.muted }}>
            Use the email and password you set when you joined.
          </p>

          {error ? (
            <div className="mb-3">
              <Banner tone="error">{error}</Banner>
            </div>
          ) : null}

          <div className="flex flex-col gap-3">
            <Field label="Email" required>
              <TextInput
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </Field>
            <Field label="Password" required>
              <TextInput
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your password"
                required
              />
            </Field>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={busy}
              icon={<ArrowRight size={16} />}
              className="mt-1 w-full"
            >
              Sign in
            </Button>
          </div>
        </form>

        <div
          className="mt-4 flex items-start gap-2 rounded-xl px-3 py-3 text-xs"
          style={{ background: tokens.primaryTint, color: tokens.primary }}
        >
          <ShieldCheck size={15} className="mt-0.5 shrink-0" />
          <span>
            New here? You need an invite link from a roster admin. There is no
            public sign-up.
          </span>
        </div>
      </div>
    </div>
  );
}
