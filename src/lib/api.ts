import { getAuthToken, refreshSession } from "./authClient";
import { NETWORK_ERROR_MESSAGE } from "./messages";

export { NETWORK_ERROR_MESSAGE };

const DEFAULT_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 700;

/**
 * Shown when the browser cannot reach the API at all. This is different from an
 * HTTP error: no response came back, so the device is offline, on a blocked
 * network, or behind a VPN/proxy that only works elsewhere (for example a work
 * laptop taken home).
 */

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
  /** Automatic retries for network failures/timeouts. Defaults to 0. */
  retries?: number;
  /** Per-attempt timeout. Defaults to 20 seconds. */
  timeoutMs?: number;
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(err: unknown): err is ApiError {
  return (
    err instanceof ApiError &&
    (err.code === "NETWORK_ERROR" || err.code === "TIMEOUT")
  );
}

async function request(
  input: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const callerSignal = init.signal;
  const onAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", onAbort);
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    // A caller-supplied abort is intentional (for example leaving a page), so
    // let it propagate unchanged instead of reporting a network failure.
    if (callerSignal?.aborted) throw err;
    if (timedOut) {
      throw new ApiError(
        "The Locum Sync server took too long to respond. Check the connection and try again.",
        0,
        "TIMEOUT",
      );
    }
    throw new ApiError(NETWORK_ERROR_MESSAGE, 0, "NETWORK_ERROR");
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onAbort);
  }
}

async function send<T>(
  path: string,
  options: ApiOptions,
  allowRetry: boolean,
  attempt = 0,
): Promise<T> {
  const headers = new Headers();
  headers.set("accept", "application/json");
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  if (options.token) {
    headers.set("authorization", `Bearer ${options.token}`);
  } else if (options.auth !== false) {
    const token = await getAuthToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await request(
      `/api${path}`,
      {
        method: options.method ?? "GET",
        headers,
        credentials: "include",
        // Never let a browser/proxy serve a stale API response.
        cache: "no-store",
        signal: options.signal,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      },
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  } catch (err) {
    const retries = options.retries ?? 0;
    if (isRetryable(err) && attempt < retries) {
      await delay(RETRY_DELAY_MS * (attempt + 1));
      return send<T>(path, options, allowRetry, attempt + 1);
    }
    throw err;
  }

  if (
    response.status === 401 &&
    allowRetry &&
    options.auth !== false &&
    !options.token
  ) {
    // A cached token may have expired — fetch the session again before retrying.
    await refreshSession();
    return send<T>(path, options, false, attempt);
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

  let response: Response;
  try {
    response = await request(
      `/api${path}`,
      {
        method: options.method ?? "GET",
        headers,
        credentials: "include",
        cache: "no-store",
        signal: options.signal,
      },
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  } catch (err) {
    const retries = options.retries ?? 0;
    if (isRetryable(err) && retries > 0) {
      await delay(RETRY_DELAY_MS);
      return apiText(path, { ...options, retries: retries - 1 });
    }
    throw err;
  }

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
