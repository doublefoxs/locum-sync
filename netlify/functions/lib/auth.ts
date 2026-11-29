import { createRemoteJWKSet, jwtVerify } from "jose";
import { authBaseUrl, authIssuer } from "./env.js";
import { HttpError } from "./http.js";

export type AuthUser = {
  id: string;
  email: string | null;
  name: string | null;
};

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let jwksUrl: string | null = null;

function getJwks(): ReturnType<typeof createRemoteJWKSet> {
  const url = `${authBaseUrl()}/.well-known/jwks.json`;
  if (!jwks || jwksUrl !== url) {
    jwks = createRemoteJWKSet(new URL(url));
    jwksUrl = url;
  }
  return jwks;
}

async function verify(token: string) {
  const issuer = authIssuer();
  const keySet = getJwks();
  try {
    return await jwtVerify(token, keySet, {
      issuer,
      audience: issuer,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/audience|aud/i.test(message)) {
      return jwtVerify(token, keySet, { issuer });
    }
    throw err;
  }
}

export async function getAuthUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token) return null;

  try {
    const { payload } = await verify(token);
    if (!payload.sub) return null;
    return {
      id: payload.sub,
      email:
        typeof payload.email === "string" ? payload.email.toLowerCase() : null,
      name: typeof payload.name === "string" ? payload.name : null,
    };
  } catch {
    return null;
  }
}

export async function requireAuth(req: Request): Promise<AuthUser> {
  const user = await getAuthUser(req);
  if (!user) {
    throw new HttpError(401, "Please sign in again.", "UNAUTHENTICATED");
  }
  return user;
}
