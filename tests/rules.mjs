import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc,
  collection,
  limit,
  query,
  getDocs,
  getDoc,
  deleteDoc,
  setDoc,
  Bytes,
  serverTimestamp,
} from "firebase/firestore";
const env = await initializeTestEnvironment({
  projectId: "demo-headroom",
  firestore: {
    host: "127.0.0.1",
    port: 8082,
    rules: readFileSync("firestore.rules", "utf8"),
  },
});
try {
  const user = (id, verified = true) =>
    env.authenticatedContext(id, { email_verified: verified }).firestore();
  const owner = user("owner"),
    foreign = user("other");
  const reminders = doc(owner, "billReminders", "owner");
  await assertFails(getDoc(reminders));
  await assertFails(setDoc(reminders, { devices: [] }));
  const path = "users/owner/backups";
  const ref = (db) => doc(db, path, "test");
  const bytes = (n) => Bytes.fromUint8Array(new Uint8Array(n));
  const data = {
    version: 1,
    createdAt: serverTimestamp(),
    salt: bytes(16),
    iv: bytes(12),
    payload: bytes(64),
  };
  for (const db of [
    foreign,
    env.unauthenticatedContext().firestore(),
    user("owner", false),
  ]) {
    await assertFails(setDoc(ref(db), data));
    await assertFails(getDoc(ref(db)));
    await assertFails(getDocs(query(collection(db, path), limit(1))));
  }
  for (const change of [
    { extra: true },
    { iv: bytes(3) },
    { payload: "plaintext" },
    { version: 2 },
    { createdAt: 0 },
  ])
    await assertFails(setDoc(ref(owner), { ...data, ...change }));
  await assertSucceeds(setDoc(ref(owner), data));
  await assertFails(setDoc(ref(owner), data));
  await assertSucceeds(getDoc(ref(owner)));
  await assertSucceeds(getDocs(query(collection(owner, path), limit(1))));
  await assertFails(getDocs(collection(owner, path)));
  await assertFails(deleteDoc(ref(foreign)));
  await assertSucceeds(deleteDoc(ref(owner)));
  const current = (db) => doc(db, "users/owner/sync/current");
  const state = { ...data, id: crypto.randomUUID(), parent: null };
  for (const db of [
    foreign,
    env.unauthenticatedContext().firestore(),
    user("owner", false),
  ]) {
    await assertFails(setDoc(current(db), state));
    await assertFails(getDoc(current(db)));
  }
  await assertSucceeds(setDoc(current(owner), state));
  const iv = Bytes.fromUint8Array(crypto.getRandomValues(new Uint8Array(12)));
  const update = { ...state, iv, parent: state.id, id: crypto.randomUUID() };
  for (const change of [
    { parent: null },
    { parent: crypto.randomUUID() },
    { salt: iv },
    { payload: "plain" },
    { iv: state.iv },
    { id: state.id },
    { extra: true },
  ])
    await assertFails(setDoc(current(owner), { ...update, ...change }));
  await assertFails(setDoc(current(foreign), update));
  await assertSucceeds(setDoc(current(owner), update));
  await assertFails(setDoc(current(owner), update));
  await assertFails(deleteDoc(current(foreign)));
  await assertFails(
    deleteDoc(
      current(
        env
          .authenticatedContext("owner", { email_verified: true, auth_time: 1 })
          .firestore(),
      ),
    ),
  );
  await assertSucceeds(
    deleteDoc(
      current(
        env
          .authenticatedContext("owner", {
            email_verified: true,
            auth_time: Math.floor(Date.now() / 1000),
          })
          .firestore(),
      ),
    ),
  );
  console.log("Owner, verification, immutable writes and schema checks passed");
} finally {
  await env.cleanup();
}
