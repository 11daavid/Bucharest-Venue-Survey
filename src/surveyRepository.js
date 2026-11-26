import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { createSubmitter } from './submission.js';

export const submitResponse = createSubmitter({
  createId: () => doc(collection(db, 'raspunsuri')).id,
  // Reuse only this new response ID on retries; never query or migrate old responses.
  write: (id, payload) => setDoc(doc(db, 'raspunsuri', id), payload),
  timestamp: serverTimestamp,
});