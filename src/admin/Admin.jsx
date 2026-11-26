import { useEffect, useMemo, useRef, useState } from 'react';
import { configured, login, logout, startSession } from './adminClient.js';
import { analyticsQuestions, dateFormatter, filterRecords, formatPercent, hasValidEmail, overview, participation, prepareRecords, questionStats } from './analytics.js';
import { questions } from '../survey.js';
import './admin.css';

const messages = {
  loading: 'Se verifică sesiunea…', 'loading-data': 'Se verifică accesul și se sincronizează răspunsurile…',
  unconfigured: 'Accesul la date este oprit până la configurarea UID-ului și confirmarea regulilor de administrator.',
  unauthorized: 'Contul autentificat nu este administrator autorizat. Nu au fost solicitate răspunsuri.',
  'permission-denied': 'Firestore a refuzat accesul. Verifică UID-ul și regulile publicate. Datele au fost eliminate din panou.',
  'data-error': 'Sincronizarea nu este disponibilă. Verifică rețeaua și reconectează-te.',
  'auth-error': 'Sesiunea nu poate fi verificată. Reîncarcă pagina pentru a încerca din nou.',
};
const insightTitles = {
  q3_discovery_source: 'Descoperirea localurilor', q4_cross_check: 'Verificarea pe altă platformă',
  q4_checked_information: 'Informațiile verificate', q5_difficulties: 'Dificultăți în alegere',
  q6_decision_time: 'Timpul de alegere', q7_important_information: 'Informații importante',
  q8_review_format: 'Formatul recenziilor', q9_review_history: 'Publicarea recenziilor', q10_review_motivation: 'Motivația pentru contribuții',
};

function Distribution({ stats, index }) {
  return <article className="admin-panel distribution" id={stats.id}>
    <div className="admin-section-caption">{index === 4 ? 'Q4 · Detaliu condițional' : `Întrebarea ${index < 4 ? index + 1 : index}`}</div>
    <h3>{stats.title}</h3>
    {stats.generalTitle && <p className="admin-muted">Pentru „Deloc”: {stats.generalTitle}</p>}
    <p className="admin-muted">{stats.total} respondenți eligibili care au răspuns{stats.max ? ' · selecție multiplă; procentele pot depăși 100% în total' : ''}.</p>
    {stats.total === 0 && <p className="admin-empty">Niciun răspuns eligibil în acest eșantion.</p>}
    <div className="admin-bars">{stats.options.map((option) => <div className="admin-bar-row" key={option.value}>
      <div className="admin-bar-label"><span>{option.label}</span><strong>{option.count} <small>· {stats.total ? formatPercent(option.percentage) : '—'}</small></strong></div>
      <div className="admin-bar-track" aria-hidden="true"><div style={{ width: `${option.percentage}%` }} /></div>
    </div>)}</div>
  </article>;
}

