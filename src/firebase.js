import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
    apiKey: "AIzaSyDfntWfCBfnCGpPft-Cqq7TSgwd-kCpt8g",
    authDomain: "chestionar-restaurante.firebaseapp.com",
    projectId: "chestionar-restaurante",
    storageBucket: "chestionar-restaurante.firebasestorage.app",
    messagingSenderId: "538241694166",
    appId: "1:538241694166:web:684f3ab15f2a82c88ecc77"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);