import { crossCheckFollowUp, emailError, questions, questionError, visibleQuestions } from '../survey.js';

export const zone = 'Europe/Bucharest';
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dateFormatter = new Intl.DateTimeFormat('ro-RO', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' });
export const dayKey = (date) => dayFormatter.format(date);
export const percent = (count, total) => total ? count / total * 100 : 0;
export const formatPercent = (value) => `${value.toLocaleString('ro-RO', { maximumFractionDigits: 1 })}%`;
export function shiftDay(key, offset) {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function timestampDate(value) {
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : value instanceof Date ? value : null;
    return date && Number.isFinite(date.getTime()) ? date : null;
  } catch { return null; }
}
export function hasValidEmail(record) {
  return typeof record.email === 'string' && Boolean(record.email.trim()) && !emailError(record.email);
}
export function validAnswer(question, answers) {
  try { return questionError(question, answers) === ''; } catch { return false; }
}
export function prepareRecords(documents, now = new Date()) {
  const records = []; let legacy = 0; let invalid = 0;
  for (const document of documents) {
    if (document?.surveyVersion !== '2.0') { legacy++; continue; }
    const date = timestampDate(document.submittedAt);
    const answers = document.answers;
    if (!date || date > now || !answers || typeof answers !== 'object' || Array.isArray(answers)
      || !visibleQuestions(answers).every((q) => validAnswer(q, answers))) { invalid++; continue; }
    records.push({ ...document, date, day: dayKey(date) });
  }
  return { records: records.sort((a, b) => b.date - a.date), invalid, legacy };
}
export function filterRecords(records, segment = 'all', days = 'all', now = new Date()) {
  const today = dayKey(now);
  const start = days === 'all' ? null : shiftDay(today, 1 - Number(days));
  return records.filter((r) => (segment === 'all' || r.answers.q1_bucharest_connection === segment)
    && (!start || (r.day >= start && r.day <= today)));
}
export function questionStats(records, question) {
  const answered = records.filter((r) => {
    const eligible = question.id === crossCheckFollowUp.id
      ? r.answers.q2_search_frequency !== 'never' && r.answers.q4_cross_check === 'yes'
      : visibleQuestions(r.answers).some((q) => q.id === question.id);
    return eligible && validAnswer(question, r.answers);
  });
  return { ...question, total: answered.length, options: question.options.map((option) => {
    const count = answered.filter((r) => question.max ? r.answers[question.id].includes(option.value) : r.answers[question.id] === option.value).length;
    return { ...option, count, percentage: percent(count, answered.length) };
  }) };
}
export function overview(records, now = new Date()) {
  const today = dayKey(now);
  const emails = records.filter(hasValidEmail).length;
  return { total: records.length, today: records.filter((r) => r.day === today).length,
    week: filterRecords(records, 'all', '7', now).length, emails, conversion: percent(emails, records.length) };
}
export function participation(records, days = 7, now = new Date()) {
  const today = dayKey(now);
  const counts = new Map();
  records.forEach((r) => counts.set(r.day, (counts.get(r.day) || 0) + 1));
  return Array.from({ length: days }, (_, i) => { const day = shiftDay(today, i - days + 1); return { day, count: counts.get(day) || 0 }; });
}
export const analyticsQuestions = [...questions.slice(0, 4), crossCheckFollowUp, ...questions.slice(4)];