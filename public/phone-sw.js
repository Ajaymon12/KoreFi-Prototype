// The phone app's notifications (components/moncafe/mobile/staffAlerts), also while it's closed. It keeps no pages or data on the phone.
// `chat`: the chat it's about, for staff. `stock`: the outlet that was counted, for managers.
self.addEventListener("push", (event) => {
  let a = {};
  try {
    a = event.data ? event.data.json() : {};
  } catch {}
  const tag = a.tag || a.chat;
  event.waitUntil(self.registration.showNotification(a.title || "KoreFi", { body: a.body || "", tag, renotify: !!tag, icon: "/phone/icon-192.png", data: { chat: a.chat, stock: a.stock } }));
});
// Opens what it's about.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { chat, stock } = event.notification.data || {};
  const at = stock ? "?stock=" + encodeURIComponent(stock) : chat ? "?chat=" + encodeURIComponent(chat) : "";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const app = open.find((c) => new URL(c.url).pathname === "/mobile");
      if (!app) return self.clients.openWindow("/mobile" + at);
      app.postMessage({ chat, stock });
      return app.focus();
    }),
  );
});
