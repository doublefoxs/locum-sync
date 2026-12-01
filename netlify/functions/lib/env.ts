import { HttpError } from "./http.js";

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new HttpError(500, `${name} is not configured`, "CONFIG");
  }
  return value;
}

export function databaseUrl(): string {
  return requireEnv("DATABASE_URL");
}

export function authBaseUrl(): string {
  return requireEnv("NEON_AUTH_BASE_URL").replace(/\/+$/, "");
}

export function authIssuer(): string {
  return new URL(authBaseUrl()).origin;
}

export function deskTokenSecret(): string {
  return requireEnv("DESK_TOKEN_SECRET");
}

export function bootstrapSuperAdminEmail(): string {
  return (process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase();
}

export function launchRosterSlugs(): string[] {
  const raw = process.env.LAUNCH_ROSTER_SLUGS ?? "medical-officers";
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isLaunchRoster(slug: string): boolean {
  return launchRosterSlugs().includes(slug);
}

export function appBaseUrl(): string {
  const raw = (process.env.APP_URL ?? "https://locum-booking.netlify.app").trim();
  return raw.replace(/\/+$/, "");
}

export function resendApiKey(): string {
  return (process.env.RESEND_API_KEY ?? "").trim();
}

export function emailFrom(): string {
  return (process.env.EMAIL_FROM ?? "").trim();
}
