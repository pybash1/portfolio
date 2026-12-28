/** Card-sized copies of the inspo board's images, resized by Vercel's image
 * optimizer. Also read by astro.config.mjs, which allows these sizes there. */
export const thumbnails = {
  sizes: [640, 960],
  domains: ["cdn.pybash.xyz"],
  formats: ["image/webp" as const],
  minimumCacheTTL: 31536000,
};

/** The smaller copies of an image, or undefined where they can't be made
 * (in development, and for images hosted elsewhere). */
export function thumbnailSrcSet(src: string): string | undefined {
  if (!import.meta.env.PROD || !URL.canParse(src)) return undefined;
  if (!thumbnails.domains.includes(new URL(src).hostname)) return undefined;

  return thumbnails.sizes
    .map(
      (width) =>
        `/_vercel/image?url=${encodeURIComponent(src)}&w=${width}&q=75 ${width}w`,
    )
    .join(", ");
}
