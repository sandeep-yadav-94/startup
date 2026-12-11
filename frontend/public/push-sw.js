self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    console.error("Could not parse push notification payload:", error);
  }

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const hasVisibleClient = clients.some((client) => client.visibilityState === "visible");

    const data = payload && typeof payload === "object" ? payload : {};
    await self.registration.showNotification(
      typeof data.title === "string" ? data.title : "ProneX",
      {
        body: typeof data.body === "string" ? data.body : "You have a new order update.",
        tag: typeof data.tag === "string" ? data.tag : undefined,
        data: { url: typeof data.url === "string" ? data.url : "/" },
        silent: hasVisibleClient,
      },
    );
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    typeof event.notification.data?.url === "string" ? event.notification.data.url : "/",
    self.location.origin,
  );
  if (target.origin !== self.location.origin) return;

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.navigate(target.href);
      await client.focus();
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
