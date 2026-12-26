/* Our Journey service worker：app shell 快取 + Web Push */
const CACHE = 'our-journey-v101';
const SHELL = [
  './', './index.html', './css/styles.css', './js/app.js', './js/utils.js',
  './js/stickers.js', './js/vendor/supabase-js-2.120.1.js', './manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Supabase 相片：快取優先，第二次開即刻顯示（連結本身有簽名保護）。
  // 只快取相片縮圖；影片/分段檔案太大，快取會令下載失敗，唔好經 SW。
  if (url.hostname.endsWith('.supabase.co') && url.pathname.includes('/storage/v1/object/sign/')
      && /\.(?:jpe?g|png|webp|gif)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open('our-journey-photos').then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone()).catch(() => {});
        return res;
      }),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  // 快取優先、背景更新：開 app 即刻有畫面，唔使等網絡；
  // 新版本喺背景下載，下次開 app 就係新版（檔案名有 ?v= 版本號）。
  if (request.mode === 'navigate' || /\.(?:js|css)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request, { ignoreSearch: request.mode === 'navigate' }).then((hit) => {
        const update = fetch(request).then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
          return res;
        }).catch(() => hit);
        return hit || update;
      }),
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
      return res;
    })),
  );
});

self.addEventListener('push', (event) => {
  let data = { title: 'Our Journey', body: '有新訊息', url: './' };
  try { data = { ...data, ...event.data.json() }; } catch { /* 用預設 */ }
  if (data.badge && 'setAppBadge' in self.navigator) {
    self.navigator.setAppBadge(data.badge).catch(() => {});
  }
  event.waitUntil(Promise.all([
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => clients.forEach((c) => c.postMessage({ type: 'push-received' }))),
    self.registration.showNotification(data.title, {
    body: data.body,
    icon: 'assets/icons/icon-192.png',
    badge: 'assets/icons/icon-192.png',
    data: { url: data.url || './' },
    }),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './?tab=chat', self.location.href).href;
  const tab = new URL(target).searchParams.get('tab') || 'chat';
  // 撳咗一個訊息通知入去睇，其他訊息通知一併清走；
  // 日曆同家務提醒未睇，唔好跟住消失。
  if (tab === 'chat') {
    event.waitUntil(
      self.registration.getNotifications()
        .then((list) => list.forEach((n) => {
          const nTab = new URL(n.data?.url || './?tab=chat', self.location.href)
            .searchParams.get('tab') || 'chat';
          if (nTab === 'chat') n.close();
        }))
        .catch(() => {}),
    );
  }
  event.waitUntil((async () => {
    // 存低要去邊個分頁；app 開住嗰陣 iOS 有時唔派 postMessage/navigate，
    // app 返到前景嗰陣會自己嚟攞。
    try {
      const cache = await caches.open('our-journey-pending');
      await cache.put('./pending-tab', new Response(JSON.stringify({ tab, at: Date.now() })));
    } catch { /* ignore */ }
    try { new BroadcastChannel('our-journey').postMessage({ type: 'open-tab', tab }); } catch { /* ignore */ }
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    {
      for (const client of clients) {
        if (client.url.startsWith(new URL('./', self.location.href).href) && 'focus' in client) {
          client.postMessage({ type: 'open-tab', tab });
          // iOS 有時 postMessage 會漏；直接 navigate 去聊天連結最穩陣。
          if ('navigate' in client) {
            return client.navigate(target)
              .then((c) => (c || client).focus())
              .catch(() => client.focus());
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }
  })());
});
