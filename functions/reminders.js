import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onDocumentDeleted } from "firebase-functions/v2/firestore";
import { z } from "genkit";

const region = "europe-west3",
  hour = 3600000,
  day = 24 * hour;
const app = getApps()[0] || initializeApp();
const db = getFirestore(app);
const device = {
  id: z.string().uuid(),
  token: z.string().regex(/^[a-zA-Z0-9_:-]{32,4096}$/),
};
const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine(
    (s) =>
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s,
  );
const refresh = {
  action: z.literal("refresh"),
  revision: z.string().uuid(),
  dates: z.array(date).max(1500),
};
const schema = z.union([
  z.object({ action: z.literal("status") }).strict(),
  z.object({ action: z.literal("enable"), ...device }).strict(),
  z.object({ action: z.literal("disable"), id: device.id }).strict(),
  z.object(refresh).strict(),
  z.object({ ...refresh, ...device }).strict(),
]);
const config = (uid) => db.collection("billReminders").doc(uid);
const tracker = (uid) => db.doc("users/" + uid + "/sync/current");

// 09:00 Africa/Windhoek (UTC+2, no DST). Coalesce bills due on the same reminder day.
export function alarms(dates, now) {
  const times = dates.flatMap((d) =>
    [7, 2].map((lead) => Date.parse(d) - day * lead + 7 * hour),
  );
  return [...new Set(times)]
    .filter((t) => t + 15 * hour > now)
    .sort((a, b) => a - b);
}
function write(tx, ref, plan, now) {
  if (!plan.devices.length) {
    tx.delete(ref);
    return;
  }
  plan.times = plan.times.filter(
    (t) => t + 15 * hour > now && plan.devices.some((d) => d.sent !== t),
  );
  plan.next = plan.times[0] ?? null;
  tx.set(ref, plan);
}
export async function configure(uid, request, now = Date.now()) {
  const result = schema.safeParse(request);
  if (!result.success)
    throw new HttpsError("invalid-argument", "Check the reminder settings.");
  const data = result.data;
  const ref = config(uid);
  return db.runTransaction(async (tx) => {
    const plan = (await tx.get(ref)).data() || {
      devices: [],
      times: [],
      revision: null,
    };
    if (data.action === "status") return { enabled: !!plan.devices.length };
    if (data.action === "disable") {
      plan.devices = plan.devices.filter((d) => d.id !== data.id);
      write(tx, ref, plan, now);
      return { enabled: false };
    }
    const revision = (await tx.get(tracker(uid))).data()?.id;
    if (!revision || (data.action === "refresh" && data.revision !== revision))
      throw new HttpsError("failed-precondition", "Sync your tracker first.");
    const existing = plan.devices.find((d) => d.id === data.id);
    if (
      data.action === "refresh" &&
      (!plan.devices.length || (data.id && !existing))
    )
      return { enabled: false };
    if (data.id) {
      plan.devices = plan.devices.filter(
        (d) => d.id !== data.id && d.token !== data.token,
      );
      if (plan.devices.length >= 8)
        throw new HttpsError(
          "resource-exhausted",
          "Remove an old device first.",
        );
      plan.devices.push({
        id: data.id,
        token: data.token,
        sent: existing?.sent ?? null,
      });
    }
    if (data.action === "refresh") {
      plan.times = alarms(data.dates, now);
      plan.revision = revision;
    }
    write(tx, ref, plan, now);
    return { enabled: true };
  });
}
export const configureReminders = onCall(
  { region, enforceAppCheck: true, maxInstances: 2 },
  async ({ auth, data }) => {
    if (!auth) throw new HttpsError("unauthenticated", "Sign in first.");
    if (!auth.token.email_verified)
      throw new HttpsError("permission-denied", "Verify your email.");
    return configure(auth.uid, data);
  },
);

// Claim each delivery once before sending. Re-check the tracker and device inside
// the transaction, so an old queue item cannot send after a successful sync.
export async function deliver(uid, deviceId, at, send, now = Date.now()) {
  const ref = config(uid);
  const device = await db.runTransaction(async (tx) => {
    const plan = (await tx.get(ref)).data();
    const target = plan?.devices.find((d) => d.id === deviceId);
    if (!target || target.sent === at || plan.next !== at || at > now) return;
    if (at + 15 * hour <= now) {
      write(tx, ref, plan, now);
      return;
    }
    const current = (await tx.get(tracker(uid))).data()?.id;
    if (!current) {
      tx.delete(ref);
      return;
    }
    if (current !== plan.revision) {
      tx.update(ref, { next: null });
      return;
    }
    target.sent = at;
    write(tx, ref, plan, now);
    return { ...target, revision: plan.revision };
  });
  if (!device) return;
  const until = at + 15 * hour;
  try {
    await send({
      token: device.token,
      data: {
        type: "headroom-bills",
        channel: device.id,
        until: String(until),
      },
      webpush: {
        headers: { TTL: String(Math.max(0, Math.floor((until - now) / 1000))) },
      },
    });
  } catch (error) {
    const invalid = [
      "messaging/registration-token-not-registered",
      "messaging/invalid-registration-token",
      "messaging/invalid-argument",
    ].includes(error.code);
    await db.runTransaction(async (tx) => {
      const plan = (await tx.get(ref)).data();
      const current = plan?.devices.find(
        (d) => d.id === device.id && d.token === device.token && d.sent === at,
      );
      if (!current) return;
      if (invalid) plan.devices = plan.devices.filter((d) => d !== current);
      else if (
        device.revision === plan.revision &&
        plan.revision === (await tx.get(tracker(uid))).data()?.id
      ) {
        current.sent = null;
        plan.times = [at, ...plan.times.filter((t) => t !== at)];
      }
      write(tx, ref, plan, now);
    });
  }
}
export const sendBillReminders = onSchedule(
  {
    schedule: "every 15 minutes",
    timeZone: "Africa/Windhoek",
    region,
    maxInstances: 1,
    timeoutSeconds: 300,
  },
  async () => {
    const now = Date.now();
    const list = await db
      .collection("billReminders")
      .where("next", ">", 0)
      .where("next", "<=", now)
      .limit(250)
      .get();
    for (const doc of list.docs) {
      const { devices, next } = doc.data();
      for (const d of devices)
        await deliver(doc.id, d.id, next, (message) =>
          getMessaging(app).send(message),
        );
    }
  },
);
export const clearBillReminders = onDocumentDeleted(
  { region, document: "users/{uid}/sync/current", retry: true },
  (event) =>
    db.runTransaction(async (tx) => {
      if (!(await tx.get(tracker(event.params.uid))).exists)
        tx.delete(config(event.params.uid));
    }),
);
