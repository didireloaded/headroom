import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  connectAuthEmulator,
} from "firebase/auth";
import {
  getFirestore,
  Bytes,
  addDoc,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp,
  connectFirestoreEmulator,
} from "firebase/firestore/lite";
import config from "./firebase.json";

const testing = typeof EMULATORS !== "undefined" && EMULATORS === true;
const app = initializeApp(
  testing
    ? { ...config, projectId: "demo-headroom", apiKey: "demo-key" }
    : config,
);
const auth = getAuth(app);
const db = getFirestore(app);
if (testing) {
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
window.headroomCloud = {
  ready: auth.authStateReady(),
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
  logout: () => signOut(auth),
  backup,
  restore,
};
