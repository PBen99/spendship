// Spec 010: Web Push. Imported into the generated service worker (`workbox.importScripts` in
// vite.config.ts). A push is always shown: browsers end subscriptions that receive silent pushes.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // A push without JSON still shows something.
  }
  event.waitUntil(
    (async () => {
      // An open app refreshes its bell and list.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) w.postMessage({ type: "spendship:notice" });
      await self.registration.showNotification(data.title || "Spendship", {
        body: data.body || "",
        tag: data.tag,
        icon: "/pwa-192.png",
        data: { id: data.id, url: data.url || "/notifications" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { id, url } = event.notification.data || {};
  event.waitUntil(
    (async () => {
      if (id) {
        await fetch("/api/notifications/read", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: [id] }),
        }).catch(() => {});
      }
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (open) {
        await open.focus();
        open.postMessage({ type: "spendship:open", url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
