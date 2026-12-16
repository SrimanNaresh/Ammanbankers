import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import ArticlePick from '../components/ArticlePick.jsx';
import { inWords } from '../words.js';
import ArticlePhoto from '../components/ArticlePhoto.jsx';
import PledgerDetails from '../components/PledgerDetails.jsx';
import LoanReceipt from '../components/LoanReceipt.jsx';

const ARTICLES = ['Chain', 'Dollar chain', 'Ring', 'Bangle', 'Bracelet', 'Necklace', 'Earring (Thodu)', 'Jimikki', 'Anklet', 'Coin', 'Thali chain'];
const PERIODS = [1, 3, 6, 12];
// Today's date on this computer (India time), not the UTC date: between 12 am and 5:30 am the UTC date is still yesterday
const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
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
const MAX_RATE = 30; // highest interest rate allowed (% per month), same as the server
const rateIn = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 5);
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });


const EMPTY = () => ({
  loanNo: '', loanDate: today(), principal: '', redeemMonths: '1', dueDate: addMonths(today(), 1),
  itemCount: '', approxValue: '', interestRate: '', remarks: '', items: [{ metalType: 'Gold', description: '', qty: '1', grams: '', mg: '', sgrams: '', smg: '', photo: null }],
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
          {/* name and mobile only: everything else is in the Customer details card below */}
          <strong>{value.customerName}</strong>
          {value.mobile && <small className="cust-mob"><Icon name="phone" size={13} /> {value.mobile}</small>}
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

// Saved loan (GET /loans/:id) -> form state; weights split into grams + mg
const fromLoan = (l) => {
  const ymd = (d) => (d ? String(d).slice(0, 10) : '');
  const parts = (w) => (w > 0 ? { grams: String(Math.floor(w)), mg: String(Math.round((w % 1) * 1000)) } : { grams: '', mg: '' });
  // Article weights not stored (older database): a single article gets the loan's total weight
  const single = l.items.length === 1 && l.items[0].weight == null ? Number(l.grossWeight) : null;
  const wts = l.items.map((i) => single ?? (Number(i.weight) || 0));
  // Stone weight per article; older loans have only the loan's total stone weight: it goes to the heaviest
  // article when it is lighter than that article, else it is shared out by weight
  let stones = l.items.map((i) => Number(i.stoneWeight) || 0);
  const sw = Number(l.totalStone) > 0 ? Number(l.totalStone) : 0;
  if (sw > 0 && !stones.some((x) => x > 0) && wts.length) {
    const top = wts.indexOf(Math.max(...wts));
    const sum = wts.reduce((a, b) => a + b, 0);
    if (sw < wts[top]) stones = wts.map((_, j) => (j === top ? sw : 0));
    else if (sum > 0) {
      stones = wts.map((w) => Math.round(sw * w / sum * 1000) / 1000);
      stones[top] = Math.round((stones[top] + sw - stones.reduce((a, b) => a + b, 0)) * 1000) / 1000;
    }
  }
  const sparts = (w) => (w > 0 ? { sgrams: String(Math.floor(w)), smg: String(Math.round((w % 1) * 1000)) } : { sgrams: '', smg: '' });
  return {
    loanNo: l.loanNo, loanDate: ymd(l.loanDate), principal: String(Number(l.principal)),
    redeemMonths: l.redeemMonths ? String(l.redeemMonths) : '', dueDate: ymd(l.dueDate),
    itemCount: l.itemCount ? String(l.itemCount) : '', approxValue: l.approxValue != null ? String(Number(l.approxValue)) : '',
    remarks: l.remarks || '', interestRate: Number(l.interestRate) > 0 ? String(Number(l.interestRate)) : '',
    items: l.items.length ? l.items.map((i, j) => ({ metalType: i.metalType || '', description: i.description, qty: String(i.qty || 1), ...parts(wts[j]), ...sparts(stones[j]), photo: i.photo || null }))
      : [{ metalType: 'Gold', description: '', qty: '1', grams: '', mg: '', sgrams: '', smg: '', photo: null }],
  };
};

export default function LoanForm() {
  const t = useT();
  const { can, user } = useAuth();
  const nav = useNavigate();
  const { id: editId } = useParams();
  const isAdmin = user?.role === 'Admin';
  const [loaded, setLoaded] = useState(!editId);
  const [noWeights, setNoWeights] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [cust, setCust] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [countTouched, setCountTouched] = useState(false);
  const [rateTouched, setRateTouched] = useState(false); // interest rate typed by hand (else it comes from Configuration -> Interest Rates)
  const [approxTouched, setApproxTouched] = useState(false); // Approx. value typed by hand (else it follows the articles' amount)
  const [gram, setGram] = useState({ rates: {}, all: null }); // Rs per gram by type, from Configuration -> Interest Rates
  const [custInfo, setCustInfo] = useState(null); // full details of the chosen pledger (for the receipt)
  const [company, setCompany] = useState(null);
  const [printData, setPrintData] = useState(null);
  const printAfter = useRef(false);
  const leaveAfterPrint = useRef(false); // edit + Save & Print: back to the Loan List once printed
  const formRef = useRef(null);
  useEffect(() => { api('/company/letterhead').then((d) => setCompany(d.company)).catch(() => {}); }, []);
  // Print the receipt once it is on the page, then take it away again
  useEffect(() => {
    if (!printData) return undefined;
    const done = () => { setPrintData(null); if (leaveAfterPrint.current) { leaveAfterPrint.current = false; nav('/loans'); } };
    window.addEventListener('afterprint', done, { once: true });
    const tm = setTimeout(() => window.print(), 250);
    return () => { clearTimeout(tm); window.removeEventListener('afterprint', done); };
  }, [printData]);
  const [articles, setArticles] = useState(ARTICLES);
  const [types, setTypes] = useState(['Gold', 'Silver']);

  // Next loan number for the loan date: its financial year picks the series in Configuration -> Loan No Settings
  const [noInfo, setNoInfo] = useState(null); // {finYear, configured}: whether the loan date has Loan No settings
  const loadNo = (date) => api(`/loans/next-no?date=${encodeURIComponent(date || today())}`)
    .then((d) => { setF((x) => ({ ...x, loanNo: d.loanNo })); setNoInfo({ finYear: d.finYear, configured: !!d.configured }); })
    .catch((e) => setError(e.message));
  const fy = (d) => { const [y, m] = String(d || '').split('-').map(Number); return y ? (m >= 4 ? y : y - 1) : 0; };
  const loanFy = fy(f.loanDate);
  // the series is picked by its start - end dates, so ask again whenever the loan date changes
  useEffect(() => {
    if (editId || !loanFy) return undefined;
    const tm = setTimeout(() => loadNo(f.loanDate), 300);
    return () => clearTimeout(tm);
  }, [f.loanDate]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!editId) return;
    api(`/loans/${editId}`).then(({ loan }) => {
      if (loan.status !== 'Open') { setError(t('Only open loans can be edited')); return; }
      const nf = fromLoan(loan);
      setF(nf);
      setCust({ ...loan.customer, customerName: loan.customerName, code: loan.code });
      const lines = nf.items.filter((i) => i.description.trim()).length;
      setCountTouched(String(lines) !== nf.itemCount);
      setApproxTouched(true);
      setRateTouched(true);
      setNoWeights(loan.items.length > 1 && loan.items.some((i) => i.weight == null));
      setLoaded(true);
    }).catch((e) => setError(e.message));
  }, [editId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api('/loans/articles').then((d) => setArticles(d.articles)).catch(() => {}); }, []);
  useEffect(() => { api('/loans/types').then((d) => setTypes(d.articles)).catch(() => {}); }, []);
  useEffect(() => { api('/interest-rates/gram-rates').then((d) => setGram({ rates: d.rates || {}, all: d.all ?? null })).catch(() => {}); }, []);

  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : e.target.value });
  // No. of articles (urupadi) = number of article lines entered, not the sum of their Qty
  const lineCount = f.items.filter((i) => i.description.trim()).length;
  const itemCount = countTouched ? f.itemCount : (lineCount ? String(lineCount) : '');
  const itemWeight = (i) => (Number(i.grams) || 0) + (Number(i.mg) || 0) / 1000;
  // per article: Stone weight (entered) and Net weight = Weight incl. deduction - Stone weight
  const itemStone = (i) => Math.round(((Number(i.sgrams) || 0) + (Number(i.smg) || 0) / 1000) * 1000) / 1000;
  const itemStoneOver = (i) => itemStone(i) > 0 && itemStone(i) >= itemWeight(i) - 1e-9;
  const itemNet = (i) => Math.max(0, Math.round((itemWeight(i) - itemStone(i)) * 1000) / 1000);
  const weight = Math.round(f.items.reduce((s, i) => s + itemWeight(i), 0) * 1000) / 1000;
  // Amount of an article = rate per gram of its type (Configuration -> Interest Rates; else the "All types" rate) x its weight
  const gramRate = (type) => {
    const k = Object.keys(gram.rates).find((x) => x.toLowerCase() === String(type || '').trim().toLowerCase());
    return k ? gram.rates[k] : gram.all;
  };
  // Amount of an article = rate per gram x its net weight (weight incl. deduction - stone weight)
  const itemAmount = (i) => { const r = gramRate(i.metalType); return r > 0 ? Math.round(r * (itemStoneOver(i) ? 0 : itemNet(i)) * 100) / 100 : null; };
  const totalAmount = Math.round(f.items.reduce((s, i) => s + (itemAmount(i) || 0), 0) * 100) / 100;
  const amtText = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Totals row: Gross weight = total of "Weight incl. deduction", Stone weight = total of the articles' stone weights,
  // Net weight = Gross - Stone; Net amount = total of the articles' amounts (each on its net weight)
  const grossTotal = weight;
  const stoneTotal = Math.round(f.items.reduce((s, i) => s + itemStone(i), 0) * 1000) / 1000;
  const stoneOver = f.items.some(itemStoneOver);
  const netWeight = Math.max(0, Math.round((grossTotal - stoneTotal) * 1000) / 1000);
  const netAmount = totalAmount;
  // Approx. value of articles follows the Net amount until it is typed in by hand
  const approxValue = approxTouched || !(netAmount > 0) ? f.approxValue : String(Math.round(netAmount));
  // A worked-out weight shown like the boxes you type in: [ 5 ] g [ 010 ] mg, read only
  const wtBoxes = (w, label) => {
    const total = Math.round((Number(w) || 0) * 1000);
    return (
      <div className="wt row-wt ro" aria-live="polite" aria-label={`${label}: ${wtText(total / 1000)}`}>
        <input value={Math.floor(total / 1000)} readOnly tabIndex={-1} aria-hidden="true" />
        <span>{t('g')}</span>
        <input value={String(total % 1000).padStart(3, '0')} readOnly tabIndex={-1} aria-hidden="true" />
        <span>{t('mg')}</span>
      </div>
    );
  };
  const wtText = (w) => `${Math.floor(w)} ${t('g')} ${String(Math.round((w % 1) * 1000)).padStart(3, '0')} ${t('mg')}`;

  const setItem = (i, k, v) => setF({ ...f, items: f.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) });
  // a new line takes the type of the line above (most loans are all gold or all silver)
  // + on a row: a new empty row right below it, with the same type
  const insertItem = (i) => setF({ ...f, items: [...f.items.slice(0, i + 1), { metalType: f.items[i]?.metalType || types[0] || '', description: '', qty: '1', grams: '', mg: '', sgrams: '', smg: '', photo: null }, ...f.items.slice(i + 1)] });
  const delItem = (i) => setF({ ...f, items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [{ metalType: f.items[0]?.metalType || types[0] || '', description: '', qty: '1', grams: '', mg: '', sgrams: '', smg: '', photo: null }] });
  const setPeriod = (m) => setF({ ...f, redeemMonths: m, dueDate: m ? addMonths(f.loanDate, m) : f.dueDate });
  const setLoanDate = (e) => setF({ ...f, loanDate: e.target.value, dueDate: f.redeemMonths ? addMonths(e.target.value, f.redeemMonths) : f.dueDate });

  // Interest rate: the Configuration -> Interest Rates rate for the first article's type and the loan amount, until typed in by hand
  const loanType = f.items.find((i) => i.metalType)?.metalType || '';
  useEffect(() => {
    if (rateTouched || !(Number(f.principal) > 0)) return undefined;
    const tm = setTimeout(() => {
      api(`/interest-rates/for?type=${encodeURIComponent(loanType)}&amount=${Number(f.principal)}`)
        .then((d) => { if (d.rate > 0) setF((x) => ({ ...x, interestRate: String(Math.min(Number(d.rate), MAX_RATE)) })); })
        .catch(() => {});
    }, 400);
    return () => clearTimeout(tm);
  }, [f.principal, loanType, rateTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  const rateOver = Number(f.interestRate) > MAX_RATE;
  const monthInterest = Number(f.principal) > 0 && Number(f.interestRate) > 0 ? Math.round(Number(f.principal) * Number(f.interestRate) / 100 * 100) / 100 : 0;

  const overValue = approxValue && f.principal && Number(f.principal) > Number(approxValue);

  async function save(e) {
    e.preventDefault();
    const fail = (m) => { printAfter.current = false; setError(m); };
    if (!cust) return fail(t('Choose the customer'));
    if (f.items.some((i) => i.description.trim() && !(itemWeight(i) > 0))) return fail(t('Enter the weight of each article'));
    if (stoneOver) return fail(t('Stone weight must be less than the gross weight'));
    if (!(weight > 0)) return fail(t('Enter the weight of the articles'));
    if (Number(f.interestRate) > MAX_RATE) return fail(t('Interest rate can be at most 30%'));
    if (f.items.filter((i) => i.photo).length > 10) return fail(t('At most 10 article photos per loan'));
    setBusy(true); setError('');
    try {
      const r = await api(editId ? `/loans/${editId}` : '/loans', { method: editId ? 'PUT' : 'POST', body: {
        loanNo: f.loanNo, autoNo: !editId, customerId: cust.id, loanDate: f.loanDate, principal: Number(f.principal),
        interestRate: Number(f.interestRate) || 0, grossWeight: Math.round(weight * 1000) / 1000,
        itemCount: Number(itemCount), approxValue: approxValue === '' ? null : Number(approxValue),
        redeemMonths: f.redeemMonths ? Number(f.redeemMonths) : null, dueDate: f.dueDate || null, remarks: f.remarks,
        items: f.items.map((i) => ({ metalType: i.metalType, description: i.description, qty: Number(i.qty) || 1, weight: Math.round(itemWeight(i) * 1000) / 1000, stoneWeight: itemStone(i) > 0 ? itemStone(i) : null, photo: i.photo || null })),
        totalStone: stoneTotal > 0 ? stoneTotal : null,
      } });
      toast(t(editId ? 'Loan {no} updated' : 'Loan {no} created', { no: r.loanNo }));
      if (r.warning) toast(t(r.warning), 'error');
      if (editId) {
        if (printAfter.current) { leaveAfterPrint.current = true; setPrintData({ ...receiptData(false), loanNo: r.loanNo }); } else nav('/loans');
        printAfter.current = false;
        return;
      }
      if (printAfter.current) setPrintData({ ...receiptData(false), loanNo: r.loanNo });
      printAfter.current = false;
      setF(EMPTY()); setCust(null); setCustInfo(null); setCountTouched(false); setApproxTouched(false); setRateTouched(false); window.scrollTo(0, 0); loadNo(today());
    } catch (x) { printAfter.current = false; setError(x.message); } finally { setBusy(false); }
  }

  const receiptData = (draft) => ({
    loanNo: f.loanNo, loanDate: f.loanDate, dueDate: f.dueDate, redeemMonths: f.redeemMonths,
    customer: custInfo && cust && custInfo.id === cust.id ? custInfo : cust,
    items: f.items.map((i) => ({ metalType: i.metalType, description: i.description, qty: i.qty, weight: itemWeight(i), stoneWeight: itemStone(i), photo: i.photo })),
    totalStone: stoneTotal,
    totalWeight: weight, itemCount, approxValue, principal: f.principal,
    words: Number(f.principal) > 0 ? inWords(f.principal) : '', remarks: f.remarks, draft,
  });
  const ready = !!cust && lineCount > 0 && f.items.every((i) => !i.description.trim() || itemWeight(i) > 0) && Number(f.principal) > 0;

  // Arrow keys in the article rows: Left/Right move between boxes (inside a box only once the cursor
  // is at its start/end), Up/Down move to the same box in the row above/below
  // (in the Type and Article boxes Up/Down open and move through their list instead).
  const NAV = '.ap input, input[aria-label="Qty"], .row-wt:not(.ro) input, .aph-btn, .add-btn, .x-btn';
  const onGridKey = (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    const el = e.target;
    const row = el.closest('.items-row');
    if (!row || !el.matches(NAV)) return;
    const rows = [...e.currentTarget.querySelectorAll('.items-row')];
    const r = rows.indexOf(row);
    const cells = (x) => [...x.querySelectorAll(NAV)];
    const c = cells(row).indexOf(el);
    if (el.tagName === 'INPUT' && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      const len = el.value.length;
      const all = el.selectionStart === 0 && el.selectionEnd === len;
      if (!all && k === 'ArrowLeft' && el.selectionEnd > 0) return;
      if (!all && k === 'ArrowRight' && el.selectionStart < len) return;
    }
    let target = null;
    if (k === 'ArrowLeft') target = cells(row)[c - 1] || (rows[r - 1] && cells(rows[r - 1]).at(-1));
    if (k === 'ArrowRight') target = cells(row)[c + 1] || (rows[r + 1] && cells(rows[r + 1])[0]);
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      const other = rows[r + (k === 'ArrowUp' ? -1 : 1)];
      if (other) { const oc = cells(other); target = oc[Math.min(c, oc.length - 1)]; }
    }
    if (!target) return;
    e.preventDefault();
    target.focus();
    if (target.tagName === 'INPUT') target.select();
  };

  const tabs = [
    { id: 'articles', title: t('Pledged articles'), sub: t('Articles, weight & photos'), icon: 'gem',
      done: lineCount > 0 && f.items.every((i) => !i.description.trim() || itemWeight(i) > 0) },
    { id: 'amount', title: t('Loan amount & redemption'), sub: t('Amount & redemption date'), icon: 'rupee', done: Number(f.principal) > 0 },
    { id: 'summary', title: t('Summary'), sub: t('Check & print receipt'), icon: 'file', done: ready },
  ];
  // Section heading: number, icon, title, and a green tick once that part is filled in
  const secHead = (x, n) => (
    <>
      <span className={`loan-sec-ic${x.done ? ' ok' : ''}`}><Icon name={x.done ? 'check' : x.icon} size={16} /></span>
      <span><small>{n}.</small> {x.title}</span>
      <em>{x.done ? t('Completed') : x.sub}</em>
    </>
  );
  // An empty required box stops the save: the browser shows its message there; do not print afterwards
  const onInvalid = () => { printAfter.current = false; };

  if (editId && !isAdmin) {
    return (
      <div className="panel empty">
        <Icon name="shield" size={34} />
        <h2>{t('No access')}</h2>
        <p className="panel-note">{t('Only an Admin user can edit a loan.')}</p>
      </div>
    );
  }
  if (editId && !loaded) {
    return <div className="panel">{error ? <div className="error">{t(error)}</div> : <p className="panel-note">{t('Loading…')}</p>}
      <Link className="btn ghost-2" to="/loans">{t('Back to Loan List')}</Link></div>;
  }

  return (
    <>
      <PageHeader title={editId ? t('Edit Jewel Loan') : t('New Jewel Loan')} icon="gem" subtitle={editId ? t('Admin only: changes replace the saved loan, its articles and photos.') : t('Pledge gold articles and record the loan as on the pledge receipt.')} >
        {can('loans.list') && <Link className="btn light" to="/loans"><Icon name="list" size={16} /> {t('Loan List')}</Link>}
      </PageHeader>
      <form className="company" ref={formRef} onSubmit={save} onInvalidCapture={onInvalid}>
        {/* Wide screens: customer on the left, the loan tabs on the right; narrow screens: one under the other */}
        <div className="loan-split">
        <div className="panel loan-left">
          <h3 className="sec">{t('Customer')}</h3>
          <div className="form">
            <div className="field">
              <span className="field-label">{t('Pledger (customer) *')}</span>
              <CustomerPick value={cust} onPick={setCust} />
            </div>
          </div>
          {cust && <PledgerDetails id={cust.id} onLoad={setCustInfo} />}
          {noWeights && <p className="warn-txt">{t('Article weights were not stored for this loan. Enter the weight of each article again.')}</p>}
        </div>

        {/* Pledged articles, Loan amount & redemption and Summary on one page, one section under another */}
        <div className="panel loan-main">
          {/* heading line: section title on the left, Loan No and Loan date on the right (saves a row) */}
          <div className="loan-sec-bar">
            <h3 className="loan-sec">{secHead(tabs[0], 1)}</h3>
            <div className="form loan-no">
              {editId
                ? <label>{t('Loan No *')}<input value={f.loanNo} onChange={set('loanNo', (v) => v.slice(0, 20))} required /></label>
                : <label><span>{t('Loan No')} <small className="muted-cell">({t('auto')})</small></span>
                    <input value={f.loanNo} readOnly tabIndex={-1} className="total-wt" placeholder="…"
                           title={t('Given automatically when the loan is saved')} /></label>}
              <label>{t('Loan date *')}<input type="date" value={f.loanDate} onChange={setLoanDate} max={today()} required /></label>
            </div>
            {/* the loan date has no Loan No settings: the plain number (last + 1) is used */}
            {!editId && noInfo && !noInfo.configured && (
              <p className="ln-note">
                <Icon name="alert" size={14} />
                <span>{t('No Loan No settings for {fy}: the plain number is used.', { fy: noInfo.finYear })}</span>
                {can('config.loanno', 'add') && <Link to="/config/loan-no">{t('Set up Loan No')}</Link>}
              </p>
            )}
          </div>
          <div id="tab-articles" className="loan-part" data-sec="articles">
          {/* Pledged articles as a table: one row per article, one cell per box; "Add article" below the last row */}
          <div className="items-grid tbl" onKeyDown={onGridKey} role="table" aria-label={t('Pledged articles')}>
            <div className="items-head" role="row">
              <span className="tc c" role="columnheader">#</span><span className="tc" role="columnheader">{t('Type')}</span>
              <span className="tc" role="columnheader">{t('Article description')}</span><span className="tc c" role="columnheader">{t('Qty')}</span>
              {[t('Weight incl. deduction *'), t('Stone weight'), t('Net weight')].map((h) => (
                <span key={h} className="tc wt-h" role="columnheader">
                  <span>{h}</span>
                  {/* g and mg once, at the top of the column, over the two boxes of each row */}
                  <span className="wt-units" aria-hidden="true"><span>{t('g')}</span><span>{t('mg')}</span></span>
                </span>
              ))}<span className="tc r" role="columnheader">{t('Amount (₹)')}</span><span className="tc c" role="columnheader">{t('Photo')}</span>
              <span className="tc" role="columnheader"><span className="sr-only">{t('Remove')}</span></span>
            </div>
            {f.items.map((it, i) => (
              <div className="items-row" key={i} role="row">
                <div className="tc c muted-cell" role="cell">{i + 1}</div>
                <div className="tc" role="cell">
                  <ArticlePick kind="type" value={it.metalType || ''} onChange={(v) => setItem(i, 'metalType', v.slice(0, 30))} articles={types} setArticles={setTypes}
                               placeholder={t('e.g. Gold')} label={t('Type')} required={i === 0 || !!it.description.trim()} />
                </div>
                <div className="tc" role="cell">
                  <ArticlePick value={it.description} onChange={(v) => setItem(i, 'description', v)} articles={articles} setArticles={setArticles}
                               placeholder={t('e.g. Dollar chain - 1')} label={t('Article description')} required={i === 0 || itemWeight(it) > 0} />
                </div>
                <div className="tc" role="cell">
                  <input value={it.qty} onChange={(e) => setItem(i, 'qty', digits(e.target.value, 3))} inputMode="numeric" aria-label={t('Qty')} className="c" />
                </div>
                <div className="tc" role="cell" data-label={t('Weight')}>
                  <div className="wt row-wt">
                    <input value={it.grams} onChange={(e) => setItem(i, 'grams', digits(e.target.value, 5))} inputMode="numeric" placeholder="0"
                           aria-label={t('Grams')} required={i === 0 || !!it.description.trim()} />
                    <span>{t('g')}</span>
                    <input value={it.mg} onChange={(e) => setItem(i, 'mg', digits(e.target.value, 3))} inputMode="numeric" placeholder="000" aria-label={t('Milligrams')} />
                    <span>{t('mg')}</span>
                  </div>
                </div>
                <div className="tc" role="cell" data-label={t('Stone')}>
                  <div className={`wt row-wt stone-wt${itemStoneOver(it) ? ' bad' : ''}`}>
                    <input value={it.sgrams} onChange={(e) => setItem(i, 'sgrams', digits(e.target.value, 5))} inputMode="numeric" placeholder="0" aria-label={t('Stone weight grams')} />
                    <span>{t('g')}</span>
                    <input value={it.smg} onChange={(e) => setItem(i, 'smg', digits(e.target.value, 3))} inputMode="numeric" placeholder="000" aria-label={t('Stone weight milligrams')} />
                    <span>{t('mg')}</span>
                  </div>
                </div>
                <div className="tc" role="cell" data-label={t('Net')}>{wtBoxes(itemStoneOver(it) ? 0 : itemNet(it), t('Net weight'))}</div>
                <div className="tc r amt-cell" role="cell" data-label={t('Amount')}>
                  {(() => {
                    const a = itemAmount(it); const r = gramRate(it.metalType);
                    return r > 0
                      ? <span className="amt" title={t('{rate}/g × {w}', { rate: inr(r), w: wtText(itemWeight(it)) })}>{amtText(a)}</span>
                      : <span className="amt none" title={t('No rate per gram for {type} in Configuration → Interest Rates', { type: it.metalType || '—' })}>—</span>;
                  })()}
                </div>
                <div className="tc c" role="cell">
                  <ArticlePhoto value={it.photo} onChange={(v) => setItem(i, 'photo', v)} title={it.description || t('Article {n}', { n: i + 1 })} />
                </div>
                <div className="tc c" role="cell">
                  <button type="button" className="add-btn" onClick={() => insertItem(i)} aria-label={t('Add article')} title={t('Add article')}><Icon name="plus" size={16} /></button>
                  <button type="button" className="x-btn" onClick={() => delItem(i)} aria-label={t('Remove')} title={t('Remove')}><Icon name="x" size={16} /></button>
                </div>
              </div>
            ))}
            {/* One total row: Gross (total of Weight incl. deduction), Stone and Net weight under their columns, then the amount */}
            <div className="items-total net" role="row">
              <div className="tc tl" role="cell">{t('Total')}</div>
              <div className="tc" role="cell" data-label={t('Gross')}>{wtBoxes(grossTotal, t('Gross weight'))}</div>
              <div className="tc" role="cell" data-label={t('Stone')}>{wtBoxes(stoneTotal, t('Stone weight'))}</div>
              <div className="tc" role="cell" data-label={t('Net')}>{wtBoxes(netWeight, t('Net weight'))}</div>
              <div className="tc r amt-cell" role="cell">
                {totalAmount > 0 && <span className="amt tot" aria-label={t('Net amount')}>{amtText(netAmount)}</span>}
              </div>
              <div className="tc" role="cell" />
            </div>
            {stoneOver && <p className="items-warn">{t('Stone weight must be less than the gross weight')}</p>}
          </div>

          </div>

          <h3 className="loan-sec">{secHead(tabs[1], 2)}</h3>
          <div id="tab-amount" className="loan-part" data-sec="amount">
          {/* one row: No. of articles, Approx. value, Loan amount, redemption period, redemption date */}
          <div className="form five six seven amt-row">
            <label><span className="lbl" title={t('No. of articles (urupadi) *')}>{t('No. of articles *')}</span>
              <input value={itemCount} onChange={(e) => { setCountTouched(true); setF({ ...f, itemCount: digits(e.target.value, 4) }); }} inputMode="numeric" required />
            </label>
            <label><span className="lbl" title={t('Approx. value of articles (₹)')}>{t('Approx. value (₹)')}</span><input value={approxValue} onChange={(e) => { setApproxTouched(true); setF({ ...f, approxValue: money(e.target.value) }); }} inputMode="decimal" placeholder="70000"
              title={approxTouched ? '' : t('Net amount of the articles; type to change')} /></label>
            <label><span className="lbl" title={t('Loan amount (₹) *')}>{t('Loan amount (₹) *')}</span><input value={f.principal} onChange={set('principal', money)} inputMode="decimal" required placeholder="68000" /></label>
            <label><span className="lbl" title={t('Interest rate (% per month)')}>{t('Interest % / month')}</span>
              <input value={f.interestRate} onChange={(e) => { setRateTouched(true); setF({ ...f, interestRate: rateIn(e.target.value) }); }}
                     inputMode="decimal" placeholder="1.5" aria-invalid={rateOver || undefined} className={rateOver ? 'bad' : ''}
                     title={t('At most {n}%. Filled from Configuration → Interest Rates; type to change.', { n: MAX_RATE })} />
            </label>
            <label><span className="lbl" title={t('Agreed redemption period')}>{t('Redemption period')}</span>
              <select value={f.redeemMonths} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map((m) => <option key={m} value={m}>{t(m === 1 ? '{n} month' : '{n} months', { n: m })}</option>)}
                <option value="">{t('Custom date')}</option>
              </select>
            </label>
            <label><span className="lbl" title={t('Agreed redemption date')}>{t('Redemption date')}</span><input type="date" value={f.dueDate} min={f.loanDate}
              onChange={(e) => setF({ ...f, dueDate: e.target.value, redeemMonths: '' })} /></label>
            {/* Renewal date: worked out from the loan date (+ 11 months), read only */}
            <label><span className="lbl" title={t('Renewal date')}>{t('Renewal date')}</span><input type="date" value={addMonths(f.loanDate, 11)} readOnly tabIndex={-1} className="total-wt"
              title={t('Loan date + 11 months')} /></label>
            {f.principal && (
              <p className="hint span-all words loan-words">
                <span>{inr(f.principal)} · {inWords(f.principal)}</span>
                {/* interest for one month = loan amount x rate% */}
                {monthInterest > 0 && <span className="month-int">{t('Interest per month')}: <b>{inr(monthInterest)}</b>
                  <small>({inr(f.principal)} × {Number(f.interestRate)}%)</small></span>}
              </p>
            )}
            {rateOver && <p className="hint span-all warn-txt">{t('Interest rate can be at most 30%')}</p>}
            {overValue && <p className="hint span-all warn-txt">{t('Loan amount is more than the approximate value of the articles.')}</p>}
            <label className="span-all">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={250} /></label>
          </div>
          </div>

          {/* Summary: title, status and Print on one line */}
          <div className="loan-sec-bar sum">
            <h3 className="loan-sec">{secHead(tabs[2], 3)}</h3>
            <div className="sum-bar">
              <span className={ready ? 'sum-ok' : 'sum-warn'}>
                <Icon name={ready ? 'check' : 'alert'} size={16} />
                {ready ? t('Everything is filled in. Check the receipt, then save.') : t('Some details are missing. Fill them in before saving.')}
              </span>
              <button type="button" className="btn ghost-2" onClick={() => setPrintData(receiptData(true))}><Icon name="file" size={16} /> {t('Print')}</button>
            </div>
          </div>

        </div>
        </div>

        {error && <div className="error">{error}</div>}
        <div className="form-actions sticky">
          <span className="muted-cell">{t('* required')}</span>
          <button type="button" className="btn ghost-2" onClick={() => nav(-1)} disabled={busy}>{t('Cancel')}</button>
          <button type="button" className="btn ghost-2" disabled={busy}
                  onClick={() => { printAfter.current = true; formRef.current?.requestSubmit(); }}>
            <Icon name="file" size={16} /> {t('Save & Print')}</button>
          <button className="btn" disabled={busy} onClick={() => { printAfter.current = false; }}>{busy ? t('Saving…') : editId ? t('Update Loan') : t('Save Loan')}</button>
        </div>
      </form>
      {printData && createPortal(<div className="print-root"><LoanReceipt data={printData} company={company} wt={wtText} /></div>, document.body)}
    </>
  );
}
