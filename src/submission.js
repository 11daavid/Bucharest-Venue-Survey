import { buildResponse } from './survey.js';

export const COMPLETED_KEY = 'bucharest_survey_v2_completed';
export const RESPONSE_ID_KEY = 'bucharest_survey_v2_response_id';

export function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch { /* In-memory protection still works without storage. */ }
}

// The injected transport allows tests without any production Firebase writes.
export function createSubmitter({ createId, write, timestamp, read = readStorage, store = writeStorage }) {
  let inFlight;
  let completed = read(COMPLETED_KEY) === 'true';
  let responseId;
  return (answers, email) => {
    if (completed) return Promise.resolve();
    if (inFlight) return inFlight;
    const payload = buildResponse(answers, email, timestamp());
    if (!responseId) {
      const saved = read(RESPONSE_ID_KEY);
      responseId = saved && /^[a-zA-Z0-9]{20}$/.test(saved) ? saved : createId();
      store(RESPONSE_ID_KEY, responseId);
    }
    inFlight = Promise.resolve().then(() => write(responseId, payload)).then(() => {
      completed = true;
      store(COMPLETED_KEY, 'true');
    }).finally(() => { inFlight = undefined; });
    return inFlight;
  };
}