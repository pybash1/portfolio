import type { APIRoute } from "astro";
import { requireOwner } from "../../../server/inspo/auth";
import {
  EditorError,
  editorError,
  json,
  readJson,
  sameOrigin,
} from "../../../server/inspo/http";
import { makeUrlPreview } from "../../../server/inspo/preview";
import { normalizeItemUrl } from "../../../lib/inspo";
import { itemStore } from "../../../server/inspo/store";

export const prerender = false;
export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    sameOrigin(request);
    requireOwner(cookies);
    const body = await readJson(request, 4096);
    if (
      typeof body !== "object" ||
      body === null ||
      !("url" in body) ||
      typeof body.url !== "string" ||
      body.url.length > 2048
    )
      throw new EditorError("Enter a valid website URL.");
    let url: string;
    try {
      url = normalizeItemUrl(body.url).href;
    } catch {
      throw new EditorError("Enter a valid website URL.");
    }
    await itemStore().requireNewUrl(url);
    return json(await makeUrlPreview(body.url, request.signal));
  } catch (error) {
    return editorError(error);
  }
};
