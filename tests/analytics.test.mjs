import assert from 'node:assert/strict';
import test from 'node:test';
import { crossCheckFollowUp, questions, buildResponse } from '../src/survey.js';
import { dayKey, filterRecords, hasValidEmail, overview, participation, prepareRecords, questionStats, shiftDay } from '../src/admin/analytics.js';
import { createAdminSession } from '../src/admin/session.js';
import { readFile } from 'node:fs/promises';

const now = new Date('2026-11-16T12:00:00Z');
function response(id, overrides = {}, date = now, email = '') {
  const answers = Object.fromEntries(questions.map((q) => [q.id, q.max ? [q.options[0].value] : q.options[0].value]));
  answers.q4_cross_check = 'no';
  Object.assign(answers, overrides);
  return { id, ...buildResponse(answers, email, date) };
}
test('valid v2 only: reject incomplete, malformed, invalid timestamps, future, legacy; accept no-email', () => {
  const good = response('ok');
  const data = prepareRecords([good, { ...good, surveyVersion: '1.0' }, { ...good, answers: {} },
    { ...good, submittedAt: 'date' }, { ...good, submittedAt: new Date('2030-01-01') },
    { ...good, answers: { ...good.answers, q3_discovery_source: 'other', q3_discovery_source_other: 4 } }], now);
  assert.equal(data.records.length, 1); assert.equal(data.invalid, 4); assert.equal(data.legacy, 1);
  assert.equal(hasValidEmail(good), false);
});
test('single-choice denominator, multi-choice per-person percentages, all Romanian options', () => {
  const records = prepareRecords([response('a', { q7_important_information: ['menu', 'prices'] }), response('b', { q7_important_information: ['menu', 'reviews'] })], now).records;
  const q1 = questionStats(records, questions[0]);
  assert.equal(q1.options[0].percentage, 100); assert.equal(q1.options[1].percentage, 0);
  const q7 = questionStats(records, questions[6]);
  assert.equal(q7.total, 2); assert.equal(q7.options.find((o) => o.value === 'menu').percentage, 100);
  assert.equal(q7.options.find((o) => o.value === 'prices').percentage, 50);
  assert.equal(q7.options.reduce((sum, o) => sum + o.percentage, 0), 200);
  assert.equal(q7.options.length, questions[6].options.length);
  assert.equal(questionStats([], questions[0]).options[0].percentage, 0);
});
test('branching: skipped questions never negative; Q4 followup only yes, unknown Q2 excluded as invalid submission', () => {
  const records = prepareRecords([response('yes', { q4_cross_check: 'yes', [crossCheckFollowUp.id]: ['prices_menu'] }),
    response('no'), response('never', { q2_search_frequency: 'never' })], now).records;
  assert.equal(questionStats(records, questions[2]).total, 2);
  assert.equal(questionStats(records, questions[3]).options.find((o) => o.value === 'yes').percentage, 50);
  assert.equal(questionStats(records, questions[5]).total, 2);
  assert.equal(questionStats(records, crossCheckFollowUp).total, 1);
  assert.equal(questionStats(records, crossCheckFollowUp).options.find((o) => o.value === 'prices_menu').percentage, 100);
});
test('defensive question statistics reject duplicate selections, explicit unknown values and missing answers', () => {
  const valid = prepareRecords([response('one')], now).records[0];
  assert.equal(questionStats([{ ...valid, answers: { ...valid.answers, q7_important_information: ['prices', 'prices'] } }], questions[6]).total, 0);
  assert.equal(questionStats([{ ...valid, answers: { ...valid.answers, q1_bucharest_connection: undefined } }], questions[0]).total, 0);
});
test('Bucharest midnight, DST and 7/30 calendar-day boundaries; chronological zero-filled series', () => {
  assert.equal(dayKey(new Date('2026-11-15T22:30:00Z')), '2026-11-16');
  assert.equal(dayKey(new Date('2026-07-01T21:30:00Z')), '2026-07-02');
  assert.equal(shiftDay('2026-03-30', -1), '2026-03-29');
  const records = prepareRecords([response('today'), response('boundary', {}, new Date('2026-11-09T22:01:00Z')),
    response('old', {}, new Date('2026-11-09T21:59:00Z')), response('month', {}, new Date('2026-10-18T09:00:00Z'))], now).records;
  assert.equal(filterRecords(records, 'all', '7', now).length, 2);
  assert.equal(filterRecords(records, 'all', '30', now).length, 4);
  const series = participation(records, 7, now);
  assert.equal(series.length, 7); assert.equal(series[0].day, '2026-11-10'); assert.equal(series.at(-1).count, 1);
  assert.equal(series[1].count, 0); assert.equal(overview(records, now).week, 2);
});
test('all segments, dates and email conversion use filtered sample', () => {
  const records = prepareRecords(questions[0].options.map((o, i) => response(String(i), { q1_bucharest_connection: o.value }, now, i === 0 ? 'test@example.invalid' : '')), now).records;
  for (const o of questions[0].options) assert.equal(filterRecords(records, o.value).length, 1);
  assert.equal(overview(records, now).conversion, 25);
  assert.equal(overview(filterRecords(records, 'grew_up_here'), now).conversion, 100);
  assert.equal(hasValidEmail({ email: 'bad' }), false); assert.equal(hasValidEmail({ email: 3 }), false);
  assert.equal(overview([], now).conversion, 0);
});
test('session gate: no reads before authorized UID + confirmation, realtime, cleanup and stale callbacks', () => {
  let authNext; let next; let fail; let listens = 0; let stops = 0; let authStops = 0; let state;
  const stop = createAdminSession({ uid: 'test-only-admin', confirmed: true,
    observeAuth: (cb) => { authNext = cb; return () => authStops++; },
    listen: (cb, error) => { listens++; next = cb; fail = error; return () => stops++; }, publish: (s) => { state = s; } });
  assert.equal(listens, 0); authNext(null); assert.equal(state.status, 'signed-out');
  authNext({ uid: 'stranger' }); assert.equal(listens, 0); assert.equal(state.status, 'unauthorized');
  authNext({ uid: 'test-only-admin' }); assert.equal(listens, 1);
  next([{ id: 'one' }]); assert.equal(state.documents.length, 1);
  next([{ id: 'one' }, { id: 'two' }]); assert.equal(state.documents.length, 2);
  const stale = next; authNext(null); assert.equal(stops, 1); stale([{ email: 'secret' }]); assert.deepEqual(state.documents, []);
  authNext({ uid: 'test-only-admin' }); fail({ code: 'permission-denied' }); assert.equal(state.status, 'permission-denied'); assert.deepEqual(state.documents, []);
  stop(); assert.equal(authStops, 1); assert.equal(stops, 2);
  for (const config of [{ uid: '', confirmed: true }, { uid: 'test-only-admin', confirmed: false }]) {
    const dispose = createAdminSession({ ...config, observeAuth: (cb) => { cb({ uid: 'test-only-admin' }); return () => {}; }, listen: () => assert.fail('Must not read'), publish: () => {} }); dispose();
  }
});
test('candidate preserves exact public create clause; only exact owner UID may read', async () => {
  const original = await readFile(new URL('./firestore.owner-confirmed.rules', import.meta.url), 'utf8');
  const candidate = await readFile(new URL('./firestore.admin.candidate.rules', import.meta.url), 'utf8');
  const clause = (s) => s.match(/allow create: if[\s\S]*?;/)[0];
  assert.equal(clause(candidate), clause(original));
  assert.match(candidate, /request.auth != null && request.auth.uid == '1Zgdp1XJHkd8h36QicpwVRqjIKj1';/);
  assert.match(candidate, /allow update, delete: if false;/);
});