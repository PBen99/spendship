import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  resolve: {
    alias: { "@shared": new URL("../server/src/shared", import.meta.url).pathname },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Spendship",
        short_name: "Spendship",
        description: "Theo dõi chi tiêu của bạn và chia sổ với bạn bè.",
        lang: "vi",
        start_url: "/",
        display: "standalone",
        theme_color: "#0066ff",
        background_color: "#f6f7fb",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      // API calls must never be answered by the SPA shell.
      // Images too, so the installed app looks the same offline (spec 004).
      // Web Push handlers (spec 010) live in public/push-sw.js.
      // Profile pictures (spec 018) have a new URL per upload, so a cached one is never stale.
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ["**/*.{js,css,html,png,svg,webp}"],
        importScripts: ["push-sw.js"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/avatars/"),
            handler: "CacheFirst",
            options: { cacheName: "avatars", expiration: { maxEntries: 50 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // Sheet pictures (spec 025): versioned URLs, so a cached copy is never stale.
            urlPattern: ({ url }) => /^\/api\/sheets\/[^/]+\/picture\/\d+$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "sheet-pictures", expiration: { maxEntries: 50 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  server: {
    // `npm run dev:server` serves the API on wrangler's default port.
    proxy: {
      // The server only accepts writes from its own origin (originCheck), so the proxy presents the
      // requests as coming from :8787 instead of the Vite page's :5173.
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
        headers: { origin: "http://localhost:8787" },
      },
    },
  },
});
