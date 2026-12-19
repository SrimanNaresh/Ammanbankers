import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import CustomerAvatar from '../components/CustomerAvatar.jsx';
import PrintReceipt from '../components/PrintReceipt.jsx';
import { toReceipt } from './LoanList.jsx';
import LoanPick from '../components/LoanPick.jsx';
import { inWords } from '../words.js';

// Today's date on this computer (India time)
const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const rateIn = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 5);
const dayDiff = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : 0);
// Interest for exact days: principal x rate% per month x 12 / 365 x days, to the rupee (same as the server)
const interestFor = (principal, rate, days) => Math.round((Number(principal) * Number(rate) / 100) * 12 / 365 * days);
const addMonths = (d, m) => {
  if (!d || !m) return '';
  const x = new Date(d + 'T00:00:00');
  const day = x.getDate();
  x.setMonth(x.getMonth() + Number(m));
  if (x.getDate() < day) x.setDate(0);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const PERIODS = [1, 3, 6, 12];
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const MAX_RATE = 30;

const EMPTY = () => ({
  renewDate: today(), rate: '', paid: '', paidTouched: false, loanPaid: '',
  principal: '', newRate: '', redeemMonths: '1', dueDate: addMonths(today(), 1), remarks: '', mode: 'Cash',
});

// Loans -> Loan Renewal: collect the interest due, close the loan as Renewed and open a new loan for the same articles
export default function LoanRenewal() {
  const t = useT();
  const { can } = useAuth();
  const canAdd = can('loans.renewal', 'add');
  const [loanId, setLoanId] = useState(null);
  const [loan, setLoan] = useState(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState(EMPTY);
  const [newNo, setNewNo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // the renewal just saved
  const [company, setCompany] = useState(null);
  const [printData, setPrintData] = useState(null);
  const printAfter = useRef(false);

  useEffect(() => { api('/company/letterhead').then((r) => setCompany(r.company)).catch(() => {}); }, []);
  const wt = useCallback((w) => {
    if (w === null || w === undefined || w === '') return '—';
    const n = Number(w);
    return `${Math.floor(n)} ${t('g')} ${String(Math.round((n % 1) * 1000)).padStart(3, '0')} ${t('mg')}`;
  }, [t]);
  const donePrint = useCallback(() => setPrintData(null), []);

  useEffect(() => {
    setErr(''); setLoan(null); setError('');
    if (!loanId) { setF(EMPTY()); return; }
    api(`/renewals/loans/${loanId}`).then((d) => {
      const l = d.loan;
      setLoan(l);
      // rate for the interest due: the last collection, else the loan's own rate, else Configuration -> Interest Rates
      const rate = [l.lastRate, l.interestRate, l.configRate].find((x) => Number(x) > 0);
      const newRate = [l.interestRate, l.configRate].find((x) => Number(x) > 0);
      const months = l.redeemMonths ? String(l.redeemMonths) : '1';
      setF({ ...EMPTY(), rate: rate ? String(Math.min(Number(rate), MAX_RATE)) : '', principal: String(Number(l.principal)),
        newRate: newRate ? String(Math.min(Number(newRate), MAX_RATE)) : '', redeemMonths: months, dueDate: addMonths(today(), months) });
    }).catch((e) => setErr(e.message));
  }, [loanId]);
  // the Loan No the new loan will get, for the renewal date
  useEffect(() => {
    if (!loan || !f.renewDate) return undefined;
    const tm = setTimeout(() => api(`/renewals/next-no?date=${f.renewDate}`).then(setNewNo).catch(() => setNewNo(null)), 250);
    return () => clearTimeout(tm);
  }, [loan, f.renewDate]);

  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });
  const from = loan?.interestFrom;
  const days = loan ? Math.max(0, dayDiff(from, f.renewDate)) : 0;
  const interest = loan && days > 0 && Number(f.rate) > 0 ? interestFor(loan.principal, f.rate, days) : 0;
  const paid = f.paidTouched ? f.paid : (interest ? String(interest) : '0');
  const oldP = Number(loan?.principal) || 0;
  const newP = Number(f.principal) || 0;
  const diff = Math.round((newP - oldP) * 100) / 100; // + top-up given, - part of the principal paid back
  // money across the counter: interest + principal paid back - top-up given
  const net = Math.round(((Number(paid) || 0) - diff) * 100) / 100;
  // Loan paid and New loan amount are the same choice seen from two sides: typing one works out the other
  const loanPaidBad = !!loan && Number(f.loanPaid) >= oldP && Number(f.loanPaid) > 0;
  const r2 = (n) => Math.round(n * 100) / 100;
  const withLoanPaid = (v) => ({ loanPaid: v, principal: String(Math.max(0, r2(oldP - (Number(v) || 0)))) });
  const setPrincipal = (e) => {
    const v = money(e.target.value);
    const back = r2(oldP - (Number(v) || 0));
    setF({ ...f, principal: v, loanPaid: v && Number(v) > 0 && back > 0 ? String(back) : '' });
  };
  // more typed as interest than is due: offer to take the rest off the loan
  const extra = loan ? r2((Number(paid) || 0) - interest) : 0;
  const extraPay = r2((Number(f.loanPaid) || 0) + extra);
  const moveExtra = () => setF({ ...f, paid: String(interest), paidTouched: true, ...withLoanPaid(String(extraPay)) });
  const rateBad = Number(f.rate) > MAX_RATE || Number(f.newRate) > MAX_RATE;
  const setPeriod = (m) => setF({ ...f, redeemMonths: m, dueDate: m ? addMonths(f.renewDate, m) : f.dueDate });
  const setRenewDate = (e) => { const v = e.target.value; setF({ ...f, renewDate: v, dueDate: f.redeemMonths ? addMonths(v, f.redeemMonths) : f.dueDate }); };

  const reset = () => { setLoanId(null); setLoan(null); setF(EMPTY()); setNewNo(null); };
  const save = async (e) => {
    e.preventDefault();
    setError('');
    const fail = (m) => { printAfter.current = false; setError(m); };
    if (!loan) return fail(t('Choose the loan'));
    if (f.renewDate < loan.loanDate) return fail(t('Renewal date cannot be before the loan date'));
    if (days > 0 && !(Number(f.rate) > 0)) return fail(t('Enter the interest rate (% per month)'));
    if (rateBad) return fail(t('Interest rate can be at most 30%'));
    if (loanPaidBad) return fail(t('Loan paid must be less than the loan amount. To pay it in full, use Loan Closure.'));
    if (!(newP > 0)) return fail(t('Enter the new loan amount'));
    if (f.dueDate && f.dueDate < f.renewDate) return fail(t('Redemption date must be on or after the renewal date'));
    if (!window.confirm(t('Renew loan {old}? It will be closed as Renewed and a new loan {no} opened for {a}.', { old: loan.loanNo, no: newNo?.loanNo || '…', a: inr(newP) }))) { printAfter.current = false; return; }
    setBusy(true);
    try {
      const r = await api('/renewals', { method: 'POST', body: {
        loanId: loan.id, renewDate: f.renewDate, rate: Number(f.rate) || 0, interestPaid: Number(paid) || 0, mode: f.mode,
        newPrincipal: newP, newRate: Number(f.newRate) || 0, redeemMonths: f.redeemMonths ? Number(f.redeemMonths) : null,
        dueDate: f.dueDate || null, remarks: f.remarks,
      } });
      toast(t('Loan {old} renewed as loan {no}', { old: r.oldLoanNo, no: r.newLoanNo }));
      if (r.warning) toast(t(r.warning), 'error');
      setDone({ ...r, net, customerName: loan.customerName });
      if (printAfter.current) printNew(r.newLoanId);
      printAfter.current = false;
      reset();
    } catch (x) { printAfter.current = false; setError(t(x.message)); } finally { setBusy(false); }
  };
  const printNew = (id) => api(`/loans/${id}`).then((r) => setPrintData(toReceipt(r.loan))).catch((x) => toast(t(x.message), 'error'));

  return (
    <>
      <PageHeader title={t('Loan Renewal')} icon="calendar" subtitle={t('Collect the interest due, close the loan as Renewed and open a new loan for the same articles.')}>
        {can('loans.list') && <Link className="btn light" to="/loans"><Icon name="list" size={16} /> {t('Loan List')}</Link>}
      </PageHeader>
      <form className="company" onSubmit={save}>
        <div className="loan-split ic-split">
          {/* left: find the loan to renew, then its details */}
          <div className="panel loan-left">
            <h3 className="sec">{t('Loan to renew')}</h3>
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
                ) : <LoanPick endpoint="/renewals/loans" onPick={(l) => { setLoanId(l.id); setDone(null); }} />}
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
                        [t('Gross weight'), loan.grossWeight != null && wt(loan.grossWeight)],
                        [t('Agreed redemption date'), loan.dueDate && dmy(loan.dueDate)],
                        [t('Interest paid up to'), loan.paidTo ? dmy(loan.paidTo) : t('Not paid yet')],
                      ].map(([k, v]) => <div key={k} className={`pd-row${v ? '' : ' empty'}`}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
                    </dl>
                  </section>
                </div>
              </div>
            )}
          </div>

          {/* right: 1. interest due, 2. the new loan, 3. money to collect or give */}
          <div className="panel loan-main">
            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="calendar" size={16} /></span><span><small>1.</small> {t('Interest due on the old loan')}</span></h3>
            </div>
            <div className="loan-part">
              <div className="form five six seven amt-row">
                <label><span className="lbl">{t('Interest from')}</span><input type="date" value={from || ''} readOnly tabIndex={-1} className="total-wt" title={t('Loan date, or where interest was last paid up to')} /></label>
                <label><span className="lbl">{t('Renewal date *')}</span><input type="date" value={f.renewDate} min={loan?.loanDate} max={today()} onChange={setRenewDate} required disabled={!loan} /></label>
                <label><span className="lbl">{t('No. of days')}</span><input value={loan ? days : ''} readOnly tabIndex={-1} className="total-wt" /></label>
                <label><span className="lbl">{t('Interest % / month')}</span><input value={f.rate} onChange={set('rate', rateIn)} inputMode="decimal" placeholder="1.5" disabled={!loan} className={Number(f.rate) > MAX_RATE ? 'bad' : ''} /></label>
                <label><span className="lbl">{t('Interest due (₹)')}</span><input value={loan ? inr(interest) : ''} readOnly tabIndex={-1} className="total-wt ic-due" /></label>
                <label><span className="lbl" title={t('Change it if the customer pays a different amount')}>{t('Interest received (₹)')}</span>
                  <input value={paid} onChange={(e) => setF({ ...f, paid: money(e.target.value), paidTouched: true })} inputMode="decimal" disabled={!loan} /></label>
                <label><span className="lbl" title={t('Part of the loan amount the customer pays back now; the new loan is for the rest')}>{t('Loan paid (₹)')}</span>
                  <input value={f.loanPaid} onChange={(e) => setF({ ...f, ...withLoanPaid(money(e.target.value)) })} inputMode="decimal" placeholder="0" disabled={!loan} className={loanPaidBad ? 'bad' : ''} /></label>
              </div>
              {loanPaidBad && <p className="hint">{t('Loan paid must be less than the loan amount. To pay it in full, use Loan Closure.')}</p>}
              {extra > 0 && extraPay < oldP && diff <= 0 && (
                <p className="hint rn-extra"><span>{t('{a} more than the interest due.', { a: inr(extra) })}</span>
                  <button type="button" className="btn sm ghost-2" onClick={moveExtra}>{t('Take it off the loan')}</button></p>
              )}
              {loan && !loanPaidBad && diff < 0 && newP > 0 && <p className="hint">{t('Loan balance')}: {inr(oldP)} − {inr(-diff)} = <b>{inr(newP)}</b></p>}
              {loan && days === 0 && <p className="hint">{t('Interest is already paid up to the renewal date: nothing is due.')}</p>}
            </div>

            <div className="loan-sec-bar">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="gem" size={16} /></span><span><small>2.</small> {t('New loan')}</span></h3>
              <div className="form loan-no">
                <label><span>{t('Loan No')} <small className="muted-cell">({t('auto')})</small></span>
                  <input value={loan ? newNo?.loanNo || '…' : ''} readOnly tabIndex={-1} className="total-wt" title={t('Given automatically when the loan is renewed')} /></label>
              </div>
            </div>
            <div className="loan-part">
              <div className="form five six amt-row">
                <label><span className="lbl">{t('New loan amount (₹) *')}</span><input value={f.principal} onChange={setPrincipal} inputMode="decimal" required disabled={!loan} /></label>
                <label><span className="lbl">{t('Interest % / month')}</span><input value={f.newRate} onChange={set('newRate', rateIn)} inputMode="decimal" placeholder="1.5" disabled={!loan} className={Number(f.newRate) > MAX_RATE ? 'bad' : ''} /></label>
                <label><span className="lbl">{t('Redemption period')}</span>
                  <select value={f.redeemMonths} onChange={(e) => setPeriod(e.target.value)} disabled={!loan}>
                    {PERIODS.map((m) => <option key={m} value={m}>{t(m === 1 ? '{n} month' : '{n} months', { n: m })}</option>)}
                    <option value="">{t('Custom date')}</option>
                  </select>
                </label>
                <label><span className="lbl">{t('Redemption date')}</span><input type="date" value={f.dueDate} min={f.renewDate} disabled={!loan}
                  onChange={(e) => setF({ ...f, dueDate: e.target.value, redeemMonths: '' })} /></label>
                <label><span className="lbl">{t('Renewal date')}</span><input type="date" value={loan ? addMonths(f.renewDate, 11) : ''} readOnly tabIndex={-1} className="total-wt" title={t('Loan date + 11 months')} /></label>
                <label><span className="lbl">{t('Payment mode')}</span>
                  <select value={f.mode} onChange={set('mode')} disabled={!loan}>{MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select>
                </label>
                <label className="span-all"><span className="lbl">{t('Remarks')}</span><input value={f.remarks} onChange={set('remarks')} maxLength={250} disabled={!loan}
                  placeholder={loan ? t('Renewal of loan {no}', { no: loan.loanNo }) : ''} /></label>
              </div>
              {loan && newP > 0 && <p className="hint words">{inr(newP)} · {inWords(newP)}</p>}
              {loan && Number(f.newRate) > 0 && newP > 0 && <p className="hint">{t('Interest per month')}: <b>{inr(Math.round(newP * Number(f.newRate)) / 100)}</b></p>}
            </div>

            {/* 3. what changes hands at the counter */}
            <div className="loan-sec-bar sum">
              <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="wallet" size={16} /></span><span><small>3.</small> {t('Settlement')}</span></h3>
            </div>
            {loan ? (
              <div className="rn-sum">
                <div><span>{t('Interest received')}</span><b>{inr(Number(paid) || 0)}</b></div>
                <div><span>{diff < 0 ? t('Principal paid back') : diff > 0 ? t('Top-up given') : t('Loan amount')}</span>
                  <b className={diff > 0 ? 'out' : ''}>{diff === 0 ? t('Same: {a}', { a: inr(oldP) }) : `${diff > 0 ? '− ' : ''}${inr(Math.abs(diff))}`}</b>
                  <small>{inr(oldP)} → {inr(newP)}</small></div>
                <div className={`rn-net ${net < 0 ? 'out' : ''}`}>
                  <span>{net < 0 ? t('Give the customer') : t('Collect from the customer')}</span><b>{inr(Math.abs(net))}</b>
                  {Math.abs(net) > 0 && <small>{inWords(Math.abs(net))}</small>}</div>
              </div>
            ) : <p className="panel-note">{t('Search and choose an open loan to renew.')}</p>}

            {done && (
              <div className="sum-bar ic-done">
                <span className="sum-ok"><Icon name="check" size={16} />
                  {t('Loan {old} renewed as loan {no}.', { old: done.oldLoanNo, no: done.newLoanNo })}
                  {done.receiptNo ? ` ${t('Interest receipt {r}: {a}.', { r: done.receiptNo, a: inr(done.interestPaid) })}` : ''}</span>
                <button type="button" className="btn ghost-2" onClick={() => printNew(done.newLoanId)}><Icon name="file" size={16} /> {t('Print new receipt')}</button>
              </div>
            )}
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        {canAdd && (
          <div className="form-actions sticky">
            <span className="muted-cell">{t('* required')}</span>
            <button type="button" className="btn ghost-2" onClick={() => { reset(); setError(''); }} disabled={busy || !loan}>{t('Cancel')}</button>
            <button type="button" className="btn ghost-2" disabled={busy || !loan}
                    onClick={(e) => { printAfter.current = true; e.currentTarget.form.requestSubmit(); }}>
              <Icon name="file" size={16} /> {t('Renew & Print')}</button>
            <button className="btn" disabled={busy || !loan} onClick={() => { printAfter.current = false; }}>{busy ? t('Saving…') : t('Renew Loan')}</button>
          </div>
        )}
      </form>
      {printData && <PrintReceipt data={printData} company={company} wt={wt} onDone={donePrint} />}
    </>
  );
}
