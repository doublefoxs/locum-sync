import type { ZodType } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "ERROR",
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(
  data: unknown,
  init: { status?: number; headers?: HeadersInit } = {},
): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers,
  });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body", "BAD_JSON");
  }
}

export function parseBody<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(
      400,
      first?.message ?? "Invalid request",
      "VALIDATION_ERROR",
    );
  }
  return result.data;
}

type PgError = {
  code?: string;
  constraint?: string;
  message?: string;
};

function pgError(err: unknown): PgError | null {
  if (typeof err !== "object" || err === null) return null;
  const candidate = err as PgError;
  return candidate.code ? candidate : null;
}

export function handleError(err: unknown): Response {
  if (err instanceof HttpError) {
    return json(
      { error: err.message, code: err.code },
      { status: err.status },
    );
  }

  const pg = pgError(err);
  if (pg?.code === "23505") {
    return json(
      {
        error: "That record already exists.",
        code: "CONFLICT",
      },
      { status: 409 },
    );
  }
  if (pg?.code === "23514") {
    const full = pg.message?.toLowerCase().includes("full");
    return json(
      {
        error: full
          ? "This shift is already full."
          : "That change is not allowed.",
        code: full ? "SLOT_FULL" : "CONSTRAINT",
      },
      { status: 409 },
    );
  }
  if (pg?.code === "23P01") {
    return json(
      {
        error: "This shift overlaps another live shift for the same person.",
        code: "OVERLAP",
      },
      { status: 409 },
    );
  }
  if (pg?.code === "23503") {
    return json(
      {
        error: "A linked record was not found.",
        code: "FOREIGN_KEY",
      },
      { status: 409 },
    );
  }

  console.error("Unhandled API error", err);
  return json(
    { error: "Something went wrong. Please try again.", code: "INTERNAL" },
    { status: 500 },
  );
}

export function methodNotAllowed(): never {
  throw new HttpError(405, "Method not allowed", "METHOD_NOT_ALLOWED");
}

export function notFound(): never {
  throw new HttpError(404, "Not found", "NOT_FOUND");
}
