import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
  updateProfile as firebaseUpdateProfile,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, type Firestore } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, type Functions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

export interface FirebaseRuntime {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  functions: Functions;
}

const EMAIL_LINK_STORAGE_KEY = 'hearth_crown_email_for_signin';

let cachedRuntime: FirebaseRuntime | null = null;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_FIREBASE_API_KEY &&
      import.meta.env.VITE_FIREBASE_PROJECT_ID &&
      import.meta.env.VITE_FIREBASE_APP_ID
  );
}

export function getFirebaseRuntime(): FirebaseRuntime | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedRuntime) return cachedRuntime;

  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };

  const app = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app);

  if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  } else if (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  }

  cachedRuntime = { app, auth, db, functions };
  return cachedRuntime;
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  const rt = getFirebaseRuntime();
  if (!rt) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(rt.auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const rt = getFirebaseRuntime();
  if (!rt) throw new Error('Firebase is not configured.');
  const res = await signInWithPopup(rt.auth, new GoogleAuthProvider());
  return res.user;
}

export async function signInAsGuest(displayName: string): Promise<User> {
  const rt = getFirebaseRuntime();
  if (!rt) throw new Error('Firebase is not configured.');
  const res = await signInAnonymously(rt.auth);
  if (displayName.trim()) {
    await firebaseUpdateProfile(res.user, { displayName: displayName.trim().slice(0, 24) });
  }
  return res.user;
}

export async function sendPasswordlessLink(email: string): Promise<void> {
  const rt = getFirebaseRuntime();
  if (!rt) throw new Error('Firebase is not configured.');
  await sendSignInLinkToEmail(rt.auth, email, {
    url: window.location.origin,
    handleCodeInApp: true,
  });
  window.localStorage.setItem(EMAIL_LINK_STORAGE_KEY, email);
}

export async function completePasswordlessSignInIfPresent(): Promise<User | null> {
  const rt = getFirebaseRuntime();
  if (!rt) return null;
  if (!isSignInWithEmailLink(rt.auth, window.location.href)) return null;
  const email = window.localStorage.getItem(EMAIL_LINK_STORAGE_KEY);
  if (!email) return null;
  const res = await signInWithEmailLink(rt.auth, email, window.location.href);
  window.localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
  return res.user;
}

export async function signOutUser(): Promise<void> {
  const rt = getFirebaseRuntime();
  if (!rt) return;
  await signOut(rt.auth);
}
