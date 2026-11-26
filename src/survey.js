const options = (entries) => entries.map(([value, label]) => ({ value, label }));

export const questions = [
  {
    id: 'q1_bucharest_connection',
    title: 'Care dintre următoarele situații te descrie cel mai bine?',
    options: options([
      ['grew_up_here', 'Am crescut în București'], ['moved_for_university', 'M-am mutat aici pentru facultate'],
      ['moved_other_reason', 'M-am mutat aici din alt motiv'], ['visitor', 'Nu locuiesc în București, dar ies aici'],
    ]),
  },
  {
    id: 'q2_search_frequency',
    title: 'În ultimele 30 de zile, de câte ori ai căutat un restaurant, o cafenea sau un loc nou în București?',
    options: options([['four_or_more', 'De 4 ori sau mai mult'], ['two_or_three', 'De 2–3 ori'], ['once', 'O singură dată'], ['never', 'Deloc']]),
  },
  {
    id: 'q3_discovery_source',
    title: 'Unde ai descoperit prima dată ultimul local nou pe care l-ai luat în considerare?',
    other: 'other', placeholder: 'Scrie unde ai descoperit localul...',
    options: options([
      ['tiktok', 'TikTok'], ['instagram', 'Instagram'], ['google_maps', 'Google Maps'], ['ialoc', 'ialoc'],
      ['friends', 'Recomandare de la prieteni'], ['street', 'L-am observat pe stradă'], ['other', 'Altele'], ['dont_remember', 'Nu îmi amintesc'],
    ]),
  },
  {
    id: 'q4_cross_check',
    title: 'După ce ai descoperit acel local, ai mai căutat informații despre el pe o altă aplicație sau pe un site?',
    options: options([['yes', 'Da'], ['no', 'Nu'], ['dont_remember', 'Nu îmi amintesc']]),
  },
  {
    id: 'q5_difficulties', title: 'Ce ți-a creat dificultăți când ai ales ultima dată un local?',
    generalTitle: 'Ce dificultăți întâmpini, în general, când cauți un local nou?',
    max: 2, exclusive: 'none', other: 'other', placeholder: 'Descrie dificultatea întâmpinată...',
    options: options([
      ['outdated_prices', 'Nu găseam prețuri sau meniuri actualizate'], ['unrealistic_visuals', 'Nu puteam vedea cum arată în realitate'],
      ['unclear_atmosphere', 'Nu-mi dădeam seama de atmosferă'], ['hard_to_compare', 'Era greu să compar mai multe localuri'],
      ['irrelevant_reviews', 'Nu găseam recenzii relevante'], ['none', 'Nu am întâmpinat dificultăți'], ['other', 'Altceva'],
    ]),
  },
  {
    id: 'q6_decision_time', title: 'Cât timp ai petrecut aproximativ alegând acel local?',
    options: options([['under_5', 'Sub 5 minute'], ['5_to_15', '5–15 minute'], ['15_to_30', '15–30 de minute'], ['over_30', 'Peste 30 de minute'], ['dont_remember', 'Nu îmi amintesc']]),
  },
  {
    id: 'q7_important_information', title: 'Ce informații sunt cele mai importante pentru tine atunci când alegi un loc de ieșit?', max: 3,
    options: options([
      ['prices', 'Prețurile'], ['atmosphere', 'Atmosfera și designul interior'], ['distance', 'Distanța'], ['menu', 'Meniul'],
      ['reviews', 'Recenziile și experiențele altor clienți'], ['visuals', 'Fotografiile sau videoclipurile'], ['discounts', 'Reducerile disponibile'],
    ]),
  },
  {
    id: 'q8_review_format', title: 'Ce tip de recenzii te ajută cel mai mult să îți faci o idee despre un local?',
    options: options([
      ['customer_videos', 'Videoclipuri scurte realizate de clienți'], ['customer_photos', 'Fotografii realizate de clienți'],
      ['text', 'Recenzii scrise'], ['combination', 'O combinație dintre acestea'], ['none', 'Nu mă bazez pe recenzii'],
    ]),
  },
  {
    id: 'q9_review_history', title: 'În ultimele 6 luni, ai publicat o recenzie despre un restaurant, o cafenea sau un alt local?',
    options: options([['video', 'Da, cu videoclip'], ['photos', 'Da, cu fotografii'], ['text', 'Da, doar text'], ['no', 'Nu']]),
  },
  {
    id: 'q10_review_motivation', title: 'Ce te-ar motiva cel mai mult să publici o recenzie sinceră cu poză sau videoclip?',
    options: options([
      ['future_discount', 'O reducere la o vizită viitoare'], ['points', 'Puncte sau recompense în aplicație'],
      ['help_others', 'Să ajut alți oameni să descopere localul'], ['none', 'Nimic, nu vreau să public recenzii'],
    ]),
  },
];

