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
  console.log("Owner, verification, immutable writes and schema checks passed");
} finally {
  await env.cleanup();
}
