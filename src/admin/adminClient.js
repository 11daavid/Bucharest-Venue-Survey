import { getApp } from 'firebase/app';
import { initializeAuth, browserSessionPersistence, onIdTokenChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { createAdminSession } from './session.js';

const auth = initializeAuth(getApp(), { persistence: browserSessionPersistence });
export const adminUid = import.meta.env.VITE_ADMIN_UID?.trim() || '';
export const rulesConfirmed = import.meta.env.VITE_ADMIN_RULES_CONFIRMED === 'true';
export const configured = Boolean(adminUid && rulesConfirmed);
export const login = (email, password) => signInWithEmailAndPassword(auth, email.trim(), password);
export const logout = () => signOut(auth);
export const startSession = (publish) => createAdminSession({
  uid: adminUid, confirmed: rulesConfirmed,
  observeAuth: (next, error) => onIdTokenChanged(auth, next, error),
  listen: (next, error) => onSnapshot(query(collection(db, 'raspunsuri'), where('surveyVersion', '==', '2.0')),
    { includeMetadataChanges: true }, (snapshot) => {
      // Do not render cached PII before the server has authorized this session.
      if (!snapshot.metadata.fromCache) next(snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
    }, error),
  publish,
});