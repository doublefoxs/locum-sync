import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { one } from "./db.js";
import { deskTokenSecret } from "./env.js";
import { HttpError } from "./http.js";

export type DeskSession = {
  deviceId: string;
  hospitalId: string;
  name: string;
};

export type DeskQrToken = {
  deviceId: string;
  hospitalId: string;
  issuedAt: number;
};

type DeskDeviceRow = {
  id: string;
  hospital_id: string;
  name: string;
  secret_hash: string;
  active: boolean;
};

function signingKey(): Uint8Array {
  return new TextEncoder().encode(deskTokenSecret());
}

export function hashDeviceSecret(secret: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(secret, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyDeviceSecret(secret: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(secret, salt, 32);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Ties a session to the current secret, so rotating it revokes old sessions. */
function secretFingerprint(secretHash: string): string {
  return createHash("sha256").update(secretHash).digest("base64url").slice(0, 22);
}

export async function issueDeskSession(
  deviceId: string,
  secretHash: string,
): Promise<string> {
  return new SignJWT({ sh: secretFingerprint(secretHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(deviceId)
    .setIssuer("locum-sync-desk")
    .setAudience("locum-sync-desk")
    .setIssuedAt()
    // No expiry: a front desk stays signed in until someone signs out, the
    // secret is rotated, or the device is disabled.
    .sign(signingKey());
}

export async function requireDeskSession(req: Request): Promise<DeskSession> {
  const header = req.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) {
    throw new HttpError(401, "Desk device sign-in required.", "DESK_UNAUTHENTICATED");
  }
  const token = header.slice(7).trim();
  if (!token) {
    throw new HttpError(401, "Desk device sign-in required.", "DESK_UNAUTHENTICATED");
  }

  let deviceId: string;
  let fingerprint: string;
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      issuer: "locum-sync-desk",
      audience: "locum-sync-desk",
    });
    if (!payload.sub) throw new Error("missing subject");
    if (typeof payload.sh !== "string") throw new Error("missing secret fingerprint");
    deviceId = payload.sub;
    fingerprint = payload.sh;
  } catch {
    throw new HttpError(401, "Desk device session expired.", "DESK_UNAUTHENTICATED");
  }

  const row = await one<DeskDeviceRow>(
    `select id, hospital_id, name, secret_hash, active
     from desk_devices where id = $1`,
    [deviceId],
  );
  if (!row || !row.active) {
    throw new HttpError(401, "This desk device is no longer active.", "DESK_UNAUTHENTICATED");
  }
  if (row.secret_hash && fingerprint !== secretFingerprint(row.secret_hash)) {
    throw new HttpError(
      401,
      "The desk device secret changed. Sign in again with the new secret.",
      "DESK_UNAUTHENTICATED",
    );
  }

  return {
    deviceId: row.id,
    hospitalId: row.hospital_id,
    name: row.name,
  };
}

export async function issueDeskQrToken(
  session: DeskSession,
): Promise<{ token: string; expiresAt: string; refreshInMs: number }> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    typ: "desk_qr",
    deviceId: session.deviceId,
    hospitalId: session.hospitalId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("locum-sync-qr")
    .setAudience("locum-sync-qr")
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 75)
    .sign(signingKey());

  return {
    token,
    expiresAt: new Date((issuedAt + 75) * 1000).toISOString(),
    refreshInMs: 20_000,
  };
}

export async function verifyDeskQrToken(token: string): Promise<DeskQrToken> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      issuer: "locum-sync-qr",
      audience: "locum-sync-qr",
    });
    if (payload.typ !== "desk_qr") throw new Error("wrong token type");
    if (typeof payload.deviceId !== "string") throw new Error("missing device");
    if (typeof payload.hospitalId !== "string") throw new Error("missing hospital");
    if (typeof payload.iat !== "number") throw new Error("missing issue time");

    const now = Math.floor(Date.now() / 1000);
    if (payload.iat > now + 30 || now - payload.iat > 75) {
      throw new Error("expired");
    }

    return {
      deviceId: payload.deviceId,
      hospitalId: payload.hospitalId,
      issuedAt: payload.iat,
    };
  } catch {
    throw new HttpError(400, "That QR code has expired. Ask the front desk for a new one.", "QR_EXPIRED");
  }
}
