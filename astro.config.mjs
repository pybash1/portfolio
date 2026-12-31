import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import { embedPaths } from "./src/lib/inspo";
import { thumbnails } from "./src/lib/thumbnails";
import tailwindcss from "@tailwindcss/vite";

// Astro allows the scripts it bundles by their hashes, but not `is:inline` ones.
const inlineScriptHashes = globSync("src/**/*.astro").flatMap((file) =>
  [
    ...readFileSync(file, "utf8").matchAll(
      /<script is:inline>([\s\S]*?)<\/script>/g,
    ),
  ].map(
    ([, script]) =>
      /** @type {const} */ (
        `sha256-${createHash("sha256").update(script).digest("base64")}`
      ),
  ),
);

const hosts = (/** @type {string[]} */ names) =>
  names.map((name) => `https://${name}`).join(" ");

// https://astro.build/config
export default defineConfig({
  site: "https://pybash.xyz",
  trailingSlash: "never",
  integrations: [react()],
  adapter: vercel({ maxDuration: 60, imagesConfig: thumbnails }),
  // There is no Markdown here, and Astro's highlighter for it doesn't suit the policy.
  markdown: { syntaxHighlight: false },
  // Built pages only: `astro dev` sends no policy. The headers every response
  // carries, frame-ancestors among them, are in vercel.json.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "base-uri 'none'",
        "object-src 'none'",
        "form-action 'self'",
        // The board's images can be hosted anywhere.
        "img-src 'self' data: https:",
        "media-src 'self' https:",
        `font-src 'self' ${hosts(thumbnails.domains)}`,
        `frame-src ${hosts(Object.keys(embedPaths))}`,
      ],
      scriptDirective: {
        resources: ["'self'"],
        hashes: inlineScriptHashes,
      },
      styleDirective: {
        resources: [
          { resource: "'self'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
