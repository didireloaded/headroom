// FCM data-only messages. Don't display a stale message after sign-out or re-enrollment.
self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json()?.data;
  } catch {
    return;
  }
  if (
    data?.type !== "headroom-bills" ||
    !data.channel ||
    !(Number(data.until) > Date.now())
  )
    return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open("headroom-delivery");
      const channel = await cache.match("/.headroom-reminder-channel");
      if (!channel || (await channel.text()) !== data.channel) return;
      await self.registration.showNotification("Headroom", {
        body: "You have upcoming bills. Open Headroom to review them.",
        tag: "headroom-bill-" + data.until,
        icon: "/192.png",
        renotify: false,
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  if (!event.notification.tag.startsWith("headroom-bill-")) return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find(
        (w) => new URL(w.url).origin === self.location.origin,
      );
      if (existing) return existing.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
