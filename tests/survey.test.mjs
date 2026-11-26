import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResponse, cleanAnswers, crossCheckFollowUp, emailError, questionError, questions, toggleSelection, updateAnswer, visibleQuestions } from '../src/survey.js';
import { COMPLETED_KEY, RESPONSE_ID_KEY, createSubmitter, readStorage, writeStorage } from '../src/submission.js';

const byId = (id) => questions.find((q) => q.id === id);
const validAnswers = () => Object.fromEntries(questions.map((q) => [q.id, q.max ? [q.options[0].value] : q.options[0].value]));
const fullAnswers = () => ({ ...validAnswers(), q4_checked_information: ['prices_menu'] });

test('10 main questions, stable distinct IDs and complete option counts', () => {
  assert.equal(questions.length, 10);
  assert.equal(new Set(questions.map((q) => q.id)).size, 10);
  assert.deepEqual(questions.map((q) => q.options.length), [4, 4, 8, 3, 7, 5, 7, 5, 4, 4]);
  for (const q of [...questions, crossCheckFollowUp]) {
    assert.equal(new Set(q.options.map((o) => o.value)).size, q.options.length);
    assert.ok(questionError(q, {}));
    for (const option of q.options) {
      const answers = { ...fullAnswers(), [q.id]: q.max ? [option.value] : option.value, [`${q.id}_other`]: 'Un exemplu' };
      assert.equal(questionError(q, answers), '', `${q.id}: ${option.label}`);
    }
  }
});

test('all other fields require non-whitespace text and clear when deselected', () => {
  for (const q of [byId('q3_discovery_source'), crossCheckFollowUp, byId('q5_difficulties')]) {
    const answers = { ...fullAnswers(), [q.id]: q.max ? ['other'] : 'other', [`${q.id}_other`]: '   ' };
    assert.ok(questionError(q, answers));
    answers[`${q.id}_other`] = ' Exemplu complet ';
    assert.equal(questionError(q, answers), '');
    assert.equal(cleanAnswers(answers)[`${q.id}_other`], 'Exemplu complet');
    const changed = updateAnswer(answers, q.id, q.max ? [q.options[0].value] : q.options[0].value);
    assert.equal(changed[`${q.id}_other`], undefined);
  }
});

test('Q4 yes requires follow-up; no and dont remember remove follow-up and text', () => {
  assert.ok(questionError(byId('q4_cross_check'), validAnswers()));
  for (const value of ['no', 'dont_remember']) {
    const changed = updateAnswer({ ...fullAnswers(), q4_checked_information: ['other'], q4_checked_information_other: 'Website' }, 'q4_cross_check', value);
    assert.equal(changed.q4_checked_information, undefined);
    assert.equal(changed.q4_checked_information_other, undefined);
    assert.equal(questionError(byId('q4_cross_check'), changed), '');
  }
});

test('never skips Q3, Q4, Q6 and clears stale data; switching context resets Q5', () => {
  const changed = updateAnswer({ ...fullAnswers(), q3_discovery_source: 'other', q3_discovery_source_other: 'Test' }, 'q2_search_frequency', 'never');
  assert.equal(visibleQuestions(changed).length, 7);
  for (const key of ['q3_discovery_source', 'q3_discovery_source_other', 'q4_cross_check', 'q4_checked_information', 'q6_decision_time', 'q5_difficulties']) assert.equal(changed[key], undefined);
  const valid = { ...changed, q5_difficulties: ['none'] };
  assert.equal(Object.keys(buildResponse(valid, '', 'timestamp').answers).length, 7);
  const recent = updateAnswer(valid, 'q2_search_frequency', 'once');
  assert.equal(visibleQuestions(recent).length, 10);
  assert.equal(recent.q5_difficulties, undefined);
  assert.equal(recent.q3_discovery_source, undefined);
});

test('multi-select limits, deselection and mutual exclusion', () => {
  for (const q of [crossCheckFollowUp, byId('q5_difficulties'), byId('q7_important_information')]) {
    let selected = [];
    for (const option of q.options.filter((o) => o.value !== q.exclusive)) selected = toggleSelection(q, selected, option.value);
    assert.equal(selected.length, q.max);
    assert.equal(toggleSelection(q, selected, selected[0]).length, q.max - 1);
    if (q.exclusive) {
      assert.deepEqual(toggleSelection(q, selected, q.exclusive), [q.exclusive]);
      assert.deepEqual(toggleSelection(q, [q.exclusive], q.options[0].value), [q.options[0].value]);
    }
  }
});

test('email optional, trimmed, valid format only; payload excludes unknown and irrelevant fields', () => {
  for (const email of ['', '   ', 'a@example.com', ' name+test@example.ro ']) assert.equal(emailError(email), '');
  for (const email of ['a', 'a@', 'a@b', 'a b@example.com', 'a@@example.com']) assert.ok(emailError(email));
  const timestamp = { serverTimestamp: true };
  const payload = buildResponse({ ...fullAnswers(), unknown: undefined, q3_discovery_source_other: 'Stale' }, '', timestamp);
  assert.equal(payload.surveyVersion, '2.0');
  assert.equal(payload.submittedAt, timestamp);
  assert.ok(!('email' in payload));
  assert.ok(!('unknown' in payload.answers));
  assert.ok(!('q3_discovery_source_other' in payload.answers));
  assert.equal(buildResponse(fullAnswers(), ' name@example.com ', timestamp).email, 'name@example.com');
  assert.throws(() => buildResponse({}, '', timestamp));
});

test('submission waits for acknowledgment, concurrent calls share one write, completed prevents repeats', async () => {
  const storage = new Map();
  let acknowledge;
  let writes = 0;
  const submit = createSubmitter({
    createId: () => 'a'.repeat(20), timestamp: () => 'server-timestamp',
    read: (key) => storage.get(key), store: (key, value) => storage.set(key, value),
    write: (id, payload) => { writes++; assert.equal(id, 'a'.repeat(20)); assert.equal(payload.surveyVersion, '2.0'); return new Promise((resolve) => { acknowledge = resolve; }); },
  });
  const first = submit(fullAnswers(), '');
  assert.equal(first, submit(fullAnswers(), ''));
  await Promise.resolve();
  assert.equal(writes, 1);
  assert.equal(storage.get(COMPLETED_KEY), undefined);
  acknowledge();
  await first;
  assert.equal(storage.get(COMPLETED_KEY), 'true');
  await submit(fullAnswers(), '');
  assert.equal(writes, 1);
});

test('failed request can retry with same ID, including after reload', async () => {
  const storage = new Map();
  const ids = [];
  let fail = true;
  const config = {
    createId: () => 'b'.repeat(20), timestamp: () => 'server-timestamp',
    read: (key) => storage.get(key), store: (key, value) => storage.set(key, value),
    write: async (id) => { ids.push(id); if (fail) throw new Error('offline'); },
  };
  await assert.rejects(createSubmitter(config)(fullAnswers(), ''));
  assert.equal(storage.get(COMPLETED_KEY), undefined);
  assert.equal(storage.get(RESPONSE_ID_KEY), 'b'.repeat(20));
  fail = false;
  await createSubmitter(config)(fullAnswers(), '');
  assert.deepEqual(ids, ['b'.repeat(20), 'b'.repeat(20)]);
});

test('blocked localStorage does not throw', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage blocked'); } });
  try {
    assert.equal(readStorage('missing'), null);
    assert.doesNotThrow(() => writeStorage('key', 'value'));
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});