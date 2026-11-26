import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, initializeAuth, inMemoryPersistence, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDocsFromServer, getDocFromServer, getFirestore, onSnapshot, query, serverTimestamp, setDoc, terminate, updateDoc, where } from 'firebase/firestore';
import { buildResponse, questions } from '../src/survey.js';

const projectId = 'demo-bucharest-survey';
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8085');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9098');
const base = 'http://127.0.0.1:8085';
const rules = await readFile(new URL('./firestore.admin.candidate.rules', import.meta.url), 'utf8');
const adminUid = '1Zgdp1XJHkd8h36QicpwVRqjIKj1';
assert.ok(rules.includes(`request.auth.uid == '${adminUid}'`), 'Candidate must use the exact owner-supplied UID');
const ownerRules = await readFile(new URL('./firestore.owner-confirmed.rules', import.meta.url), 'utf8');
const createClause = (text) => text.match(/allow create: if[\s\S]*?;/)[0];
assert.equal(createClause(rules), createClause(ownerRules));
let checks = 1;
const apps = []; const databases = [];
function client(name, authenticated = false) {
  const app = initializeApp({ projectId, apiKey: 'demo-only', authDomain: `${projectId}.firebaseapp.com` }, name); apps.push(app);
  const db = getFirestore(app); databases.push(db); connectFirestoreEmulator(db, '127.0.0.1', 8085);
  const auth = authenticated ? initializeAuth(app, { persistence: inMemoryPersistence }) : null;
  if (auth) connectAuthEmulator(auth, 'http://127.0.0.1:9098', { disableWarnings: true });
  return { app, db, auth };
}
async function denied(promise) { await assert.rejects(promise, (e) => e.code === 'permission-denied'); checks++; }
async function install(content) {
  const response = await fetch(`${base}/emulator/v1/projects/${projectId}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
  });
  assert.equal(response.status, 200, await response.text()); checks++;
}
async function seedUser(uid, email) {
  const result = await fetch(`http://127.0.0.1:9098/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, email, password: 'Emulator-Only-Password-42!', emailVerified: true }),
  });
  assert.equal(result.status, 200, await result.text()); checks++;
}
const publicClient = client('public');
const admin = client('admin', true); const outsider = client('outsider', true);
const answers = Object.fromEntries(questions.map((q) => [q.id, q.max ? [q.options[0].value] : q.options[0].value]));
answers.q4_cross_check = 'no';
let stop;
try {
  // Same UID, but a separate user in the isolated demo Auth emulator only.
  await seedUser(adminUid, 'admin@example.invalid');
  await seedUser('emulator-only-outsider', 'outsider@example.invalid');
  await signInWithEmailAndPassword(admin.auth, 'admin@example.invalid', 'Emulator-Only-Password-42!'); checks++;
  assert.equal(admin.auth.currentUser.uid, adminUid); checks++;
  await signInWithEmailAndPassword(outsider.auth, 'outsider@example.invalid', 'Emulator-Only-Password-42!'); checks++;
  await setDoc(doc(publicClient.db, 'raspunsuri', 'one'), buildResponse(answers, 'private@example.invalid', serverTimestamp())); checks++;
  // Verify fail-closed behavior in memory, then install the EXACT candidate from disk.
  await install(rules.replace(`request.auth.uid == '${adminUid}'`, 'request.auth.uid in []'));
  await denied(getDocsFromServer(collection(admin.db, 'raspunsuri')));
  await denied(getDocsFromServer(collection(publicClient.db, 'raspunsuri')));
  await install(rules);
  await denied(getDocsFromServer(collection(publicClient.db, 'raspunsuri')));
  await denied(getDocFromServer(doc(publicClient.db, 'raspunsuri', 'one')));
  await denied(getDocsFromServer(collection(outsider.db, 'raspunsuri')));
  await denied(getDocFromServer(doc(outsider.db, 'raspunsuri', 'one')));
  const result = await getDocFromServer(doc(admin.db, 'raspunsuri', 'one'));
  assert.equal(result.data().email, 'private@example.invalid'); checks++;
  const all = await getDocsFromServer(collection(admin.db, 'raspunsuri')); assert.equal(all.size, 1); checks++;
  await denied(updateDoc(doc(admin.db, 'raspunsuri', 'one'), { email: 'changed' }));
  await denied(deleteDoc(doc(admin.db, 'raspunsuri', 'one')));
  await denied(setDoc(doc(publicClient.db, 'raspunsuri', 'one'), buildResponse(answers, '', serverTimestamp())));
  await denied(setDoc(doc(admin.db, 'other', 'one'), { test: true }));
  await denied(getDocsFromServer(collection(admin.db, 'other')));
  for (const patch of [{ surveyVersion: '1.0' }, { email: 123 }, { answers: {} }, { submittedAt: 'client-date' }, { extra: true }]) {
    await denied(setDoc(doc(collection(publicClient.db, 'raspunsuri')), { ...buildResponse(answers, '', serverTimestamp()), ...patch }));
  }
  let seen = 0; let listenerError;
  stop = onSnapshot(query(collection(admin.db, 'raspunsuri'), where('surveyVersion', '==', '2.0')), { includeMetadataChanges: true }, (snapshot) => { if (!snapshot.metadata.fromCache) seen = snapshot.size; }, (e) => { listenerError = e; });
  async function waitFor(count) { for (let i = 0; i < 100; i++) { if (listenerError) throw listenerError; if (seen === count) { checks++; return; } await new Promise((r) => setTimeout(r, 100)); } assert.fail(`Realtime did not reach ${count}`); }
  await waitFor(1);
  await setDoc(doc(publicClient.db, 'raspunsuri', 'two'), buildResponse({ ...answers, q2_search_frequency: 'never' }, '', serverTimestamp())); checks++;
  await waitFor(2); stop(); stop = undefined;
  await signOut(admin.auth); checks++; assert.equal(admin.auth.currentUser, null); checks++;
  await denied(getDocsFromServer(collection(admin.db, 'raspunsuri')));
  console.log(`PASS: ${checks} admin emulator assertions: Auth login/logout, fail-closed variant, exact owner-UID candidate authorization, public create compatibility, denied writes, email protection, realtime onSnapshot. Only demo project used.`);
} finally {
  stop?.();
  await install(rules);
  await Promise.all(databases.map((db) => terminate(db)));
  await Promise.all(apps.map((app) => deleteApp(app)));
}