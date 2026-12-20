import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import CustomerAvatar from '../components/CustomerAvatar.jsx';
import LoanPick from '../components/LoanPick.jsx';
import { inWords } from '../words.js';
import { LoanSummary, PrintSlip, KIND_SHORT, dmy, inr } from './Billing.jsx';

// PaidOn is India time without a zone, marked as UTC: show it as it is
const time = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }) : '');
const round2 = (n) => Math.round(n * 100) / 100;
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const rateIn = (v) => money(v).slice(0, 5);
const dayDiff = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : 0);
// Interest for exact days: principal x rate% per month x 12 / 365 x days, to the rupee (same as the server)
const interestFor = (principal, rate, days) => Math.round((Number(principal) * Number(rate) / 100) * 12 / 365 * days);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const MAX_RATE = 30;
const EMPTY = { rate: '', paid: '', paidTouched: false, principal: '', mode: 'Cash', remarks: '' };

// Collections -> Receive Payment: interest up to today and / or part of the loan amount; the loan stays open on the balance
export default function ReceivePayment() {
  const t = useT();
  const { can } = useAuth();
  const canAdd = can('collections.receive', 'add');
  const [loanId, setLoanId] = useState(null);
  const [loan, setLoan] = useState(null);
  const [payDate, setPayDate] = useState(''); // today, as the server has it
  const [err, setErr] = useState('');
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // the payment just saved
  const [printId, setPrintId] = useState(null);
  const [todayList, setTodayList] = useState(null);
  const [showToday, setShowToday] = useState(false); // the list of today's payments stays closed until asked for
  const [summary, setSummary] = useState(null); // { loanNo, s }: the loan chosen, or the one just paid on

  const loadToday = () => api('/collections/receive/today').then(setTodayList).catch(() => setTodayList({ payments: [], total: 0 }));
  useEffect(() => { loadToday(); }, []);
  useEffect(() => {
    setErr(''); setLoan(null); setError(''); setF(EMPTY);
    if (loanId) setSummary(null);
    if (!loanId) return undefined;
    let live = true;
    api(`/collections/receive/loans/${loanId}`).then((d) => {
      if (!live) return;
      setLoan(d.loan); setPayDate(d.today); setSummary({ loanNo: d.loan.loanNo, s: d.summary });
      // rate: the last collection, else the loan's own rate, else Configuration -> Interest Rates
      const rate = [d.loan.lastRate, d.loan.interestRate, d.loan.configRate].find((x) => Number(x) > 0);
      setF({ ...EMPTY, rate: rate ? String(Math.min(Number(rate), MAX_RATE)) : '' });
    }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [loanId]);

  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });
  const balance = Number(loan?.principal) || 0;
  const days = loan ? Math.max(0, dayDiff(loan.interestFrom, payDate)) : 0;
  const interest = days > 0 && Number(f.rate) > 0 ? interestFor(balance, f.rate, days) : 0;
  const paid = f.paidTouched ? f.paid : String(interest);
  const part = Number(f.principal) || 0;
  const total = round2((Number(paid) || 0) + part);
  const left = round2(balance - part);
  const less = f.paidTouched && Number(paid) < interest; // interest let off
  const full = !!loan && part >= balance;

  const reset = () => { setLoanId(null); setLoan(null); setF(EMPTY); setError(''); };
  const cancel = () => { reset(); setSummary(null); };
  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!loan) return setError(t('Choose the loan'));
    if (days > 0 && !(Number(f.rate) > 0)) return setError(t('Enter the interest rate (% per month)'));
    if (Number(f.rate) > MAX_RATE) return setError(t('Interest rate can be at most 30%'));
    if (full) return setError(t('To pay the full loan amount, use Loan Closure'));
    if (!(total > 0)) return setError(t('Enter the amount received'));
    if (!window.confirm(t('Receive {a} for loan {no}? Interest {i}, principal {p}.', { a: inr(total), no: loan.loanNo, i: inr(paid), p: inr(part) }))) return;
    setBusy(true);
    try {
      const r = await api('/collections/receive', { method: 'POST', body: {
        loanId: loan.id, payDate, balance, rate: Number(f.rate) || 0, interestPaid: Number(paid) || 0, principalPaid: part, mode: f.mode, remarks: f.remarks,
      } });
      toast(t('{a} received for loan {no}', { a: inr(r.total), no: r.loanNo }));
      setDone(r);
      setSummary(null);
      reset();
      // the summary with this payment in it; the payment is saved even if this cannot be loaded
      api(`/collections/receive/loans/${loan.id}`).then((d) => setSummary((o) => o || { loanNo: d.loan.loanNo, s: d.summary })).catch(() => {});
      loadToday();
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title={t('Receive Payment')} icon="wallet" subtitle={t('Receive interest and part of the loan amount. The loan stays open on the balance.')}>
        {can('collections.history') && <Link className="btn light" to="/collections/history"><Icon name="list" size={16} /> {t('Payment History')}</Link>}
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
                      <strong>{loan.customerName}</strong>
                      {loan.mobile && <small className="cust-mob"><Icon name="phone" size={13} /> {loan.mobile}</small>}
                    </div>
                    <button type="button" className="btn sm ghost-2" onClick={cancel}>{t('Change')}</button>
                  </div>
                ) : <LoanPick endpoint="/collections/receive/loans" onPick={(l) => { setLoanId(l.id); setDone(null); }} />}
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
                        [t('Customer code'), loan.code],
                        [t('Loan date'), dmy(loan.loanDate)],
                        [t('Loan amount'), inr(balance + Number(loan.partPaid))],
                        [t('Part payments so far'), Number(loan.partPaid) > 0 ? inr(loan.partPaid) : ''],
                        [t('Balance loan amount'), inr(balance)],
                        [t('Articles'), loan.articles],
                        [t('Agreed redemption date'), loan.dueDate && dmy(loan.dueDate)],
                        [t('Interest paid up to'), loan.paidTo ? dmy(loan.paidTo) : t('Not paid yet')],
                        [t('Interest paid so far'), Number(loan.interestPaidSoFar) > 0 ? inr(loan.interestPaidSoFar) : ''],
                      ].map(([k, v]) => <div key={k} className={`pd-row${v ? '' : ' empty'}`}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
                    </dl>
                  </section>
                </div>
              </div>
            )}
          </div>

          {/* right: 1. interest due today, 2. payment, 3. total and balance */}
          <div className="panel loan-main">
            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="calendar" size={16} /></span><span><small>1.</small> {t('Interest due')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five six amt-row">
                <label><span className="lbl">{t('Interest from')}</span><input type="date" value={loan?.interestFrom || ''} readOnly tabIndex={-1} className="total-wt" title={t('Loan date, or where interest was last paid up to')} /></label>
                <label><span className="lbl">{t('Payment date')}</span><input type="date" value={loan ? payDate : ''} readOnly tabIndex={-1} className="total-wt" title={t('Today: interest is settled up to the day the payment is received')} /></label>
                <label><span className="lbl">{t('No. of days')}</span><input value={loan ? days : ''} readOnly tabIndex={-1} className="total-wt" /></label>
                <label><span className="lbl">{t('Interest % / month')}</span><input value={f.rate} onChange={set('rate', rateIn)} inputMode="decimal" placeholder="1.5" disabled={!loan || !days} className={Number(f.rate) > MAX_RATE ? 'bad' : ''} /></label>
                <label><span className="lbl">{t('Interest due (₹)')}</span><input value={loan ? inr(interest) : ''} readOnly tabIndex={-1} className="total-wt ic-due" /></label>
                <label><span className="lbl" title={t('Change it if the customer pays a different amount')}>{t('Interest received (₹)')}</span>
                  <input value={loan ? paid : ''} onChange={(e) => setF({ ...f, paid: money(e.target.value), paidTouched: true })} inputMode="decimal" disabled={!loan || !days} /></label>
              </div>
              {loan && days === 0 && <p className="hint">{t('Interest is already paid up to today: nothing is due.')}</p>}
              {less && <p className="hint warn-txt">{t('{a} of the interest is let off.', { a: inr(interest - Number(paid)) })}
                {' '}<button type="button" className="link-btn" onClick={() => setF({ ...f, paid: '', paidTouched: false })}>{t('Use {i}', { i: inr(interest) })}</button></p>}
            </div>

            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="wallet" size={16} /></span><span><small>2.</small> {t('Payment')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five six amt-row">
                <label><span className="lbl" title={t('Part of the loan amount paid back now')}>{t('Principal received (₹)')}</span>
                  <input value={f.principal} onChange={set('principal', money)} inputMode="decimal" placeholder="0" disabled={!loan} className={full ? 'bad' : ''} /></label>
                <label><span className="lbl">{t('Payment mode')}</span>
                  <select value={f.mode} onChange={set('mode')} disabled={!loan}>{MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select>
                </label>
                <label className="rp-remarks"><span className="lbl">{t('Remarks')}</span><input value={f.remarks} onChange={set('remarks')} maxLength={250} disabled={!loan} /></label>
              </div>
              {full && <p className="hint warn-txt">{t('To pay the full loan amount, use Loan Closure')}{can('loans.closure') && <> · <Link to="/loans/closure">{t('Loan Closure')}</Link></>}</p>}
            </div>

            <div className="loan-sec-bar sum">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="rupee" size={16} /></span><span><small>3.</small> {t('Amount to collect')}</span></h3>
            </div>
            {loan ? (
              <div className="rn-sum">
                <div><span>{t('Interest received')}</span><b>{inr(paid)}</b>{days > 0 && <small>{t('{d} days', { d: days })}</small>}</div>
                <div><span>{t('Principal received')}</span><b>{inr(part)}</b>{!full && <small>{t('Balance loan amount')}: {inr(left)}</small>}</div>
                <div className="rn-net"><span>{t('Collect from the customer')}</span><b>{inr(total)}</b>{total > 0 && <small>{inWords(total)}</small>}</div>
              </div>
            ) : <p className="panel-note">{t('Search and choose an open loan to receive a payment.')}</p>}

            {done && (
              <div className="sum-bar ic-done">
                <span className="sum-ok"><Icon name="check" size={16} />
                  {t('{a} received for loan {no} (receipt {r}). Balance loan amount: {b}', { a: inr(done.total), no: done.loanNo, r: [done.interestReceipt, done.principalReceipt].filter(Boolean).join(', '), b: inr(done.balance) })}</span>
                <button type="button" className="btn sm" onClick={() => setPrintId(done.ids[0])}><Icon name="file" size={15} /> {t('Print receipt')}</button>
              </div>
            )}

            {summary?.s && (
              <div className="pay-sum">
                <div className="loan-sec-bar">
                  <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="file" size={16} /></span><span>{t('Loan Summary')} · {summary.loanNo}</span>
                    {loan && <em>{t('Before this payment')}</em>}</h3>
                </div>
                <LoanSummary s={summary.s} t={t} />
              </div>
            )}

            {!loan && (
              <>
                <div className="loan-sec-bar">
                  <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="clock" size={16} /></span><span>{t('Received today')}</span>
                    <em>{showToday && todayList ? t('Total {a}', { a: inr(todayList.total) }) : ''}</em></h3>
                  <button type="button" className="btn sm ghost-2" aria-expanded={showToday} onClick={() => setShowToday(!showToday)}><Icon name={showToday ? 'chevD' : 'chevR'} size={14} /> {t(showToday ? 'Hide' : 'Show')}</button>
                </div>
                {showToday && <div className="table-wrap">
                  <table className="grid ic-table">
                    <thead><tr><th>{t('Receipt No')}</th><th>{t('Time')}</th><th>{t('Type')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th>
                      <th>{t('Mode')}</th><th className="num">{t('Amount')}</th><th className="num">{t('Print')}</th></tr></thead>
                    <tbody>
                      {todayList?.payments.map((h) => (
                        <tr key={h.id}><td>{h.receiptNo || '—'}</td><td>{time(h.paidOn)}</td><td><span className={`pill k-${h.kind}`}>{t(KIND_SHORT[h.kind] || h.kind)}</span></td><td>{h.loanNo}</td>
                          <td>{h.customerName} <small className="code">{h.code}</small></td><td>{t(h.mode || 'Cash')}</td><td className="num"><b>{inr(h.amount)}</b></td>
                          <td className="num"><button type="button" className="btn sm ghost-2 icon-only" onClick={() => setPrintId(h.id)} title={t('Print receipt')} aria-label={t('Print receipt')}><Icon name="file" size={15} /></button></td></tr>
                      ))}
                      {todayList && !todayList.payments.length && <tr><td colSpan={8} className="empty-row">{t('No payments received today yet.')}</td></tr>}
                    </tbody>
                  </table>
                </div>}
              </>
            )}
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        {canAdd && (
          <div className="form-actions sticky">
            <span className="muted-cell">{t('* required')}</span>
            <button type="button" className="btn ghost-2" onClick={cancel} disabled={busy || !loan}>{t('Cancel')}</button>
            <button className="btn" disabled={busy || !loan}>{busy ? t('Saving…') : t('Receive Payment')}</button>
          </div>
        )}
      </form>
      {printId && <PrintSlip id={printId} onDone={() => setPrintId(null)} />}
    </>
  );
}
