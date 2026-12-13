import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { getFirestore } from "firebase-admin/firestore";
import {
  alarms,
  configure,
  configureReminders,
  deliver,
} from "../reminders.js";

const week = Date.parse("2026-12-25T07:00:00Z"),
  two = Date.parse("2026-12-30T07:00:00Z");
test("Windhoek times, deduplication and expiry", () => {
  assert.deepEqual(alarms(["2027-01-01", "2027-01-01"], week), [week, two]);
  assert.deepEqual(alarms(["2027-01-01"], week + 15 * 3600000), [two]);
  assert.deepEqual(alarms(["2027-01-01"], two + 15 * 3600000), []);
});
test("verification, date and metadata validation", async () => {
  await assert.rejects(configureReminders.run({}), { code: "unauthenticated" });
  await assert.rejects(configureReminders.run({ auth: { token: {} } }), {
    code: "permission-denied",
  });
  for (const input of [
    { dates: ["2027-02-31"] },
    { dates: [], name: "private" },
  ]) {
    await assert.rejects(
      configure("test", {
        action: "refresh",
        revision: crypto.randomUUID(),
        ...input,
      }),
      { code: "invalid-argument" },
    );
  }
});
test("worker ignores expired, foreign and revoked pushes", async () => {
  const handlers = {},
    shown = [];
  let channel = "local";
  runInNewContext(
    readFileSync(new URL("../../dist/push.js", import.meta.url), "utf8"),
    {
      self: {
        addEventListener: (name, fn) => (handlers[name] = fn),
        registration: {
          showNotification: (title, detail) => shown.push({ title, detail }),
        },
      },
      caches: {
        open: async () => ({
          match: async () => (channel ? new Response(channel) : undefined),
        }),
      },
    },
  );
  async function push(id, until = Date.now() + 60000) {
    let work;
    handlers.push({
      data: {
        json: () => ({
          data: { type: "headroom-bills", channel: id, until: String(until) },
        }),
      },
      waitUntil: (p) => (work = p),
    });
    await work;
  }
  await push("foreign");
  await push("local", 1);
  await push("local");
  channel = null;
  await push("local");
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "Headroom");
});
const useEmulator =
  process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8082" &&
  process.env.GCLOUD_PROJECT === "demo-headroom";
test(
  "Firestore claims, idempotency, paid cancellation, retries and revocation",
  { skip: !useEmulator },
  async () => {
    const db = getFirestore();
    const uid = crypto.randomUUID(),
      tracker = db.doc("users/" + uid + "/sync/current"),
      config = db.doc("billReminders/" + uid);
    const id = crypto.randomUUID(),
      revision = crypto.randomUUID(),
      token = "a".repeat(140);
    const refresh = { action: "refresh", revision, dates: ["2027-01-01"] };
    const messages = [];
    const send = async (m) => messages.push(m);
    try {
      await tracker.set({ id: revision });
      await configure(uid, { action: "enable", id, token }, week);
      await configure(uid, refresh, week);
      await Promise.all([
        deliver(uid, id, week, send, week),
        deliver(uid, id, week, send, week),
      ]);
      await configure(uid, refresh, week);
      await deliver(uid, id, week, send, week);
      assert.equal(messages.length, 1);
      assert.deepEqual(Object.keys(messages[0].data), [
        "type",
        "channel",
        "until",
      ]);
      assert.equal((await config.get()).data().next, two);
      await tracker.set({ id: crypto.randomUUID() });
      await deliver(uid, id, two, send, two);
      assert.equal(messages.length, 1);
      await assert.rejects(configure(uid, refresh, two), {
        code: "failed-precondition",
      });
      await tracker.set({ id: revision });
      await configure(uid, { ...refresh, dates: [] }, two);
      await deliver(uid, id, two, send, two);
      assert.equal(messages.length, 1);
      await configure(uid, refresh, two);
      await deliver(
        uid,
        id,
        two,
        async () => {
          throw new Error("transient");
        },
        two,
      );
      assert.equal((await config.get()).data().next, two);
      await deliver(uid, id, two, send, two);
      assert.equal(messages.length, 2);
      await configure(uid, { action: "disable", id }, two);
      assert.equal((await config.get()).exists, false);
      assert.equal(
        (await configure(uid, { ...refresh, id, token }, two)).enabled,
        false,
      );
    } finally {
      await tracker.delete();
      await config.delete();
    }
  },
);
