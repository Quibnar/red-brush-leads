import { initializeApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

/**
 * Firebase web config for the /admin dashboard.
 *
 * These values are NOT secret — the Firebase web API key is a public project
 * identifier and ships in the client bundle by design. Access is protected by
 * Firestore Security Rules (admin custom claim) and Firebase Auth, not by
 * hiding this config. Populated from VITE_FIREBASE_* at build time; run
 * `firebase apps:sdkconfig web` to obtain them for the project.
 */
const config: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const missingConfig = !config.apiKey || !config.projectId;

export const app = initializeApp(config);
export const auth = getAuth(app);
export const db = getFirestore(app);
// Must match the region the Cloud Functions are deployed to (see functions/src/index.ts).
export const functions = getFunctions(app, 'us-central1');

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
