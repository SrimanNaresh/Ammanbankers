import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const ARTICLES = ['Chain', 'Dollar chain', 'Ring', 'Bangle', 'Bracelet', 'Necklace', 'Earring (Thodu)', 'Jimikki', 'Anklet', 'Coin', 'Thali chain'];
const PERIODS = [1, 3, 6, 12];
const today = () => new Date().toISOString().slice(0, 10);
const addMonths = (d, m) => {
  if (!d || !m) return '';
  const x = new Date(d + 'T00:00:00');
  const day = x.getDate();
  x.setMonth(x.getMonth() + Number(m));
  if (x.getDate() < day) x.setDate(0); // 31 Jan + 1 month -> 28/29 Feb
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const digits = (v, n) => v.replace(/\D/g, '').slice(0, n);
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// Indian-system amount in words: 68000 -> "Sixty Eight Thousand Rupees Only"
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');
function inWords(amount) {
  let n = Math.floor(Number(amount) || 0);
  if (!n) return '';
  const parts = [];
  for (const [size, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand']]) {
    if (n >= size) { parts.push(`${name === 'Crore' ? three(Math.floor(n / size) % 1000) : two(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n) parts.push(three(n));
  return `${parts.join(' ')} Rupees Only`;
}

const EMPTY = () => ({
  loanNo: '', loanDate: today(), principal: '', interestRate: '', redeemMonths: '1', dueDate: addMonths(today(), 1),
  grams: '', mg: '', itemCount: '', approxValue: '', remarks: '', items: [{ description: '', qty: '1' }],
});

function CustomerPick({ value, onPick }) {
  const t = useT();
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (q.trim().length < 2) { setList([]); return undefined; }
    setBusy(true);
    const tm = setTimeout(() => {
      api(`/loans/customers?q=${encodeURIComponent(q.trim())}`).then((d) => setList(d.customers)).catch(() => setList([])).finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(tm);
  }, [q]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  if (value) {
    return (
      <div className="cust-chosen">
        <span className="avatar">{value.customerName[0].toUpperCase()}</span>
        <div className="grow">
          <strong>{value.customerName} <small className="code">{value.code}</small></strong>
          <small>{[value.relationName && `${value.relationType || ''} ${value.relationName}`.trim(), value.mobile, value.city].filter(Boolean).join(' · ')}</small>
          {value.address && <small>{value.address}</small>}
          {value.nomineeName && <small>{t('Nominee')}: {value.nomineeName}</small>}
          {value.openLoans > 0 && <small className="warn-txt">{t('{n} open loans', { n: value.openLoans })}</small>}
        </div>
        <button type="button" className="btn sm ghost-2" onClick={() => { onPick(null); setQ(''); }}>{t('Change')}</button>
      </div>
    );
  }
  return (
    <div className="cust-search" ref={box}>
      <div className="qa-search"><Icon name="search" size={16} />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoFocus
               placeholder={t('Search customer by name, mobile or code...')} aria-label={t('Customer')} /></div>
      {open && q.trim().length >= 2 && (
        <div className="cust-results">
          {list.map((c) => (
            <button type="button" key={c.id} onClick={() => { onPick(c); setOpen(false); }}>
              <strong>{c.customerName} <small className="code">{c.code}</small></strong>
              <small>{[c.relationName && `${c.relationType || ''} ${c.relationName}`.trim(), c.mobile, c.city].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
          {!busy && list.length === 0 && (
            <p className="panel-note">{t('No customers match “{q}”.', { q: q.trim() })}
              {can('customers.register', 'add') && <> <Link to="/customers/new">{t('Register a new customer')}</Link></>}</p>
          )}
          {busy && list.length === 0 && <p className="panel-note">{t('Loading…')}</p>}
        </div>
      )}
    </div>
  );
}

export default function LoanForm() {
  const t = useT();
  const nav = useNavigate();
  const [f, setF] = useState(EMPTY);
  const [cust, setCust] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [countTouched, setCountTouched] = useState(false);

  const loadNo = () => api('/loans/next-no').then((d) => setF((x) => ({ ...x, loanNo: d.loanNo }))).catch((e) => setError(e.message));
  useEffect(() => { loadNo(); }, []);

  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : e.target.value });
  const qtyTotal = f.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const itemCount = countTouched ? f.itemCount : (qtyTotal ? String(qtyTotal) : '');
  const weight = (Number(f.grams) || 0) + (Number(f.mg) || 0) / 1000;

  const setItem = (i, k, v) => setF({ ...f, items: f.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) });
  const addItem = () => setF({ ...f, items: [...f.items, { description: '', qty: '1' }] });
  const delItem = (i) => setF({ ...f, items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [{ description: '', qty: '1' }] });
  const setPeriod = (m) => setF({ ...f, redeemMonths: m, dueDate: m ? addMonths(f.loanDate, m) : f.dueDate });
  const setLoanDate = (e) => setF({ ...f, loanDate: e.target.value, dueDate: f.redeemMonths ? addMonths(e.target.value, f.redeemMonths) : f.dueDate });

  const overValue = f.approxValue && f.principal && Number(f.principal) > Number(f.approxValue);

  async function save(e) {
    e.preventDefault();
    if (!cust) return setError(t('Choose the customer'));
    if (!(weight > 0)) return setError(t('Enter the weight of the articles'));
    setBusy(true); setError('');
    try {
      const r = await api('/loans', { method: 'POST', body: {
        loanNo: f.loanNo, customerId: cust.id, loanDate: f.loanDate, principal: Number(f.principal),
        interestRate: f.interestRate === '' ? 0 : Number(f.interestRate), grossWeight: Math.round(weight * 1000) / 1000,
        itemCount: Number(itemCount), approxValue: f.approxValue === '' ? null : Number(f.approxValue),
        redeemMonths: f.redeemMonths ? Number(f.redeemMonths) : null, dueDate: f.dueDate || null, remarks: f.remarks,
        items: f.items.map((i) => ({ description: i.description, qty: Number(i.qty) || 1 })),
      } });
      toast(t('Loan {no} created', { no: r.loanNo }));
      setF(EMPTY()); setCust(null); setCountTouched(false); window.scrollTo(0, 0); loadNo();
    } catch (x) { setError(x.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title={t('New Jewel Loan')} icon="gem" subtitle={t('Pledge gold articles and record the loan as on the pledge receipt.')} />
      <form className="company" onSubmit={save}>
        <div className="panel">
          <h3 className="sec">{t('Loan & Customer')}</h3>
          <div className="form three">
            <label>{t('Loan No *')}<input value={f.loanNo} onChange={set('loanNo', (v) => v.slice(0, 20))} required /></label>
            <label>{t('Loan date *')}<input type="date" value={f.loanDate} onChange={setLoanDate} max={today()} required /></label>
            <span />
            <div className="span3 field">
              <span className="field-label">{t('Pledger (customer) *')}</span>
              <CustomerPick value={cust} onPick={setCust} />
            </div>
          </div>
        </div>

        <div className="panel">
          <h3 className="sec">{t('Pledged articles')}</h3>
          <div className="items-grid">
            <div className="items-head"><span>#</span><span>{t('Article description')}</span><span>{t('Qty')}</span><span /></div>
            {f.items.map((it, i) => (
              <div className="items-row" key={i}>
                <span className="muted-cell">{i + 1}</span>
                <input list="article-list" value={it.description} onChange={(e) => setItem(i, 'description', e.target.value.slice(0, 150))}
                       placeholder={t('e.g. Dollar chain - 1')} aria-label={t('Article description')} required={i === 0} />
                <input value={it.qty} onChange={(e) => setItem(i, 'qty', digits(e.target.value, 3))} inputMode="numeric" aria-label={t('Qty')} />
                <button type="button" className="x-btn" onClick={() => delItem(i)} aria-label={t('Remove')}><Icon name="x" size={16} /></button>
              </div>
            ))}
            <datalist id="article-list">{ARTICLES.map((a) => <option key={a} value={t(a)} />)}</datalist>
            <button type="button" className="btn sm ghost-2 add-row" onClick={addItem}>+ {t('Add article')}</button>
          </div>

          <div className="form three" style={{ marginTop: 16 }}>
            <label>{t('Weight incl. deduction *')}
              <div className="wt">
                <input value={f.grams} onChange={set('grams', (v) => digits(v, 5))} inputMode="numeric" placeholder="0" aria-label={t('Grams')} required />
                <span>{t('g')}</span>
                <input value={f.mg} onChange={set('mg', (v) => digits(v, 3))} inputMode="numeric" placeholder="000" aria-label={t('Milligrams')} />
                <span>{t('mg')}</span>
              </div>
            </label>
            <label>{t('No. of articles (urupadi) *')}
              <input value={itemCount} onChange={(e) => { setCountTouched(true); setF({ ...f, itemCount: digits(e.target.value, 4) }); }} inputMode="numeric" required />
            </label>
            <label>{t('Approx. value of articles (₹)')}<input value={f.approxValue} onChange={set('approxValue', money)} inputMode="decimal" placeholder="70000" /></label>
          </div>
        </div>

        <div className="panel">
          <h3 className="sec">{t('Loan amount & redemption')}</h3>
          <div className="form three">
            <label>{t('Loan amount (₹) *')}<input value={f.principal} onChange={set('principal', money)} inputMode="decimal" required placeholder="68000" /></label>
            <label>{t('Interest (% per month)')}<input value={f.interestRate} onChange={set('interestRate', (v) => money(v).slice(0, 5))} inputMode="decimal" placeholder="0" /></label>
            <span />
            {f.principal && <p className="hint span3 words">{inr(f.principal)} · {inWords(f.principal)}</p>}
            {overValue && <p className="hint span3 warn-txt">{t('Loan amount is more than the approximate value of the articles.')}</p>}
            <label>{t('Agreed redemption period')}
              <select value={f.redeemMonths} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map((m) => <option key={m} value={m}>{t(m === 1 ? '{n} month' : '{n} months', { n: m })}</option>)}
                <option value="">{t('Custom date')}</option>
              </select>
            </label>
            <label>{t('Agreed redemption date')}<input type="date" value={f.dueDate} min={f.loanDate}
              onChange={(e) => setF({ ...f, dueDate: e.target.value, redeemMonths: '' })} /></label>
            <span />
            <label className="span3">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={250} /></label>
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        <div className="form-actions sticky">
          <span className="muted-cell">{t('* required')}</span>
          <button type="button" className="btn ghost-2" onClick={() => nav(-1)} disabled={busy}>{t('Cancel')}</button>
          <button className="btn" disabled={busy}>{busy ? t('Saving…') : t('Save Loan')}</button>
        </div>
      </form>
    </>
  );
}
