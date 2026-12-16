/* BloodLink service worker: shows web push notifications and opens the app on click. */
self.addEventListener('push', (event) => {
  let data = { title: 'BloodLink', body: '', url: '/' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // keep defaults
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      data: { url: data.url },
      icon: '/icon.svg',
      badge: '/icon.svg',
      lang: 'fr'
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((t) => t.url.startsWith(self.location.origin));
      if (tab) return tab.navigate(url).then((t) => t && t.focus());
      return self.clients.openWindow(url);
    })
  );
});
