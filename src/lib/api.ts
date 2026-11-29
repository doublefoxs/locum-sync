import { getAuthToken, refreshSession } from "./authClient";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type ApiOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  token?: string;
  signal?: AbortSignal;
};

async function send<T>(
  path: string,
  options: ApiOptions,
  allowRetry: boolean,
): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  if (options.token) {
    headers.set("authorization", `Bearer ${options.token}`);
  } else if (options.auth !== false) {
    const token = await getAuthToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }

  const response = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    signal: options.signal,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (
    response.status === 401 &&
    allowRetry &&
    options.auth !== false &&
    !options.token
  ) {
    // A cached token may have expired — fetch the session again before retrying.
    await refreshSession();
    return send<T>(path, options, false);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = data as { error?: string; code?: string } | null;
    throw new ApiError(
      payload?.error ?? "Something went wrong. Please try again.",
      response.status,
      payload?.code,
    );
  }

  return data as T;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  return send<T>(path, options, true);
}

export async function apiText(
  path: string,
  options: ApiOptions = {},
): Promise<string> {
  const headers = new Headers();
  const token = options.token ?? (await getAuthToken());
  if (token) headers.set("authorization", `Bearer ${token}`);

  const response = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    headers,
    credentials: "include",
    signal: options.signal,
  });
  const text = await response.text();
  if (!response.ok) {
    let payload: { error?: string; code?: string } | null;
    try {
      payload = JSON.parse(text) as { error?: string; code?: string };
    } catch {
      payload = null;
    }
    throw new ApiError(
      payload?.error ?? "Something went wrong. Please try again.",
      response.status,
      payload?.code,
    );
  }
  return text;
}
