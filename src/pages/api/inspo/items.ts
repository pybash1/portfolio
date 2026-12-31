import type { APIRoute } from "astro";
import { requireOwner } from "../../../server/inspo/auth";
import { createItem } from "../../../server/inspo/create";
import {
  editorError,
  json,
  readJson,
  sameOrigin,
} from "../../../server/inspo/http";
import {
  availableInspoItems,
  itemsCacheTag,
  itemStore,
} from "../../../server/inspo/store";

export const prerender = false;
export const GET: APIRoute = async ({ url, cookies }) => {
  try {
    // The owner's open board asks what changed since the version it has, past
    // any cache: it must not lose what they just added to an older copy.
    const known = url.searchParams.get("since");
    if (known !== null) {
      requireOwner(cookies);
      const store = itemStore();
      const version = await store.version();
      const changes = version === known ? { version } : await store.read();
      // It asks every minute: a chance to retry deletions.
      await store.cleanUpAssets();
      return json(changes);
    }
    const response = json(await availableInspoItems());
    // Everyone else gets the same items, so Vercel's edge can answer.
    response.headers.set("Vercel-CDN-Cache-Control", "max-age=60");
    response.headers.set("Vercel-Cache-Tag", itemsCacheTag);
    return response;
  } catch (error) {
    return editorError(error);
  }
};
export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    sameOrigin(request);
    requireOwner(cookies);
    const item = await createItem(await readJson(request), request.signal);
    return json({ item }, 201);
  } catch (error) {
    return editorError(error);
  }
};
