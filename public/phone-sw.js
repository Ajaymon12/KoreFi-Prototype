// The staff phone app's alerts (components/moncafe/mobile/staffAlerts). It keeps no pages or data on the phone.
self.addEventListener("push", (event) => {
  let a = {};
  try {
    a = event.data ? event.data.json() : {};
  } catch {}
  event.waitUntil(self.registration.showNotification(a.title || "KoreFi", { body: a.body || "", tag: a.chat, icon: "/phone/icon-192.png", data: { chat: a.chat } }));
});
// Opens the chat it's about.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const chat = event.notification.data && event.notification.data.chat;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const app = open.find((c) => new URL(c.url).pathname === "/mobile");
      if (!app) return self.clients.openWindow("/mobile" + (chat ? "?chat=" + encodeURIComponent(chat) : ""));
      app.postMessage({ chat });
      return app.focus();
    }),
  );
});
