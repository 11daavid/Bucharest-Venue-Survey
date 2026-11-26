import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, MapPin, Share2 } from 'lucide-react';
import { submitResponse as saveResponse } from './surveyRepository.js';
import { COMPLETED_KEY, readStorage } from './submission.js';
import { crossCheckFollowUp, emailError, questionError, questions, toggleSelection, updateAnswer, visibleQuestions } from './survey.js';
import './App.css';

function Choices({ question, answers, onChange }) {
  const selected = answers[question.id];
  const count = Array.isArray(selected) ? selected.length : 0;
  return (
    <fieldset className="choices" aria-describedby={question.max ? `${question.id}-hint` : undefined}>
      <legend className="sr-only">{question.title}</legend>
      {question.max && (
        <div className="choice-hint" id={`${question.id}-hint`}>
          <span>Alege cel mult {question.max} răspunsuri.</span>
          <span className="selection-count" role="status">{count}/{question.max} selectate</span>
        </div>
      )}
      {question.options.map((option) => {
        const checked = question.max ? selected?.includes(option.value) || false : selected === option.value;
        const atLimit = question.max && count >= question.max && !checked && option.value !== question.exclusive;
        const inputId = `${question.id}-${option.value}`;
        return (
          <div className="option-group" key={option.value}>
            <label className={`answer-option${checked ? ' is-selected' : ''}${atLimit ? ' is-unavailable' : ''}`} htmlFor={inputId}>
              <input id={inputId} name={question.id} value={option.value} type={question.max ? 'checkbox' : 'radio'} checked={checked} disabled={Boolean(atLimit)}
                onChange={() => onChange(question.id, question.max ? toggleSelection(question, selected, option.value) : option.value)} />
              <span>{option.label}</span>
              <span className={`choice-mark${question.max ? ' is-checkbox' : ''}`} aria-hidden="true">{checked && <Check size={14} />}</span>
            </label>
            {checked && option.value === question.other && (
              <div className="conditional-input">
                <label htmlFor={`${question.id}-other-text`}>Te rugăm să specifici <span>(obligatoriu)</span></label>
                <input id={`${question.id}-other-text`} type="text" required maxLength={500} placeholder={question.placeholder} value={answers[`${question.id}_other`] || ''}
                  onChange={(event) => onChange(`${question.id}_other`, event.target.value)} />
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

export default function SurveyApp({ submitResponse = saveResponse }) {
  const [step, setStep] = useState('intro');
  const [answers, setAnswers] = useState({});
  const [email, setEmail] = useState('');
  const [completed, setCompleted] = useState(() => readStorage(COMPLETED_KEY) === 'true');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [manualLink, setManualLink] = useState('');
  const heading = useRef(null);
  const submitting = useRef(false);
  const visible = visibleQuestions(answers);
  const index = visible.findIndex((q) => q.id === step);
  const question = visible[index];
  const isEmail = step === 'email';
  const success = completed || step === 'success';
  const screenKey = success ? 'success' : step;
  const progressIndex = isEmail ? visible.length : Math.max(0, index);
  const totalScreens = visible.length + 1;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [screenKey]);

  const changeAnswer = (id, value) => {
    setAnswers((previous) => updateAnswer(previous, id, value));
    setError('');
  };

  const back = () => {
    if (submitting.current) return;
    setError('');
    setStep(isEmail ? visible.at(-1).id : index > 0 ? visible[index - 1].id : 'intro');
  };

  const continueSurvey = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    const validation = isEmail ? emailError(email) : questionError(question, answers);
    if (validation) { setError(validation); return; }
    setError('');
    if (!isEmail) { setStep(visible[index + 1]?.id || 'email'); return; }
    submitting.current = true;
    setIsSubmitting(true);
    try {
      await submitResponse(answers, email);
      setCompleted(true);
      setStep('success');
    } catch {
      setError('Răspunsurile nu au putut fi salvate. Verifică conexiunea și încearcă din nou. Răspunsurile tale sunt păstrate pe acest ecran.');
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const share = async () => {
    const url = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    setShareMessage('');
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Sondaj Ieșiri București', text: 'Cum alegi unde să ieși în București?', url });
        return;
      } catch (failure) { if (failure.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareMessage('Link copiat! Îl poți trimite prietenilor.');
    } catch {
      setManualLink(url);
      setShareMessage('Copiază linkul de mai jos pentru a distribui sondajul.');
    }
  };

  return (
    <main className="survey-shell">
      <div className="survey-container">
        <div className="survey-brand"><MapPin size={16} aria-hidden="true" /> BUCUREȘTI <span>·</span> LOCURI & EXPERIENȚE</div>
        {!success && step !== 'intro' && (
          <div className="survey-progress">
            <div className="progress-caption"><span>{isEmail ? 'Ultimul pas · Email opțional' : `Întrebarea ${index + 1} din ${visible.length}`}</span><span>{Math.round(progressIndex / totalScreens * 100)}%</span></div>
            <div className="progress-track" role="progressbar" aria-label="Progresul sondajului" aria-valuemin={0} aria-valuemax={totalScreens} aria-valuenow={progressIndex}>
              <div style={{ width: `${progressIndex / totalScreens * 100}%` }} />
            </div>
          </div>
        )}
        <section className="survey-card" key={screenKey} aria-labelledby="screen-heading">
          {success ? (
            <div className="success-screen">
              <div className="hero-icon"><CheckCircle2 size={40} aria-hidden="true" /></div>
              <h1 id="screen-heading" ref={heading} tabIndex={-1}>Mulțumim pentru răspunsuri!</h1>
              <p>Ne-ai ajutat să înțelegem cum descoperă oamenii locuri noi în București.</p>
              <button type="button" className="button secondary" onClick={share}><Share2 size={18} aria-hidden="true" /> Distribuie sondajul</button>
              <p className="status-message" role="status">{shareMessage}</p>
              {manualLink && <input aria-label="Linkul sondajului" readOnly value={manualLink} onFocus={(event) => event.target.select()} />}
            </div>
          ) : step === 'intro' ? (
            <div className="intro-screen">
              <div className="hero-icon" aria-hidden="true">🥂</div>
              <span className="eyebrow">SONDAJ · EXPERIENȚA TA CONTEAZĂ</span>
              <h1 id="screen-heading" ref={heading} tabIndex={-1}>Cum alegi unde să ieși <span>în București?</span></h1>
              <p>Spune-ne cum descoperi și alegi restaurante, cafenele și alte locuri de ieșit. Ne interesează experiența ta, indiferent de obiceiuri.</p>
              <p className="small-text">7–10 întrebări, în funcție de răspunsuri. Emailul de la final este opțional.</p>
              <button type="button" className="button primary" onClick={() => setStep(questions[0].id)}>Începe <ArrowRight size={20} aria-hidden="true" /></button>
            </div>
          ) : (
            <form onSubmit={continueSurvey} noValidate aria-busy={isSubmitting}>
              <fieldset className="screen-fields" disabled={isSubmitting}>
                <h1 id="screen-heading" ref={heading} tabIndex={-1}>
                  {isEmail ? 'Vrei să testezi aplicația înainte de lansare?' : answers.q2_search_frequency === 'never' && question.generalTitle ? question.generalTitle : question.title}
                </h1>
                {isEmail ? (
                  <div className="email-step">
                    <p>Lucrăm la o aplicație care te ajută să descoperi localuri din București pe hartă, cu prețuri, fotografii și videoclipuri realizate de vizitatori.</p>
                    <label htmlFor="email">Emailul tău <span>(opțional)</span></label>
                    <input id="email" type="email" autoComplete="email" inputMode="email" maxLength={254} placeholder="Emailul tău (opțional)" value={email} aria-describedby="email-note form-error" aria-invalid={Boolean(emailError(email))} onChange={(event) => { setEmail(event.target.value); setError(''); }} />
                    <p id="email-note" className="small-text">Emailul va fi folosit doar pentru a te invita să testezi aplicația, dacă alegi să îl lași.</p>
                  </div>
                ) : (
                  <>
                    <Choices question={question} answers={answers} onChange={changeAnswer} />
                    {question.id === 'q4_cross_check' && answers.q4_cross_check === 'yes' && (
                      <section className="conditional-followup" aria-labelledby="followup-heading">
                        <h2 id="followup-heading">Ce ai vrut să verifici?</h2>
                        <Choices question={crossCheckFollowUp} answers={answers} onChange={changeAnswer} />
                      </section>
                    )}
                  </>
                )}
                <div id="form-error" className="form-error" role="alert">{error}</div>
                {isSubmitting && <p className="small-text" role="status">Se salvează răspunsurile. Te rugăm să nu închizi pagina.</p>}
                <div className="navigation">
                  <button type="button" className="button back" onClick={back}><ArrowLeft size={18} aria-hidden="true" /> Înapoi</button>
                  <button type="submit" className="button primary" disabled={isSubmitting}>
                    {isSubmitting ? 'Se trimite...' : isEmail ? 'Finalizează sondajul' : 'Continuă'}
                    {!isSubmitting && <ArrowRight size={18} aria-hidden="true" />}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </section>
        <p className="survey-footer">Perspective reale. Locuri noi. București.</p>
      </div>
    </main>
  );
}