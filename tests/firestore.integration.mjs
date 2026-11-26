import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getDocsFromServer, getFirestore, serverTimestamp, setDoc, terminate, updateDoc } from 'firebase/firestore';
import { buildResponse, questions } from '../src/survey.js';
import { createSubmitter } from '../src/submission.js';

// Fail closed: never import production firebase.js or accept a remote emulator host.
const host = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = 'demo-bucharest-survey';
assert.equal(host, '127.0.0.1:8085', 'Only the dedicated loopback emulator is allowed');
assert.equal(process.env.GCLOUD_PROJECT, projectId, 'Only a non-existent demo project is allowed');
const base = `http://${host}/v1/projects/${projectId}/databases/(default)/documents`;
const app = initializeApp({ projectId, apiKey: 'demo-key-not-a-real-credential' }, 'isolated-survey-rules-test');
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8085);
let checks = 0;
async function denied(operation, label) {
  await assert.rejects(operation, (error) => error.code === 'permission-denied', label);
  checks++;
}
const adminGet = async (id) => {
  const response = await fetch(`${base}/raspunsuri/${id}`, { headers: { Authorization: 'Bearer owner' } });
  assert.equal(response.status, 200);
  return response.json();
};
const recent = Object.fromEntries(questions.map((q) => [q.id, q.max ? [q.options[0].value] : q.options[0].value]));
recent.q3_discovery_source = 'other';
recent.q3_discovery_source_other = 'Blog de test izolat';
recent.q4_checked_information = ['other', 'prices_menu'];
recent.q4_checked_information_other = 'Accesibilitate';
recent.q5_difficulties = ['other'];
recent.q5_difficulties_other = 'Exemplu izolat';
const noRecent = {
  ...recent, q2_search_frequency: 'never', q5_difficulties: ['none'],
};
try {
  for (const [answers, email, label] of [[recent, 'isolated@example.invalid', 'recent-with-email'], [noRecent, '', 'never-without-email']]) {
    const storage = new Map();
    const id = doc(collection(db, 'raspunsuri')).id;
    let writes = 0;
    const submit = createSubmitter({
      createId: () => id, timestamp: serverTimestamp,
      read: (key) => storage.get(key), store: (key, value) => storage.set(key, value),
      write: (responseId, payload) => { writes++; return setDoc(doc(db, 'raspunsuri', responseId), payload); },
    });
    await Promise.all([submit(answers, email), submit(answers, email)]);
    await submit(answers, email);
    assert.equal(writes, 1); checks++;
    const stored = await adminGet(id);
    assert.equal(stored.fields.surveyVersion.stringValue, '2.0'); checks++;
    assert.ok(stored.fields.submittedAt.timestampValue); checks++;
    if (!email) { assert.ok(!stored.fields.email); checks++; }
    else { assert.equal(stored.fields.email.stringValue, email); checks++; }
    console.log(`PASS emulator save + server timestamp + duplicate guard: ${label}`);
    await denied(getDocFromServer(doc(db, 'raspunsuri', id)), 'Unauthenticated direct get including email denied');
    await denied(updateDoc(doc(db, 'raspunsuri', id), { email: 'changed@example.invalid' }), 'Unauthenticated update denied');
    await denied(deleteDoc(doc(db, 'raspunsuri', id)), 'Unauthenticated delete denied');
    // Candidate is create-only: retry after an already committed write is denied, not duplicated.
    await denied(setDoc(doc(db, 'raspunsuri', id), buildResponse(answers, email, serverTimestamp())), 'Committed-ID overwrite denied');
  }
  await denied(getDocsFromServer(collection(db, 'raspunsuri')), 'Unauthenticated list including emails denied');
  const seed = await fetch(`${base}/raspunsuri/legacy-test-only`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { email: { stringValue: 'legacy@example.invalid' }, timestamp: { stringValue: 'legacy' } } }),
  });
  assert.equal(seed.status, 200);
  await denied(getDocFromServer(doc(db, 'raspunsuri', 'legacy-test-only')), 'Legacy response and email also unreadable');
  await denied(getDocFromServer(doc(db, 'raspunsuri', 'nonexistent')), 'Missing document read denied');
  await denied(setDoc(doc(db, 'other', 'test'), { value: true }), 'Other collection write denied');
  for (const payload of [
    { ...buildResponse(noRecent, '', serverTimestamp()), surveyVersion: '1.0' },
    { ...buildResponse(noRecent, '', serverTimestamp()), unexpected: true },
    { ...buildResponse(noRecent, '', serverTimestamp()), submittedAt: 'client-date' },
    { ...buildResponse(noRecent, '', serverTimestamp()), email: 123 },
    { ...buildResponse(noRecent, '', serverTimestamp()), email: 'x'.repeat(255) },
    { ...buildResponse(noRecent, '', serverTimestamp()), answers: 'not-a-map' },
    { ...buildResponse(noRecent, '', serverTimestamp()), answers: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`q${i}`, true])) },
    { ...buildResponse(noRecent, '', serverTimestamp()), answers: {} },
  ]) await denied(setDoc(doc(collection(db, 'raspunsuri')), payload), 'Invalid envelope denied');
  // Owner's exact rules intentionally check email type/length, not format or individual answers.
  const minimalId = doc(collection(db, 'raspunsuri')).id;
  await setDoc(doc(db, 'raspunsuri', minimalId), { surveyVersion: '2.0', submittedAt: serverTimestamp(), answers: { example: true }, email: 'invalid' });
  assert.equal((await adminGet(minimalId)).fields.email.stringValue, 'invalid'); checks++;
  console.log(`PASS: ${checks} Firestore emulator assertions against exact owner-supplied rules; deployed-rule publication is owner-confirmed, not independently read. Zero production project IDs/credentials used.`);
} finally {
  await terminate(db);
  await deleteApp(app);
}