function Dashboard({ documents, receivedAt }) {
  const [segment, setSegment] = useState('all');
  const [days, setDays] = useState('all');
  const [chartDays, setChartDays] = useState(7);
  const [showEmails, setShowEmails] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(timer); }, []);
  const current = useMemo(() => new Date(Math.max(now.getTime(), receivedAt.getTime())), [now, receivedAt]);
  const prepared = useMemo(() => prepareRecords(documents, current), [documents, current]);
  const records = useMemo(() => filterRecords(prepared.records, segment, days, current), [prepared, segment, days, current]);
  const summary = overview(records, current);
  const statistics = analyticsQuestions.map((q) => questionStats(records, q));
  const series = participation(records, chartDays, current);
  const maximum = Math.max(1, ...series.map((d) => d.count));
  const emails = records.filter(hasValidEmail);
  return <>
    <section className="admin-panel admin-filters" aria-label="Filtre">
      <label>Categoria respondenților<select value={segment} onChange={(e) => setSegment(e.target.value)} id="segment-filter">
        <option value="all">Toți respondenții</option>{questions[0].options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select></label>
      <label>Perioada<select value={days} onChange={(e) => setDays(e.target.value)} id="date-filter"><option value="all">Toate datele</option><option value="7">Ultimele 7 zile</option><option value="30">Ultimele 30 de zile</option></select></label>
      <div className="admin-sample"><strong data-testid="sample">{records.length}</strong><span>respondenți în eșantion</span></div>
    </section>
    <p className="admin-muted">Doar trimiteri v2.0 complete, cu răspunsuri valide și timestamp valid, nu în viitor. {prepared.invalid} documente v2.0 incomplete / invalide excluse. Documentele altor versiuni nu sunt solicitate. Toate cifrele de mai jos respectă filtrele.</p>
    {records.length > 0 && records.length < 10 && <p className="admin-warning">Eșantion mic (sub 10 respondenți): procentele sunt descriptive, nu o concluzie despre piață.</p>}
    {records.length === 0 && <p className="admin-panel admin-empty">Nicio trimitere validă pentru filtrele selectate. Statisticile vor apărea automat când există date eligibile.</p>}
    <section id="overview" className="admin-metrics" aria-label="Indicatori principali">
      {[
        ['Participanți', summary.total, 'Trimiteri valide v2.0'],
        ['Participanți astăzi', summary.today, 'Zi calendaristică · București'],
        ['Participanți în ultimele 7 zile', summary.week, 'Astăzi + 6 zile calendaristice'],
        ['Conversie email', summary.total ? formatPercent(summary.conversion) : '—', `${summary.emails} din ${summary.total} au oferit email valid`],
      ].map(([title, value, detail]) => <article className="admin-panel admin-metric" key={title}><h2>{title}</h2><strong>{value}</strong><p>{detail}</p></article>)}
    </section>
    <section id="participation" className="admin-panel">
      <div className="admin-section-heading"><div><span className="admin-section-caption">Activitate · Europe/Bucharest</span><h2>Participare în timp</h2></div>
        <label>Interval grafic<select id="chart-filter" value={chartDays} onChange={(e) => setChartDays(Number(e.target.value))}><option value="7">7 zile</option><option value="30">30 de zile</option></select></label></div>
      <p className="admin-muted">Calendar local, inclusiv astăzi. Graficul intersectează filtrele de categorie și perioadă.</p>
      <div className="admin-timeline" role="img" aria-label={`Trimiteri zilnice: ${series.map((d) => `${d.day}: ${d.count}`).join('; ')}`}>
        {series.map((d) => <div className="admin-day" key={d.day} title={`${d.day}: ${d.count}`}><span className="admin-day-count">{d.count}</span><div className="admin-day-track"><div style={{ height: `${d.count / maximum * 100}%` }} /></div><span className="admin-day-label">{d.day.slice(8)}</span></div>)}
      </div><div className="admin-range"><span>{series[0].day}</span><span>{series.at(-1).day}</span></div>
      <details className="admin-chart-data"><summary>Datele graficului, în format text</summary><ul>{series.map((d) => <li key={d.day}>{d.day}: {d.count} trimiteri</li>)}</ul></details>
    </section>
    <section id="insights"><div className="admin-section-heading"><div><span className="admin-section-caption">Semnale, nu presupuneri</span><h2>Insights</h2></div></div>
      <p className="admin-muted">Cele mai selectate opțiuni din eșantionul curent; egalitățile sunt afișate. Nu sunt aplicate praguri de succes. Q4 măsoară verificarea ultimului local pe altă platformă, nu frecvența schimbării platformelor; Q9 măsoară publicarea în ultimele 6 luni, nu numărul de recenzii.</p>
      <div className="admin-insights">{statistics.filter((s) => insightTitles[s.id]).map((s) => {
        const highest = Math.max(...s.options.map((o) => o.count));
        return <article className="admin-panel" key={s.id}><h3>{insightTitles[s.id]}</h3>{highest ? s.options.filter((o) => o.count === highest).map((o) => <p key={o.value}>{o.label} <strong>{o.count}/{s.total} · {formatPercent(o.percentage)}</strong></p>) : <p className="admin-muted">Fără răspunsuri eligibile.</p>}<a href={`#${s.id}`}>Vezi distribuția completă →</a></article>;
      })}</div>
    </section>
    <section id="questions"><div className="admin-section-heading"><div><span className="admin-section-caption">Distribuții complete</span><h2>Toate cele 10 întrebări</h2></div></div>
      <div className="admin-distributions">{statistics.map((s, i) => <Distribution key={s.id} stats={s} index={i} />)}</div>
    </section>
    <section id="recent" className="admin-panel"><h2>Ultimele {Math.min(20, records.length)} trimiteri</h2><p className="admin-muted">Din eșantionul filtrat. Adresele de email nu sunt afișate în tabel.</p>
      <div className="admin-table-wrap"><table><thead><tr><th>Data și ora · București</th><th>Categorie</th><th>Email valid</th></tr></thead><tbody>{records.slice(0, 20).map((r) => <tr key={r.id}><td>{dateFormatter.format(r.date)}</td><td>{questions[0].options.find((o) => o.value === r.answers.q1_bucharest_connection)?.label}</td><td>{hasValidEmail(r) ? 'Da' : 'Nu'}</td></tr>)}</tbody></table></div>
      {!records.length && <p className="admin-empty">Nu există trimiteri eligibile.</p>}
    </section>
    <section id="emails" className="admin-panel"><span className="admin-section-caption">Acces restricționat</span><h2>Emailuri pentru invitații</h2><p>{summary.emails} respondenți · {summary.total ? formatPercent(summary.conversion) : '—'} din eșantion. Nicio invitație nu este trimisă automat.</p>
      <button type="button" className="admin-button" aria-expanded={showEmails} onClick={() => setShowEmails(!showEmails)}>{showEmails ? 'Ascunde adresele' : 'Afișează adresele de email'}</button>
      {showEmails && <div className="admin-email-list">{emails.length ? <ul>{emails.map((r) => <li key={r.id}>{r.email.trim()}</li>)}</ul> : <p>Nu există adrese valide în eșantion.</p>}</div>}
    </section>
  </>;
}

