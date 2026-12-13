import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  connectAuthEmulator,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  Bytes,
  addDoc,
  writeBatch,
  getDocsFromServer,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp,
  connectFirestoreEmulator,
} from "firebase/firestore";
import config from "./firebase.json";

const app = initializeApp(
  EMULATORS
    ? { ...config, projectId: "demo-headroom", apiKey: "demo-key" }
    : config,
);
const auth = getAuth(app);
const db = getFirestore(app);
if (EMULATORS) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8082);
}
const encoder = new TextEncoder();
async function encryption(pass, salt, iv, uid) {
  const input = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    input,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return [
    {
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode("headroom:v1:" + uid),
    },
    key,
  ];
}
function backups(user) {
  if (!user?.emailVerified || user.uid !== auth.currentUser?.uid)
    throw Error("auth");
  return collection(db, "users", user.uid, "backups");
}
async function backup(user, pass, profile) {
  const dest = backups(user);
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify({ ...profile, history: [] }));
  if (bytes.length > 899984) throw Error("size");
  const [params, key] = await encryption(pass, salt, iv, user.uid);
  const data = await crypto.subtle.encrypt(params, key, bytes);
  await addDoc(dest, {
    version: 1,
    createdAt: serverTimestamp(),
    salt: Bytes.fromUint8Array(salt),
    iv: Bytes.fromUint8Array(iv),
    payload: Bytes.fromUint8Array(new Uint8Array(data)),
  });
}
async function restore(user, pass) {
  const list = await getDocs(
    query(backups(user), orderBy("createdAt", "desc"), limit(1)),
  );
  if (list.empty) throw Error("empty");
  const { version, salt, iv, payload } = list.docs[0].data();
  if (version !== 1) throw Error("version");
  const [params, key] = await encryption(
    pass,
    salt.toUint8Array(),
    iv.toUint8Array(),
    user.uid,
  );
  const plain = await crypto.subtle.decrypt(
    params,
    key,
    payload.toUint8Array(),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

// Only ciphertext crosses the network. A retry with the same ID is a no-op.
function current(uid) {
  const user = auth.currentUser;
  if (!user?.emailVerified || user.uid !== uid) throw Error("auth");
  return doc(db, "users", uid, "sync", "current");
}
function unpack(snap) {
  if (!snap.exists()) return null;
  const { id, parent, iv, salt, payload } = snap.data();
  return {
    id,
    parent,
    iv: iv.toUint8Array(),
    salt: salt.toUint8Array(),
    payload: payload.toUint8Array(),
  };
}
async function fetchState(uid) {
  return unpack(await getDocFromServer(current(uid)));
}
async function push(uid, base, state) {
  if (state.payload.length > 900000) throw Error("size");
  const ref = current(uid);
  await runTransaction(db, async (tx) => {
    const existing = (await tx.get(ref)).data()?.id || null;
    if (existing === state.id) return;
    if (existing !== base) throw Error("conflict");
    tx.set(ref, {
      version: 1,
      id: state.id,
      parent: base,
      createdAt: serverTimestamp(),
      iv: Bytes.fromUint8Array(state.iv),
      salt: Bytes.fromUint8Array(state.salt),
      payload: Bytes.fromUint8Array(state.payload),
    });
  });
}
function watch(uid, receive, fail) {
  return onSnapshot(
    current(uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
        receive(unpack(snap));
    },
    fail,
  );
}
async function transform(bytes, stream) {
  return new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  );
}
async function cipher(pass, salt, uid) {
  const [, key] = await encryption(pass, salt, new Uint8Array(12), uid);
  function params(id, iv) {
    return {
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode(JSON.stringify(["sync", 1, uid, id])),
    };
  }
  return {
    async seal(data) {
      const iv = crypto.getRandomValues(new Uint8Array(12)),
        id = crypto.randomUUID();
      const json = encoder.encode(JSON.stringify(data));
      const bytes =
        typeof CompressionStream === "function"
          ? await transform(json, new CompressionStream("gzip"))
          : json;
      const encrypted = await crypto.subtle.encrypt(params(id, iv), key, bytes);
      return { id, iv, salt, payload: new Uint8Array(encrypted) };
    },
    async open(state) {
      const plain = await crypto.subtle.decrypt(
        params(state.id, state.iv),
        key,
        state.payload,
      );
      const bytes = new Uint8Array(plain);
      return JSON.parse(
        new TextDecoder().decode(
          bytes[0] === 31
            ? await transform(bytes, new DecompressionStream("gzip"))
            : bytes,
        ),
      );
    },
  };
}
async function disconnectReminders() {
  const reminders = window.headroomCloud.reminders;
  if (!reminders?.enabled()) return;
  // A failed network request must never trap the owner in an unlocked account.
  await reminders.disable().catch(() => {});
}
async function erase(user, password, clearLocal) {
  if (password)
    await reauthenticateWithCredential(
      user,
      EmailAuthProvider.credential(user.email, password),
    );
  else await reauthenticateWithPopup(user, new GoogleAuthProvider());
  await user.getIdToken(true);
  await disconnectReminders();
  if (auth.currentUser?.uid !== user.uid) throw Error("auth");
  try {
    if (user.emailVerified) {
      let batch;
      do {
        const list = await getDocsFromServer(query(backups(user), limit(3)));
        batch = writeBatch(db);
        for (const snap of list.docs) batch.delete(snap.ref);
        if (list.size < 3) batch.delete(current(user.uid));
        await batch.commit();
        if (list.size < 3) break;
      } while (true);
    }
    await clearLocal();
    await deleteUser(user);
  } catch {
    throw Error("incomplete");
  }
}
window.headroomCloud = {
  erase,
  ready: auth.authStateReady(),
  observe: (fn) => onAuthStateChanged(auth, fn),
  cipher,
  push,
  watch,
  fetchState,
  user: () => auth.currentUser,
  email: (email, password) => signInWithEmailAndPassword(auth, email, password),
  register: (email, password) =>
    createUserWithEmailAndPassword(auth, email, password),
  verify: () => sendEmailVerification(auth.currentUser),
  refresh: async () => {
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
  },
  reset: (email) => sendPasswordResetEmail(auth, email),
  google: () => signInWithPopup(auth, new GoogleAuthProvider()),
  logout: async () => {
    await disconnectReminders();
    return signOut(auth);
  },
  backup,
  restore,
};

import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";
import { getFunctions, httpsCallable } from "firebase/functions";
import { appCheckSiteKey, vapidKey, cloudAssistant } from "./assistant.json";
import { createReminders } from "./reminders.js";
if (appCheckSiteKey && !EMULATORS) {
  let check;
  function ensureAppCheck() {
    check ??= initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return check;
  }
  // Load anti-abuse checks only when accessing account or sync services.
  window.headroomCloud.prepareAccount = ensureAppCheck;
  onAuthStateChanged(auth, user => {
    if (user) ensureAppCheck();
  });
  if (vapidKey)
    window.headroomCloud.reminders = createReminders(app, auth, ensureAppCheck);
  let invoke;
  if (cloudAssistant) window.headroomCloud.assist = async (flow, input) => {
    if (!auth.currentUser?.emailVerified) throw Error("auth");
    if (!invoke) {
      ensureAppCheck();
      invoke = httpsCallable(getFunctions(app, "europe-west3"), "headroomAI", {
        timeout: 37000,
      });
    }
    return (await invoke({ flow, input })).data;
  };
}
