import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth, signInAnonymously } from "firebase/auth";

// La configuracion web de Firebase es publica por diseno; la seguridad la dan las reglas.
const app = initializeApp({
  apiKey: "AIzaSyALRRuORWF9VxZafmZVhOMKq3H-bRWV93U",
  authDomain: "soci-angelope.firebaseapp.com",
  projectId: "soci-angelope",
  storageBucket: "soci-angelope.firebasestorage.app",
  messagingSenderId: "465787673035",
  appId: "1:465787673035:web:deb864d4c0c68ab59abe4e",
});

export const db = getFirestore(app);
export const auth = getAuth(app);
export const ready = signInAnonymously(auth);
