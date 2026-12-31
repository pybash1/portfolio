import type { APIRoute } from "astro";
import {
  EditorError,
  env,
  json,
  logError,
  sameOrigin,
} from "../../server/inspo/http";

export const prerender = false;

const counterKey = "pybash-xyz-visitors-349b8b1973";

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    sameOrigin(request);
    const seen = cookies.get("portfolio-visitor-2")?.value === "1";
    // Visits while developing, or to preview deployments, are not counted.
    const counts =
      import.meta.env.PROD && env("VERCEL_ENV") !== "preview" && !seen;
    const action = counts ? "hit" : "get";
    const response = await fetch(
      `https://countapi.mileshilliard.com/api/v1/${action}/${counterKey}`,
      { signal: AbortSignal.timeout(4_000), cache: "no-store" },
    );
    if (!response.ok) throw new Error("Counter unavailable");

    const result: unknown = await response.json();
    const count = (result as { value?: unknown }).value;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
      throw new Error("Invalid counter response");

    if (counts) {
      cookies.set("portfolio-visitor-2", "1", {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 400,
      });
    }

    return json({ count });
  } catch (error) {
    if (error instanceof EditorError)
      return json({ error: error.message }, error.status);
    logError("The visitor count couldn’t be read", error);
    return json({ error: "Visitor count unavailable." }, 503);
  }
};