export const crossCheckFollowUp = {
  id: 'q4_checked_information', title: 'Ce ai vrut să verifici?', max: 2, other: 'other', placeholder: 'Scrie ce ai vrut să verifici...',
  options: options([
    ['prices_menu', 'Prețurile sau meniul'], ['distance', 'Distanța și locația'], ['real_visuals', 'Fotografii sau videoclipuri reale'],
    ['reviews', 'Recenzii'], ['hours_availability', 'Programul sau disponibilitatea'], ['other', 'Altceva'],
  ]),
};

const recentOnly = new Set(['q3_discovery_source', 'q4_cross_check', 'q6_decision_time']);
const definitions = [...questions, crossCheckFollowUp];

export function visibleQuestions(answers) {
  return questions.filter((q) => answers.q2_search_frequency !== 'never' || !recentOnly.has(q.id));
}

export function hasOther(question, value) {
  return Boolean(question.other && (Array.isArray(value) ? value.includes(question.other) : value === question.other));
}

export function toggleSelection(question, selected = [], value) {
  if (selected.includes(value)) return selected.filter((item) => item !== value);
  if (value === question.exclusive) return [value];
  const next = selected.filter((item) => item !== question.exclusive);
  return next.length < question.max ? [...next, value] : selected;
}

export function cleanAnswers(answers) {
  const cleaned = {};
  const visible = new Set(visibleQuestions(answers).map((q) => q.id));
  if (visible.has('q4_cross_check') && answers.q4_cross_check === 'yes') visible.add(crossCheckFollowUp.id);
  for (const question of definitions) {
    if (!visible.has(question.id)) continue;
    const value = answers[question.id];
    if (value !== undefined) cleaned[question.id] = Array.isArray(value) ? [...value] : value;
    if (hasOther(question, value) && typeof answers[`${question.id}_other`] === 'string') cleaned[`${question.id}_other`] = answers[`${question.id}_other`].trim();
  }
  return cleaned;
}

export function updateAnswer(answers, id, value) {
  const next = { ...answers, [id]: value };
  if (id === 'q2_search_frequency' && answers[id] && ((answers[id] === 'never') !== (value === 'never'))) {
    delete next.q5_difficulties;
    delete next.q5_difficulties_other;
  }
  const cleaned = cleanAnswers(next);
  // Keep spaces while typing; trim only on serialization/validation.
  for (const key of Object.keys(cleaned)) if (key.endsWith('_other')) cleaned[key] = next[key];
  return cleaned;
}

export function questionError(question, answers) {
  const value = answers[question.id];
  const valid = new Set(question.options.map((option) => option.value));
  if (question.max) {
    if (!Array.isArray(value) || !value.length) return 'Selectează cel puțin un răspuns.';
    if (value.length > question.max || new Set(value).size !== value.length || value.some((item) => !valid.has(item))) return `Selectează cel mult ${question.max} răspunsuri.`;
    if (question.exclusive && value.includes(question.exclusive) && value.length > 1) return 'Opțiunea fără dificultăți nu poate fi combinată cu alte răspunsuri.';
  } else if (!valid.has(value)) return 'Selectează un răspuns.';
  if (hasOther(question, value) && !answers[`${question.id}_other`]?.trim()) return 'Completează câmpul pentru „Altele / Altceva”.';
  if (hasOther(question, value) && answers[`${question.id}_other`].trim().length > 500) return 'Folosește cel mult 500 de caractere.';
  if (question.id === 'q4_cross_check' && value === 'yes') return questionError(crossCheckFollowUp, answers);
  return '';
}

export function emailError(email) {
  const value = email.trim();
  return value && (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) ? 'Introdu o adresă de email validă sau lasă câmpul gol.' : '';
}

export function buildResponse(answers, email, submittedAt) {
  const cleaned = cleanAnswers(answers);
  for (const question of visibleQuestions(cleaned)) {
    const error = questionError(question, cleaned);
    if (error) throw new Error(error);
  }
  const error = emailError(email);
  if (error) throw new Error(error);
  return { surveyVersion: '2.0', submittedAt, answers: cleaned, ...(email.trim() ? { email: email.trim() } : {}) };
}