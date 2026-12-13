import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { getFunctions, httpsCallable } from "firebase/functions";
import { vapidKey } from "./assistant.json";

export function createReminders(app, auth, ensureAppCheck) {
  const key = "headroom-reminder-device";
  const current = () => auth.currentUser?.uid;
  function device() {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value?.uid === current() ? value?.id : null;
    } catch {
      return null;
    }
  }
  const enabled = () =>
    !!device() && globalThis.Notification?.permission === "granted";
  const cacheName = "headroom-delivery";
  const channel = "/.headroom-reminder-channel";
  let invoke, last, busy;
  async function call(data, uid) {
    if (!uid || current() !== uid) throw Error("auth");
    if (!invoke) {
      ensureAppCheck();
      invoke = httpsCallable(
        getFunctions(app, "europe-west3"),
        "configureReminders",
        { timeout: 10000 },
      );
    }
    return (await invoke(data)).data;
  }
  async function token() {
    const registration = await navigator.serviceWorker.ready;
    return getToken(getMessaging(app), {
      serviceWorkerRegistration: registration,
      vapidKey,
    });
  }
  async function enable() {
    const uid = current();
    if (
      !uid ||
      !auth.currentUser.emailVerified ||
      !globalThis.Notification ||
      !navigator.onLine ||
      !navigator.serviceWorker
    )
      throw Error("unavailable");
    if (
      (await Notification.requestPermission()) !== "granted" ||
      !(await isSupported())
    )
      throw Error("permission");
    const id = device() || crypto.randomUUID();
    const value = await token();
    const cache = await caches.open(cacheName);
    await call({ action: "enable", id, token: value }, uid);
    if (uid !== current()) throw Error("auth");
    localStorage.setItem(key, JSON.stringify({ uid, id }));
    await cache.put(channel, new Response(id));
    last = null;
  }
  async function disable() {
    const uid = current(),
      id = device();
    if (!id) return;
    last = null;
    localStorage.removeItem(key);
    await caches.delete(cacheName).catch(() => {});
    const registration = await navigator.serviceWorker
      ?.getRegistration()
      .catch(() => null);
    if (registration) {
      const sub = await registration.pushManager
        ?.getSubscription()
        .catch(() => null);
      await sub?.unsubscribe().catch(() => {});
      const notices = await registration.getNotifications?.().catch(() => []);
      for (const notice of notices || [])
        if (notice.tag.startsWith("headroom-bill-")) notice.close();
    }
    if (navigator.onLine)
      await call({ action: "disable", id }, uid).catch(() => {});
  }
  async function refresh(bills, revision) {
    const uid = current();
    if (!uid || !revision || !navigator.onLine) return;
    if (device() && !enabled()) await disable();
    const id = device() || null;
    const stamp = JSON.stringify([uid, id, revision]);
    if (stamp === last) return;
    if (busy?.stamp === stamp) return busy.promise;
    const work = async () => {
      if (!id && !(await call({ action: "status" }, uid)).enabled) return;
      const dates = [
        ...new Set(bills.filter((b) => !b[3]).map((b) => b[2])),
      ].sort();
      const data = { action: "refresh", dates, revision };
      if (id) {
        data.id = id;
        data.token = await token();
        if (device() !== id) return;
      }
      const result = await call(data, uid);
      if (id && !result.enabled) {
        await disable();
        throw Error("revoked");
      }
      if (result.enabled) last = stamp;
    };
    const promise = work();
    busy = { stamp, promise };
    try {
      await promise;
    } finally {
      if (busy?.promise === promise) busy = null;
    }
  }
  return { enabled, enable, disable, refresh };
}
