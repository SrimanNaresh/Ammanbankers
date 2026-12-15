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

// Today's date on this computer (India time)
const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const time = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const rateIn = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 5);
const dayDiff = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : 0);
// Interest for exact days: principal x rate% per month x 12 / 365 x days, to the rupee (same as the server)
const interestFor = (principal, rate, days) => Math.round((Number(principal) * Number(rate) / 100) * 12 / 365 * days);
const wtText = (w) => (w == null ? '' : `${Math.floor(Number(w))} g ${String(Math.round((Number(w) % 1) * 1000)).padStart(3, '0')} mg`);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const MAX_RATE = 30;
const EMPTY = () => ({ closeDate: today(), rate: '', paid: '', paidTouched: false, mode: 'Cash', remarks: '' });

// Loans -> Loan Closure: the customer pays back the loan amount and the interest due, and takes the articles back
export default function LoanClosure() {
  const t = useT();
  const { can } = useAuth();
  const canAdd = can('loans.closure', 'add');
  const [loanId, setLoanId] = useState(null);
  const [loan, setLoan] = useState(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // the closure just saved
  const [todayList, setTodayList] = useState(null);

  const loadToday = () => api('/closures').then(setTodayList).catch(() => setTodayList({ closures: [], total: 0 }));
  useEffect(() => { loadToday(); }, []);
  useEffect(() => {
    setErr(''); setLoan(null); setError('');
    if (!loanId) { setF(EMPTY()); return; }
    api(`/closures/loans/${loanId}`).then((d) => {
      setLoan(d.loan);
      // rate: the last collection, else the loan's own rate, else Configuration -> Interest Rates
      const rate = [d.loan.lastRate, d.loan.interestRate, d.loan.configRate].find((x) => Number(x) > 0);
      setF({ ...EMPTY(), rate: rate ? String(Math.min(Number(rate), MAX_RATE)) : '' });
    }).catch((e) => setErr(e.message));
  }, [loanId]);

  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });
  const from = loan?.interestFrom;
  const days = loan ? Math.max(0, dayDiff(from, f.closeDate)) : 0;
  const interest = loan && days > 0 && Number(f.rate) > 0 ? interestFor(loan.principal, f.rate, days) : 0;
  const paid = f.paidTouched ? f.paid : String(interest || 0);
  const principal = Number(loan?.principal) || 0;
  const total = Math.round((principal + (Number(paid) || 0)) * 100) / 100;
  const less = f.paidTouched && Number(paid) < interest; // interest let off

  const reset = () => { setLoanId(null); setLoan(null); setF(EMPTY()); };
  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!loan) return setError(t('Choose the loan'));
    if (f.closeDate < loan.loanDate) return setError(t('Closing date cannot be before the loan date'));
    if (days > 0 && !(Number(f.rate) > 0)) return setError(t('Enter the interest rate (% per month)'));
    if (Number(f.rate) > MAX_RATE) return setError(t('Interest rate can be at most 30%'));
    if (!window.confirm(t('Close loan {no}? Collect {a} and return the articles to the customer.', { no: loan.loanNo, a: inr(total) }))) return;
    setBusy(true);
    try {
      const r = await api('/closures', { method: 'POST', body: {
        loanId: loan.id, closeDate: f.closeDate, rate: Number(f.rate) || 0, interestPaid: Number(paid) || 0, mode: f.mode, remarks: f.remarks,
      } });
      toast(t('Loan {no} closed · Receipt {r}', { no: r.loanNo, r: r.receiptNo }));
      setDone({ ...r, customerName: loan.customerName, articles: loan.articles });
      reset();
      loadToday();
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title={t('Loan Closure')} icon="check" subtitle={t('The customer pays back the loan and the interest due, and takes the articles back.')}>
        {can('loans.list') && <Link className="btn light" to="/loans"><Icon name="list" size={16} /> {t('Loan List')}</Link>}
      </PageHeader>
      <form className="company" onSubmit={save}>
        <div className="loan-split ic-split">
          {/* left: find the loan to close, then its details */}
          <div className="panel loan-left">
            <h3 className="sec">{t('Loan to close')}</h3>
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
                    <button type="button" className="btn sm ghost-2" onClick={() => { reset(); setError(''); }}>{t('Change')}</button>
                  </div>
                ) : <LoanPick endpoint="/closures/loans" onPick={(l) => { setLoanId(l.id); setDone(null); }} />}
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
                        [t('Loan amount'), inr(loan.principal)],
                        [t('Interest rate'), Number(loan.interestRate) > 0 ? `${Number(loan.interestRate)}% / ${t('month')}` : ''],
                        [t('Articles'), loan.articles],
                        [t('No. of articles'), loan.itemCount],
                        [t('Gross weight'), loan.grossWeight != null && wtText(loan.grossWeight)],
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

          {/* right: 1. interest due, 2. payment, 3. total to collect */}
          <div className="panel loan-main">
            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="calendar" size={16} /></span><span><small>1.</small> {t('Interest due')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five six amt-row">
                <label><span className="lbl">{t('Interest from')}</span><input type="date" value={from || ''} readOnly tabIndex={-1} className="total-wt" title={t('Loan date, or where interest was last paid up to')} /></label>
                <label><span className="lbl">{t('Closing date *')}</span><input type="date" value={f.closeDate} min={loan?.loanDate} max={today()} onChange={set('closeDate')} required disabled={!loan} /></label>
                <label><span className="lbl">{t('No. of days')}</span><input value={loan ? days : ''} readOnly tabIndex={-1} className="total-wt" /></label>
                <label><span className="lbl">{t('Interest % / month')}</span><input value={f.rate} onChange={set('rate', rateIn)} inputMode="decimal" placeholder="1.5" disabled={!loan} className={Number(f.rate) > MAX_RATE ? 'bad' : ''} /></label>
                <label><span className="lbl">{t('Interest due (₹)')}</span><input value={loan ? inr(interest) : ''} readOnly tabIndex={-1} className="total-wt ic-due" /></label>
                <label><span className="lbl" title={t('Change it if the customer pays a different amount')}>{t('Interest received (₹)')}</span>
                  <input value={paid} onChange={(e) => setF({ ...f, paid: money(e.target.value), paidTouched: true })} inputMode="decimal" disabled={!loan} /></label>
              </div>
              {loan && days === 0 && <p className="hint">{t('Interest is already paid up to the closing date: nothing is due.')}</p>}
              {less && <p className="hint warn-txt">{t('{a} of the interest is let off.', { a: inr(interest - Number(paid)) })}
                {' '}<button type="button" className="link-btn" onClick={() => setF({ ...f, paid: '', paidTouched: false })}>{t('Use {i}', { i: inr(interest) })}</button></p>}
            </div>

            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="wallet" size={16} /></span><span><small>2.</small> {t('Payment')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five six amt-row">
                <label><span className="lbl">{t('Payment mode')}</span>
                  <select value={f.mode} onChange={set('mode')} disabled={!loan}>{MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select>
                </label>
                <label className="cl-remarks"><span className="lbl">{t('Remarks')}</span><input value={f.remarks} onChange={set('remarks')} maxLength={250} disabled={!loan} /></label>
              </div>
            </div>

            {/* 3. what the customer pays */}
            <div className="loan-sec-bar sum">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="rupee" size={16} /></span><span><small>3.</small> {t('Amount to collect')}</span></h3>
            </div>
            {loan ? (
              <div className="rn-sum">
                <div><span>{t('Loan amount')}</span><b>{inr(principal)}</b></div>
                <div><span>{t('Interest received')}</span><b>{inr(Number(paid) || 0)}</b>{days > 0 && <small>{t('{d} days', { d: days })}</small>}</div>
                <div className="rn-net"><span>{t('Collect from the customer')}</span><b>{inr(total)}</b><small>{inWords(total)}</small></div>
              </div>
            ) : <p className="panel-note">{t('Search and choose an open loan to close.')}</p>}

            {done && (
              <div className="sum-bar ic-done">
                <span className="sum-ok"><Icon name="check" size={16} />
                  {t('Loan {no} closed: {a} received (receipt {r}). Return the articles: {items}.', { no: done.loanNo, a: inr(done.total), r: done.receiptNo, items: done.articles || '—' })}</span>
              </div>
            )}

            {!loan && (
              <>
                <div className="loan-sec-bar">
                  <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="clock" size={16} /></span><span>{t('Loans closed today')}</span>
                    <em>{todayList ? t('Total {a}', { a: inr(todayList.total) }) : ''}</em></h3>
                </div>
                <div className="table-wrap">
                  <table className="grid ic-table">
                    <thead><tr><th>{t('Receipt No')}</th><th>{t('Time')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th>
                      <th className="num">{t('Loan amount')}</th><th className="num">{t('Interest')}</th><th className="num">{t('Total')}</th><th>{t('Mode')}</th></tr></thead>
                    <tbody>
                      {todayList?.closures.map((h) => (
                        <tr key={h.id}><td>{h.receiptNo}</td><td>{time(h.paidOn)}</td><td>{h.loanNo}</td>
                          <td>{h.customerName} <small className="code">{h.code}</small></td>
                          <td className="num">{inr(h.principal)}</td><td className="num">{inr(h.interest)}</td><td className="num"><b>{inr(h.total)}</b></td><td>{t(h.mode || 'Cash')}</td></tr>
                      ))}
                      {todayList && !todayList.closures.length && <tr><td colSpan={8} className="empty-row">{t('No loans closed today yet.')}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        {canAdd && (
          <div className="form-actions sticky">
            <span className="muted-cell">{t('* required')}</span>
            <button type="button" className="btn ghost-2" onClick={() => { reset(); setError(''); }} disabled={busy || !loan}>{t('Cancel')}</button>
            <button className="btn" disabled={busy || !loan}>{busy ? t('Saving…') : t('Close Loan')}</button>
          </div>
        )}
      </form>
    </>
  );
}
