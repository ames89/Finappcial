import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithPopup, reauthenticateWithPopup, signOut, GoogleAuthProvider,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, addDoc, getDocs, writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig } from './config.js';

export const GMAIL = 'https://www.googleapis.com/auth/gmail.readonly';
export const SHEETS = 'https://www.googleapis.com/auth/spreadsheets.readonly';

const emulated = location.hostname === 'localhost' && new URLSearchParams(location.search).has('emulador');
export const configured = emulated || Boolean(firebaseConfig.apiKey);

let auth, db;
if (configured) {
  const app = initializeApp(emulated ? { apiKey: 'demo', projectId: 'demo-finappcial', authDomain: 'localhost' } : firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = 'es';
  db = getFirestore(app);
  if (emulated) {
    connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, 'localhost', 8080);
  }
}

/* Sesión */
export const onUser = fn => onAuthStateChanged(auth, fn);

// Google da un permiso de lectura de una hora. Se guarda solo en esta pestaña.
const KEY = 'google-access';
const saved = () => {
  try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; }
};
export const hasAccess = scope => {
  const s = saved();
  return Boolean(s && s.uid === auth.currentUser?.uid && s.until > Date.now() && s.scopes.includes(scope));
};

// Abre la ventana de Google. Debe llamarse directamente desde un toque del usuario.
export async function askAccess(scopes) {
  const provider = new GoogleAuthProvider();
  scopes.forEach(s => provider.addScope(s));
  const user = auth.currentUser;
  if (user?.email) provider.setCustomParameters({ login_hint: user.email });
  const result = user ? await reauthenticateWithPopup(user, provider) : await signInWithPopup(auth, provider);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (token) sessionStorage.setItem(KEY, JSON.stringify({ token, scopes, uid: result.user.uid, until: Date.now() + 55 * 60000 }));
}

export async function logout() {
  sessionStorage.removeItem(KEY);
  await signOut(auth);
}

export class GoogleError extends Error {
  constructor(status, reason) {
    super(`Google ${status} ${reason}`);
    this.status = status;
    this.reason = reason;
  }
}

// GET a una API de Google con el permiso vigente.
export async function googleGet(url) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${saved()?.token}` } });
  if (r.ok) return r.json();
  const { error } = await r.json().catch(() => ({}));
  if (r.status === 401) sessionStorage.removeItem(KEY);
  const reason = error?.details?.find(d => d.reason)?.reason || error?.errors?.[0]?.reason || error?.status || '';
  // Sin el permiso marcado, hay que volver a pedirlo.
  if (/SCOPE|insufficientPermissions/i.test(reason)) sessionStorage.removeItem(KEY);
  throw new GoogleError(r.status, reason);
}

/* Datos: todo vive en users/{uid}/... */
const COLLECTIONS = ['config', 'bills', 'paid', 'tx', 'rules', 'rates'];

export function openStore(uid) {
  const ref = path => doc(db, `users/${uid}/${path}`);
  const col = name => collection(db, `users/${uid}/${name}`);
  return {
    set: (path, data) => setDoc(ref(path), data),
    update: (path, data) => updateDoc(ref(path), data),
    async updateMany(paths, data) {
      for (let i = 0; i < paths.length; i += 400) {
        const batch = writeBatch(db);
        paths.slice(i, i + 400).forEach(p => batch.update(ref(p), data));
        await batch.commit();
      }
    },
    remove: path => deleteDoc(ref(path)),
    add: (name, data) => addDoc(col(name), data),
    watchDoc: (path, fn, fail) => onSnapshot(ref(path), s => fn(s.data(), !s.metadata.fromCache), fail),
    watchAll: (name, fn, fail, since) =>
      onSnapshot(since ? query(col(name), where('d', '>=', since)) : col(name), s => fn(s.docs.map(d => [d.id, d.data()]), !s.metadata.fromCache), fail),

    async exportAll() {
      const out = {};
      for (const name of COLLECTIONS) out[name] = Object.fromEntries((await getDocs(col(name))).docs.map(d => [d.id, d.data()]));
      return { app: 'mis-finanzas', version: 1, data: out };
    },

    async importAll(file) {
      if (file?.app !== 'mis-finanzas' || !file.data?.config?.main) throw new Error('Archivo no válido');
      const docs = COLLECTIONS.flatMap(name => Object.entries(file.data[name] || {}).map(([id, data]) => [ref(`${name}/${id}`), data]));
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        docs.slice(i, i + 400).forEach(([r, data]) => batch.set(r, data));
        await batch.commit();
      }
      return docs.length;
    },
  };
}
