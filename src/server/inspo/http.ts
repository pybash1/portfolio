export class EditorError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function env(name: string): string {
  const value = process.env[name] || import.meta.env?.[name];
  return typeof value === "string" ? value : "";
}

export function sameOrigin(request: Request): void {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw new EditorError("This request must come from this site.", 403);
  }
}

export async function readJson(
  request: Request,
  limit = 4_300_000,
): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new EditorError("Send JSON data.", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new EditorError("The request is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new EditorError(
        "This item is too large. Choose a file smaller than 3 MB.",
        413,
      );
    }
    chunks.push(part.value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new EditorError("The item data could not be read.");
  }
}

export function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Logs what failed and why, without what an error may quote: addresses,
 * credentials, names or item contents. */
export function logError(what: string, error: unknown): void {
  const kinds: string[] = [];
  let reason = "";
  // The first cause says the most; what wraps it can hold a query's values.
  for (let at = error; at instanceof Error && kinds.length < 5; at = at.cause) {
    const { code, $metadata } = at as {
      code?: unknown;
      $metadata?: { httpStatusCode?: number };
    };
    kinds.push(
      [at.name, code, $metadata?.httpStatusCode].filter(Boolean).join(" "),
    );
    reason = at.message;
  }
  reason = reason
    .split("\n")[0]!
    .replace(/\w+:\/\/\S+/g, "[url]")
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "[value]")
    .replace(
      /\S+@\S+|[\w-]+(?:\.[\w-]+)+|[\da-f]*:[\da-f]*:[\da-f:]*/gi,
      "[address]",
    )
    .replace(/[\w+/=-]{24,}/g, "[value]")
    .slice(0, 200);
  console.error(
    `[inspo] ${what}: ${kinds.join(" < ") || "unknown"}. ${reason}`,
  );
}

export function editorError(error: unknown): Response {
  if (error instanceof EditorError)
    return json({ error: error.message }, error.status);
  logError("A request failed", error);
  // Provider errors can contain credentials or internal request details.
  return json(
    { error: "The item couldn’t be saved right now. Please try again." },
    503,
  );
}
