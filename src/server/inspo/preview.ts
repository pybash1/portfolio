import {
  mediaLink,
  normalizeItemUrl,
  safeEmbedUrl,
  socialEmbed,
  type UrlDraft,
  type UrlPreview,
} from "../../lib/inspo";
import { EditorError } from "./http";
import { fetchDeadline, fetchPublicPage, publicTarget } from "./publicFetch";
import { sign, validSignature } from "./auth";

function decodeHtmlTitle(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
  };
  return value.replace(
    /&(?:amp|quot|apos|lt|gt|#(?:x[\da-f]+|\d+));/gi,
    (entity) => {
      const key = entity.slice(1, -1).toLowerCase();
      if (!key.startsWith("#")) return named[key] ?? entity;

      const hex = key[1] === "x";
      const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : "\ufffd";
    },
  );
}

async function pageTitle(
  url: string,
  fallback: string,
  signal: AbortSignal,
): Promise<string> {
  const body = await fetchPublicPage(url, signal);
  const title = body
    .toString("utf8")
    .match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    ?.replace(/\s+/g, " ")
    .trim();
  return decodeHtmlTitle(title || fallback).slice(0, 180);
}

export async function makeUrlPreview(
  value: string,
  cancelled: AbortSignal,
): Promise<UrlPreview> {
  const signal = fetchDeadline(cancelled);
  const { url } = await publicTarget(value, signal);
  const host = url.hostname.replace(/^www\./, "");
  const draft: UrlDraft = {
    url: url.href,
    title: host,
    kind: "website",
    description: "",
    expiresAt: Date.now() + 30 * 60_000,
  };
  let warning: string | undefined;
  const media = mediaLink(url.href);
  const social = socialEmbed(url.href);
  if (media?.provider === "youtube") {
    draft.kind = "youtube";
    draft.embed = {
      url: `https://www.youtube-nocookie.com/embed/${media.id}`,
      label: "YouTube",
    };
    draft.image = {
      src: `https://i.ytimg.com/vi/${media.id}/hqdefault.jpg`,
      alt: "YouTube video preview",
      aspectRatio: 16 / 9,
    };
  } else if (media) {
    draft.kind = "music";
    draft.embed = {
      url: `https://open.spotify.com/embed/${media.id}`,
      label: "Spotify",
      height: 352,
    };
  } else if (host === "soundcloud.com") {
    draft.kind = "music";
    draft.embed = {
      url: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}`,
      label: "SoundCloud",
      height: 166,
    };
  } else if (host === "figma.com" && /^\/(file|design)\//.test(url.pathname)) {
    draft.kind = "figma";
    draft.embed = {
      url: `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url.href)}`,
      label: "Figma",
    };
  } else if (safeEmbedUrl(url.href) || social) {
    draft.kind = "embed";
    draft.embed = {
      url: social?.url ?? url.href,
      label: social ? (social.provider === "github" ? "GitHub" : "X") : host,
    };
  } else if (/\.(mp4|webm|ogg)$/i.test(url.pathname)) {
    draft.kind = "video";
    draft.mediaSrc = url.href;
  } else if (/\.(mp3|m4a|wav|flac)$/i.test(url.pathname)) {
    draft.kind = "music";
    draft.mediaSrc = url.href;
  }

  if (!draft.mediaSrc) {
    try {
      draft.title = await pageTitle(url.href, host, signal);
    } catch (error) {
      if (cancelled.aborted) throw error;
      warning = "The title couldn’t be fetched. You can enter one below.";
    }
  }
  return {
    draft,
    signature: sign(JSON.stringify(draft)),
    ...(warning ? { warning } : {}),
  };
}

export function verifyUrlPreview(preview: UrlPreview, url: string): UrlDraft {
  if (
    !preview?.draft ||
    !validSignature(JSON.stringify(preview.draft), preview.signature) ||
    preview.draft.expiresAt < Date.now() ||
    normalizeItemUrl(url).href !== preview.draft.url
  ) {
    throw new EditorError(
      "This preview expired or changed. Fetch it again before adding the item.",
    );
  }
  return preview.draft;
}
