import { createHash } from "node:crypto";
import { dangerouslyDeleteByTag } from "@vercel/functions";
import { asc, count, eq, max, sql, DrizzleQueryError } from "drizzle-orm";
import { database } from "../db/client";
import { discardedAssets, inspoItems } from "../db/schema";
import type { InspoItem } from "../../components/inspo/types";
import { itemUrlKey, type Collection } from "../../lib/inspo";
import { EditorError, env, logError } from "./http";
import {
  deleteInspoAsset,
  inspoAssetKey,
  purgeInspoAsset,
  uploadInspoAsset,
} from "./s3Assets";

export interface ItemStore {
  read(): Promise<Collection>;
  /** The version `read` would give now, without reading the items. */
  version(): Promise<string>;
  find(id: string): Promise<InspoItem | undefined>;
  /** Refuses a URL that an item on the board already has. */
  requireNewUrl(url: string): Promise<void>;
  add(item: InspoItem): Promise<InspoItem>;
  remove(id: string): Promise<void>;
  asset(bytes: Buffer, extension: string, contentType: string): Promise<string>;
  discardAsset(src: string): Promise<void>;
  /** Deletes discarded media from storage and caches. What fails is kept for the next call. */
  cleanUpAssets(): Promise<void>;
}

export function storageConfigured(): boolean {
  return !!env("DATABASE_URL");
}

/** On every edge-cached response that lists the items. */
export const itemsCacheTag = "inspo-items";

const SHARED_READ_MS = 15_000;
let sharedRead: { at: number; collection: Promise<Collection> } | null = null;

/** Return only public collection data, and never include provider errors in responses.
 * Anyone can ask for it, and a made-up query string gets past the edge cache, so
 * requests share one read (or one failure) for a while. */
export async function availableInspoItems(): Promise<Collection> {
  try {
    if (!sharedRead || Date.now() - sharedRead.at >= SHARED_READ_MS) {
      const collection = (async () => itemStore().read())();
      collection.catch((error) =>
        logError("The board couldn’t be read", error),
      );
      sharedRead = { at: Date.now(), collection };
    }
    return await sharedRead.collection;
  } catch {
    throw new EditorError("Homelab is down", 503);
  }
}

/** Everyone's next page or list has the items as they are now. */
async function refreshSharedItems() {
  sharedRead = null;
  try {
    await dangerouslyDeleteByTag(itemsCacheTag);
  } catch (error) {
    logError("Cached item lists couldn’t be purged", error);
  }
}

// PostgreSQL store

/** Items are only added or deleted, and ordinals are never reused, so how many
 * there are and the newest one's ordinal tell any two collections apart. */
const versionOf = (total: number, newest: number | null | undefined) =>
  `${total}-${newest ?? 0}`;

/** Every media URL an item points at. */
function mediaSources(item: InspoItem): string[] {
  return [
    "image" in item ? item.image?.src : undefined,
    item.kind === "font" ? item.font.src : undefined,
    "mediaSrc" in item ? item.mediaSrc : undefined,
  ].filter((src): src is string => !!src);
}

/** The page an item came from, wherever its kind keeps it. */
const itemUrl = (item: InspoItem) =>
  item.source?.url ??
  (item.kind === "tweet" ? item.url : undefined) ??
  ("embed" in item ? item.embed?.url : undefined);

/** Unique hashes keep long URLs out of PostgreSQL's B-tree index size limit. */
function urlSource(url: string) {
  const sourceKey = itemUrlKey(url);
  return {
    sourceKey,
    sourceHash: createHash("sha256").update(sourceKey).digest("hex"),
  };
}

const duplicateUrl = () =>
  new EditorError("That URL is already on the board.", 409);

