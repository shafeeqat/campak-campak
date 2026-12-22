// Firebase setup and all data access. The SDK is loaded from Google's CDN, so no build step is needed.
import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/10.12.2";
const hasConfig = !String(firebaseConfig.apiKey || "").startsWith("YOUR_");

// Load the SDK lazily so the pages still render (forms, dropdowns, preview) if it can't be downloaded.
let fb = null;
if (hasConfig) {
  try {
    const [app, store, authMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-firestore.js`),
      import(`${SDK}/firebase-auth.js`),
    ]);
    fb = { ...app, ...store, ...authMod };
  } catch (err) {
    console.error("Could not load Firebase SDK", err);
  }
}

export const isConfigured = !!fb;
export const sdkFailed = hasConfig && !fb; // config present but the SDK couldn't download (offline, blocked)

const {
  initializeApp, getFirestore, collection, query, where, orderBy, limit, getDocs, getDoc, doc,
  addDoc, updateDoc, deleteDoc, serverTimestamp,
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} = fb || {};

const app = fb ? initializeApp(firebaseConfig) : null;
const db = app ? getFirestore(app) : null;
const auth = app ? getAuth(app) : null;

const RECIPES = "recipes";
const MAX_RECIPES = 500;

function fromSnap(snap) {
  const data = snap.data();
  return {
    id: snap.id,
    ...data,
    createdAt: data.createdAt?.toDate?.() ?? null,
    approvedAt: data.approvedAt?.toDate?.() ?? null,
  };
}

function requireDb() {
  if (!db) throw new Error("Firebase is not configured yet. Add your config to js/firebase-config.js.");
}

/** Approved recipes only: what every visitor sees. */
export async function listRecipes() {
  requireDb();
  const q = query(
    collection(db, RECIPES),
    where("status", "==", "approved"),
    orderBy("createdAt", "desc"),
    limit(MAX_RECIPES)
  );
  const snap = await getDocs(q);
  return snap.docs.map(fromSnap);
}

/** Recipes waiting for approval (family admins only; the rules refuse anyone else). */
export async function listPendingRecipes() {
  requireDb();
  const q = query(collection(db, RECIPES), where("status", "==", "pending"), orderBy("createdAt", "desc"), limit(MAX_RECIPES));
  const snap = await getDocs(q);
  return snap.docs.map(fromSnap);
}

export async function approveRecipe(id) {
  requireDb();
  await updateDoc(doc(db, RECIPES, id), { status: "approved", approvedAt: serverTimestamp() });
}

export async function getRecipe(id) {
  requireDb();
  const snap = await getDoc(doc(db, RECIPES, id));
  return snap.exists() ? fromSnap(snap) : null;
}

export async function createRecipe(data) {
  requireDb();
  const ref = await addDoc(collection(db, RECIPES), { ...data, createdAt: serverTimestamp() });
  return ref.id;
}

export async function updateRecipe(id, changes) {
  requireDb();
  await updateDoc(doc(db, RECIPES, id), changes);
}

export async function deleteRecipe(id) {
  requireDb();
  await deleteDoc(doc(db, RECIPES, id));
}

// ---------- Family (admin) sign-in ----------
// A signed-in user is an admin when a document exists at admins/{uid}.
// Create that document by hand in the Firebase console (see README).

let adminState = { user: null, isAdmin: false };
const listeners = new Set();

// Resolves once Firebase has worked out who is signed in (and whether they're family).
let resolveAuthReady;
export const authReady = new Promise((r) => (resolveAuthReady = r));
if (!fb) resolveAuthReady(adminState);

if (auth) {
  onAuthStateChanged(auth, async (user) => {
    let isAdmin = false;
    if (user) {
      try {
        isAdmin = (await getDoc(doc(db, "admins", user.uid))).exists();
      } catch {
        isAdmin = false;
      }
    }
    adminState = { user, isAdmin };
    listeners.forEach((fn) => fn(adminState));
    resolveAuthReady(adminState);
  });
}

export function onAdminChange(fn) {
  listeners.add(fn);
  fn(adminState);
  return () => listeners.delete(fn);
}

export async function signInFamily() {
  if (!auth) throw new Error("Firebase is not configured yet.");
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export async function signOutFamily() {
  if (auth) await signOut(auth);
}
