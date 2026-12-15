import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import CustomerAvatar from '../components/CustomerAvatar.jsx';
import { inWords } from '../words.js';

// Today's date on this computer (India time)
const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const dmyTime = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()} ${x.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const rateIn = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 5);
// days from one YYYY-MM-DD date up to another
const dayDiff = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : 0);
// Interest for exact days: principal x rate% per month x 12 / 365 x days, to the rupee (same as the server)
const interestFor = (principal, rate, days) => Math.round((Number(principal) * Number(rate) / 100) * 12 / 365 * days);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];

// Search an open loan by loan no, customer name / code or mobile
function LoanPick({ onPick }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef(null);

  useEffect(() => {
    if (!q.trim()) { setList([]); return undefined; }
    setBusy(true);
    const tm = setTimeout(() => {
      api(`/collections/interest/loans?q=${encodeURIComponent(q.trim())}`)
        .then((d) => { setList(d.loans); setHi(0); }).catch(() => setList([])).finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(tm);
  }, [q]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const pick = (l) => { onPick(l); setOpen(false); setQ(''); };
  const onKey = (e) => {
    if (!list.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (h + 1) % list.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h - 1 + list.length) % list.length); }
    if (e.key === 'Enter') { e.preventDefault(); pick(list[hi]); }
  };

  return (
    <div className="cust-search" ref={box}>
      <div className="qa-search"><Icon name="search" size={16} />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} autoFocus
               placeholder={t('Search by loan no, customer name, code or mobile...')} aria-label={t('Loan')} /></div>
      {open && q.trim() && (
        <div className="cust-results">
          {list.map((l, i) => (
            <button type="button" key={l.id} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onClick={() => pick(l)}>
              <strong>{t('Loan No')} {l.loanNo} · {l.customerName} <small className="code">{l.code}</small></strong>
              <small>{[l.mobile, `${t('Loan date')} ${dmy(l.loanDate)}`, inr(l.principal), l.paidTo && `${t('Interest paid up to')} ${dmy(l.paidTo)}`].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
          {!busy && list.length === 0 && <p className="panel-note">{t('No open loans match “{q}”.', { q: q.trim() })}</p>}
          {busy && list.length === 0 && <p className="panel-note">{t('Loading…')}</p>}
        </div>
      )}
    </div>
  );
}

const EMPTY = () => ({ toDate: today(), rate: '', amount: '', amountTouched: false, mode: 'Cash', remarks: '' });

export default function InterestCollection() {
  const t = useT();
  const { can } = useAuth();
  const canAdd = can('collections.interest', 'add');
  const [loanId, setLoanId] = useState(null);
  const [data, setData] = useState(null); // { loan, history }
  const [err, setErr] = useState('');
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // the collection just saved
  const [todayList, setTodayList] = useState(null);

  const loadToday = () => api('/collections/interest').then(setTodayList).catch(() => setTodayList({ collections: [], total: 0 }));
  useEffect(() => { loadToday(); }, []);

  const load = (id) => {
    setErr(''); setData(null);
    return api(`/collections/interest/loans/${id}`).then((d) => {
      setData(d);
      // rate: the loan's last collection, else the rate agreed on the loan, else Configuration -> Interest Rates (type + amount)
      const pick = [d.loan.lastRate, d.loan.interestRate, d.loan.configRate].find((x) => Number(x) > 0);
      const rate = pick ? String(Number(pick)) : '';
      setF({ ...EMPTY(), rate });
    }).catch((e) => setErr(e.message));
  };
  useEffect(() => { if (loanId) load(loanId); else { setData(null); setF(EMPTY()); } }, [loanId]);

  const loan = data?.loan;
  const from = loan?.interestFrom;
  const days = loan ? dayDiff(from, f.toDate) : 0;
  const interest = loan && days > 0 && Number(f.rate) > 0 ? interestFor(loan.principal, f.rate, days) : 0;
  const perMonth = loan && Number(f.rate) > 0 ? Math.round(Number(loan.principal) * Number(f.rate) / 100) : 0;
  const amount = f.amountTouched ? f.amount : (interest ? String(interest) : '');
  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!loan) return setError(t('Choose the loan'));
    if (!(days > 0)) return setError(t('Interest up to date must be after the interest from date'));
    if (!(Number(f.rate) > 0)) return setError(t('Enter the interest rate (% per month)'));
    if (Number(f.rate) > 30) return setError(t('Interest rate can be at most 30%'));
    if (!(Number(amount) > 0)) return setError(t('Enter the amount received'));
    setBusy(true);
    try {
      const r = await api('/collections/interest', { method: 'POST', body: { loanId: loan.id, toDate: f.toDate, rate: f.rate, amount, mode: f.mode, remarks: f.remarks } });
      toast(t('Interest collected · Receipt {no}', { no: r.receiptNo }));
      setDone({ ...r, loanNo: loan.loanNo, customerName: loan.customerName, mode: f.mode });
      await Promise.all([load(loan.id), loadToday()]);
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title={t('Interest Collection')} icon="rupee" subtitle={t('Collect interest on an open jewel loan for the exact days.')}>
        {can('loans.list') && <Link className="btn light" to="/loans"><Icon name="list" size={16} /> {t('Loan List')}</Link>}
      </PageHeader>
      <form className="company" onSubmit={save}>
        <div className="loan-split ic-split">
          {/* left: find the loan, then its details */}
          <div className="panel loan-left">
            <h3 className="sec">{t('Loan')}</h3>
            <div className="form">
              <div className="field">
                <span className="field-label">{t('Loan No / customer *')}</span>
                {loan ? (
                  <div className="cust-chosen">
                    <CustomerAvatar id={loan.customerId} name={loan.customerName} hasPhoto={!!loan.hasPhoto} />
                    <div className="grow">
                      <strong>{loan.customerName} <small className="code">{loan.code}</small></strong>
                      <small>{[loan.relationName && `${loan.relationType || ''} ${loan.relationName}`.trim(), loan.mobile, loan.city].filter(Boolean).join(' · ')}</small>
                    </div>
                    <button type="button" className="btn sm ghost-2" onClick={() => { setLoanId(null); setDone(null); setError(''); }}>{t('Change')}</button>
                  </div>
                ) : <LoanPick onPick={(l) => { setLoanId(l.id); setDone(null); setError(''); }} />}
              </div>
            </div>
            {err && <p className="error">{t(err)}</p>}
            {loanId && !loan && !err && <div className="pd pd-loading">{t('Loading…')}</div>}
            {loan && (
              <div className="pd">
                <div className="pd-head"><span className="pd-title">{t('Loan details')}</span></div>
                <div className="pd-groups">
                  <section className="pd-group">
                    <dl>
                      {[
                        [t('Loan No'), loan.loanNo],
                        [t('Loan date'), dmy(loan.loanDate)],
                        [t('Loan amount'), inr(loan.principal)],
                        [t('Articles'), loan.articles],
                        [t('No. of articles'), loan.itemCount],
                        [t('Gross weight'), loan.grossWeight != null && `${Number(loan.grossWeight).toFixed(3)} g`],
                        [t('Agreed redemption date'), loan.dueDate && dmy(loan.dueDate)],
                        [t('Interest paid up to'), loan.paidTo ? dmy(loan.paidTo) : t('Not paid yet')],
                      ].map(([k, v]) => <div key={k} className={`pd-row${v ? '' : ' empty'}`}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
                    </dl>
                  </section>
                </div>
              </div>
            )}
          </div>

          {/* right: interest worked out for exact days, the amount received, and earlier collections */}
          <div className="panel loan-main">
            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="calendar" size={16} /></span><span><small>1.</small> {t('Interest calculation')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five">
                <label>{t('Interest from')}<input type="date" value={from || ''} readOnly tabIndex={-1} className="total-wt" title={t('Loan date, or where interest was last paid up to')} /></label>
                <label>{t('Interest up to *')}<input type="date" value={f.toDate} min={from || undefined} onChange={set('toDate')} required disabled={!loan} /></label>
                <label>{t('No. of days')}<input value={loan ? (days > 0 ? days : 0) : ''} readOnly tabIndex={-1} className="total-wt" /></label>
                <label>{t('Interest rate (% per month) *')}<input value={f.rate} onChange={set('rate', rateIn)} inputMode="decimal" placeholder="1.5" required disabled={!loan} /></label>
                <label>{t('Interest amount (₹)')}<input value={interest ? inr(interest) : ''} readOnly tabIndex={-1} className="total-wt ic-due" /></label>
                {loan && Number(f.rate) > 0 && (
                  <p className="hint span-all">{t('{p} × {r}% per month = {m} a month · × 12 ÷ 365 × {d} days = {i}',
                    { p: inr(loan.principal), r: f.rate, m: inr(perMonth), d: Math.max(days, 0), i: inr(interest) })}</p>
                )}
              </div>
            </div>

            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="wallet" size={16} /></span><span><small>2.</small> {t('Payment')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five">
                <label>{t('Amount received (₹) *')}<input value={amount} onChange={(e) => setF({ ...f, amount: money(e.target.value), amountTouched: true })}
                  inputMode="decimal" required disabled={!loan} /></label>
                <label>{t('Payment mode')}
                  <select value={f.mode} onChange={set('mode')} disabled={!loan}>{MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select>
                </label>
                <label className="ic-remarks">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={250} disabled={!loan} /></label>
                {Number(amount) > 0 && <p className="hint span-all words">{inr(amount)} · {inWords(amount)}</p>}
                {f.amountTouched && interest > 0 && Number(amount) !== interest && (
                  <p className="hint span-all warn-txt">{t('Amount received is different from the interest worked out ({i}).', { i: inr(interest) })}
                    {' '}<button type="button" className="link-btn" onClick={() => setF({ ...f, amount: '', amountTouched: false })}>{t('Use {i}', { i: inr(interest) })}</button></p>
                )}
              </div>
            </div>

            {done && (
              <div className="sum-bar ic-done">
                <span className="sum-ok"><Icon name="check" size={16} />
                  {t('Receipt {no}: {a} received for {d} days ({from} to {to}).', { no: done.receiptNo, a: inr(done.amount), d: done.days, from: dmy(done.fromDate), to: dmy(done.toDate) })}</span>
              </div>
            )}

            {loan && (
              <>
                <div className="loan-sec-bar">
                  <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="clock" size={16} /></span><span><small>3.</small> {t('Interest paid on this loan')}</span>
                    <em>{data.history.length ? t('Total {a}', { a: inr(data.history.reduce((s, x) => s + Number(x.amount), 0)) }) : ''}</em></h3>
                </div>
                <div className="table-wrap">
                  <table className="grid ic-table">
                    <thead><tr><th>{t('Receipt No')}</th><th>{t('Paid on')}</th><th>{t('Period')}</th><th className="num">{t('Days')}</th>
                      <th className="num">{t('Rate')}</th><th className="num">{t('Interest')}</th><th className="num">{t('Received')}</th><th>{t('Mode')}</th></tr></thead>
                    <tbody>
                      {data.history.map((h) => (
                        <tr key={h.id}><td>{h.receiptNo || '—'}</td><td>{dmyTime(h.paidOn)}</td><td>{dmy(h.fromDate)} → {dmy(h.toDate)}</td>
                          <td className="num">{h.days}</td><td className="num">{h.rate != null ? `${Number(h.rate)}%` : '—'}</td>
                          <td className="num">{h.interest != null ? inr(h.interest) : '—'}</td><td className="num"><b>{inr(h.amount)}</b></td><td>{t(h.mode || 'Cash')}</td></tr>
                      ))}
                      {!data.history.length && <tr><td colSpan={8} className="empty-row">{t('No interest collected on this loan yet.')}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {!loan && (
              <>
                <div className="loan-sec-bar">
                  <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="clock" size={16} /></span><span>{t("Today's interest collection")}</span>
                    <em>{todayList ? t('Total {a}', { a: inr(todayList.total) }) : ''}</em></h3>
                </div>
                <div className="table-wrap">
                  <table className="grid ic-table">
                    <thead><tr><th>{t('Receipt No')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th><th>{t('Period')}</th>
                      <th className="num">{t('Days')}</th><th className="num">{t('Received')}</th><th>{t('Mode')}</th></tr></thead>
                    <tbody>
                      {todayList?.collections.map((h) => (
                        <tr key={h.id} className="click" onClick={() => setLoanId(h.loanId)}><td>{h.receiptNo || '—'}</td><td>{h.loanNo}</td>
                          <td>{h.customerName} <small className="code">{h.code}</small></td><td>{dmy(h.fromDate)} → {dmy(h.toDate)}</td>
                          <td className="num">{h.days}</td><td className="num"><b>{inr(h.amount)}</b></td><td>{t(h.mode || 'Cash')}</td></tr>
                      ))}
                      {todayList && !todayList.collections.length && <tr><td colSpan={7} className="empty-row">{t('No interest collected today yet.')}</td></tr>}
                      {!todayList && <tr><td colSpan={7} className="empty-row">{t('Loading…')}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        <div className="form-actions sticky">
          <span className="muted-cell">{t('* required')}</span>
          <button type="button" className="btn ghost-2" onClick={() => { setLoanId(null); setDone(null); setError(''); }} disabled={busy || !loan}>{t('Clear')}</button>
          {canAdd && <button className="btn" disabled={busy || !loan}><Icon name="check" size={16} /> {busy ? t('Saving…') : t('Collect Interest')}</button>}
        </div>
      </form>
    </>
  );
}