export function itemStore(): ItemStore {
  if (!storageConfigured())
    throw new EditorError("Publishing has not been configured yet.", 503);
  const db = database();
  return {
    async read() {
      const rows = await db
        .select({ item: inspoItems.item, ordinal: inspoItems.ordinal })
        .from(inspoItems)
        .orderBy(asc(inspoItems.ordinal));
      return {
        items: rows.map((row) => row.item),
        version: versionOf(rows.length, rows.at(-1)?.ordinal),
      };
    },
    async version() {
      const [row] = await db
        .select({ total: count(), newest: max(inspoItems.ordinal) })
        .from(inspoItems);
      return versionOf(row!.total, row!.newest);
    },
    async find(id) {
      const [row] = await db
        .select({ item: inspoItems.item })
        .from(inspoItems)
        .where(eq(inspoItems.id, id))
        .limit(1);
      return row?.item;
    },
    async requireNewUrl(url) {
      const [existing] = await db
        .select({ id: inspoItems.id })
        .from(inspoItems)
        .where(eq(inspoItems.sourceHash, urlSource(url).sourceHash))
        .limit(1);
      if (existing) throw duplicateUrl();
    },
    async add(item) {
      const url = itemUrl(item);
      try {
        const inserted = await db
          .insert(inspoItems)
          .values({
            id: item.id,
            ...(url ? urlSource(url) : {}),
            item,
          })
          .onConflictDoNothing({ target: inspoItems.id })
          .returning({ item: inspoItems.item });
        if (inserted[0]) {
          await refreshSharedItems();
          return inserted[0].item;
        }
        const existing = await this.find(item.id);
        if (existing) return existing;
        throw new EditorError(
          "This item changed while saving. Please try again.",
          409,
        );
      } catch (error) {
        const cause = error instanceof DrizzleQueryError ? error.cause : error;
        if (
          typeof cause === "object" &&
          cause !== null &&
          "code" in cause &&
          cause.code === "23505" &&
          "constraint" in cause &&
          cause.constraint === "items_source_hash_key"
        ) {
          throw duplicateUrl();
        }
        throw error;
      }
    },
    async remove(id) {
      // Storage can't join the transaction, so its files are only noted here:
      // a failure leaves a stray file, never a public item without its media.
      await db.transaction(async (tx) => {
        const [removed] = await tx
          .delete(inspoItems)
          .where(eq(inspoItems.id, id))
          .returning({ item: inspoItems.item });
        const sources = removed ? mediaSources(removed.item) : [];
        if (sources.length)
          await tx
            .insert(discardedAssets)
            .values(sources.map((src) => ({ src })));
      });
      await refreshSharedItems();
      await this.cleanUpAssets();
    },
    asset: uploadInspoAsset,
    async discardAsset(src) {
      try {
        await db.insert(discardedAssets).values({ src });
      } catch (error) {
        // The item may have been saved after all, so its file is left alone.
        logError("Unused media couldn’t be queued for deletion", error);
        return;
      }
      await this.cleanUpAssets();
    },
    async cleanUpAssets() {
      // Only the deployed site can purge its caches, so the queue waits for it.
      if (!env("VERCEL")) return;
      try {
        const discarded = await db
          .select({
            id: discardedAssets.id,
            src: discardedAssets.src,
            // Leave files another item still points at.
            used: sql<boolean>`EXISTS (SELECT 1 FROM ${inspoItems} WHERE ${inspoItems.item}->'image'->>'src' = ${discardedAssets.src} OR ${inspoItems.item}->'font'->>'src' = ${discardedAssets.src} OR ${inspoItems.item}->>'mediaSrc' = ${discardedAssets.src})`,
          })
          .from(discardedAssets)
          .orderBy(asc(discardedAssets.id));
        const results = await Promise.allSettled(
          discarded.map(async ({ id, src, used }) => {
            const key = used ? null : inspoAssetKey(src);
            if (key) {
              await deleteInspoAsset(key);
              await purgeInspoAsset(src);
            }
            await db.delete(discardedAssets).where(eq(discardedAssets.id, id));
          }),
        );
        const failed = results.filter((result) => result.status === "rejected");
        if (failed.length)
          logError(
            `${failed.length} media deletions failed and will be retried`,
            failed[0]!.reason,
          );
      } catch (error) {
        logError("Media cleanup failed and will be retried", error);
      }
    },
  };
}
