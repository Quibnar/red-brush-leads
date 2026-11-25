// Red Brush Admin Dashboard — Firebase initialization (shared by every page).
//
// The web config below is PUBLIC by design (a Firebase web API key is a project
// identifier, not a secret). Access to real data is protected by Firestore
// Security Rules (admin custom claim) + Firebase Auth, not by hiding this config.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, GoogleAuthProvider } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { getFunctions } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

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
// Must match the region the Cloud Functions are deployed to.
export const functions = getFunctions(app, 'us-central1');
export const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
