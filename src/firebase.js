import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCEV9Cb4AApsJrQ91YFHPkw5pDuYjSPpzc",
  authDomain: "boardroom-conference.firebaseapp.com",
  projectId: "boardroom-conference",
  storageBucket: "boardroom-conference.firebasestorage.app",
  messagingSenderId: "446968402048",
  appId: "1:446968402048:web:12c490b0d340b09c821665"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);