export default function Admin() {
  const [session, setSession] = useState({ status: 'loading', documents: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const stopSession = useRef(null);
  useEffect(() => {
    const stop = startSession((state) => setSession({ ...state, receivedAt: new Date() }));
    stopSession.current = stop;
    return stop;
  }, [sessionEpoch]);
  useEffect(() => {
    const title = document.title;
    document.title = 'Panou privat · Survey v2.0';
    return () => { document.title = title; };
  }, []);
  async function authenticate(event) {
    event.preventDefault(); if (busy || !configured) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError('');
    try { await login(data.get('email'), data.get('password')); form.reset(); }
    catch { setError('Autentificarea a eșuat. Verifică datele, conexiunea și activarea autentificării Email/Password.'); }
    finally { setBusy(false); }
  }
  async function leave() {
    setSigningOut(true); setError('');
    stopSession.current?.();
    try { await logout(); setSession({ status: 'signed-out', documents: [] }); setSessionEpoch((epoch) => epoch + 1); }
    catch { setError('Deconectarea nu a putut fi confirmată. Reîncarcă sau închide fila. Datele rămân ascunse.'); }
  }
  const signedOut = session.status === 'signed-out';
  return <main className="admin-shell">
    <header className="admin-header"><a href="/" className="admin-brand">BUCUREȘTI <span>INSIGHTS / v2.0</span></a><span className="admin-private">● Panou privat</span>
      {!signedOut && session.status !== 'loading' && <button type="button" className="admin-button" onClick={leave}>Deconectare</button>}</header>
    <div className="admin-layout"><nav className="admin-nav" aria-label="Secțiuni panou"><a href="#overview">Prezentare</a><a href="#participation">Participare</a><a href="#insights">Insights</a><a href="#questions">Întrebări</a><a href="#recent">Trimiteri</a><a href="#emails">Emailuri</a></nav>
      <div className="admin-content"><div className="admin-title"><span className="admin-section-caption">Cercetare · Descoperirea localurilor</span><h1>Survey Intelligence</h1><p className="admin-muted">Survey v2.0 · București · {session.status === 'ready' && !signingOut ? 'Sincronizare în timp real activă' : 'Acces exclusiv administratorului'}</p></div>
        {error && <p className="admin-error" role="alert">{error}</p>}
        {signedOut ? <section className="admin-panel admin-login"><h2>Autentificare administrator</h2><p className="admin-muted">Cont Firebase autorizat explicit. Nu există înregistrare publică.</p>
          {!configured && <p className="admin-warning">Panoul nu este încă activat. Configurează UID-ul și confirmă publicarea manuală a regulilor; niciun răspuns nu va fi citit.</p>}
          <form onSubmit={async (event) => { setSigningOut(false); await authenticate(event); }}><label>Email<input name="email" type="email" autoComplete="username" required disabled={busy || !configured} /></label><label>Parolă<input name="password" type="password" autoComplete="current-password" required disabled={busy || !configured} /></label><button className="admin-button admin-primary" disabled={busy || !configured}>{busy ? 'Se autentifică…' : 'Autentificare'}</button></form>
        </section> : signingOut ? <p role="status">Sesiune închisă în interfață. {error ? 'Închide fila pentru siguranță.' : 'Se deconectează…'}</p>
          : session.status === 'ready' ? <Dashboard documents={session.documents} receivedAt={session.receivedAt} /> : <p className="admin-panel" role={session.status.includes('error') || session.status === 'permission-denied' || session.status === 'unauthorized' ? 'alert' : 'status'}>{messages[session.status]}</p>}
      </div></div>
  </main>;
}