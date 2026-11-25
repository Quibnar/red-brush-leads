// Red Brush Painter Portal — Firebase initialization.
// Same Firebase project (and the same Auth user pool) as the admin dashboard.
// The web config is public by design; access is enforced by Auth custom claims
// (role: 'painter' | 'admin') in Firestore/Storage rules and the callables.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, connectFirestoreEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { getFunctions, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { getStorage, connectStorageEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

const firebaseConfig = {
  apiKey: 'AIzaSyCwqNK48E_tQvPydiySwnauiNWSK11MoME',
  authDomain: 'red-brush.firebaseapp.com',
  projectId: 'red-brush',
  storageBucket: 'red-brush.firebasestorage.app',
  messagingSenderId: '851957983797',
  appId: '1:851957983797:web:6b337ef1cad293c1595f7c',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, 'us-central1');
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Local development against the Firebase Emulator Suite (localhost only).
export const EMULATED = ['localhost', '127.0.0.1'].includes(location.hostname);
if (EMULATED) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}
