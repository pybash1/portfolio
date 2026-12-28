import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import { thumbnails } from "./src/lib/thumbnails";
import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://pybash.xyz",
  trailingSlash: "never",
  integrations: [react()],
  adapter: vercel({ maxDuration: 60, imagesConfig: thumbnails }),
  vite: {
    plugins: [tailwindcss()],
  },
});
