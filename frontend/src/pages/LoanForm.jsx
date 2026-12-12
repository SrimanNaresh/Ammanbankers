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
import ReceiptPaper from '../components/ReceiptPaper.jsx';

const ARTICLES = ['Chain', 'Dollar chain', 'Ring', 'Bangle', 'Bracelet', 'Necklace', 'Earring (Thodu)', 'Jimikki', 'Anklet', 'Coin', 'Thali chain'];
const PERIODS = [1, 3, 6, 12];
const LOAN_TABS = ['articles', 'amount', 'summary'];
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


const EMPTY = () => ({
  loanNo: '', loanDate: today(), principal: '', redeemMonths: '1', dueDate: addMonths(today(), 1),
  itemCount: '', approxValue: '', remarks: '', items: [{ description: '', qty: '1', grams: '', mg: '', photo: null }],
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

// Saved loan (GET /loans/:id) -> form state; weights split into grams + mg
const fromLoan = (l) => {
  const ymd = (d) => (d ? String(d).slice(0, 10) : '');
  const parts = (w) => (w > 0 ? { grams: String(Math.floor(w)), mg: String(Math.round((w % 1) * 1000)) } : { grams: '', mg: '' });
  // Article weights not stored (older database): a single article gets the loan's total weight
  const single = l.items.length === 1 && l.items[0].weight == null ? Number(l.grossWeight) : null;
  return {
    loanNo: l.loanNo, loanDate: ymd(l.loanDate), principal: String(Number(l.principal)),
    redeemMonths: l.redeemMonths ? String(l.redeemMonths) : '', dueDate: ymd(l.dueDate),
    itemCount: l.itemCount ? String(l.itemCount) : '', approxValue: l.approxValue != null ? String(Number(l.approxValue)) : '',
    remarks: l.remarks || '',
    items: l.items.length ? l.items.map((i) => ({ description: i.description, qty: String(i.qty || 1), ...parts(single ?? Number(i.weight)), photo: i.photo || null }))
      : [{ description: '', qty: '1', grams: '', mg: '', photo: null }],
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
  const [sec, setSec] = useState('articles');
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
  const invalidSeen = useRef(false);
  const [articles, setArticles] = useState(ARTICLES);

  const loadNo = () => api('/loans/next-no').then((d) => setF((x) => ({ ...x, loanNo: d.loanNo }))).catch((e) => setError(e.message));
  useEffect(() => {
    if (!editId) { loadNo(); return; }
    api(`/loans/${editId}`).then(({ loan }) => {
      if (loan.status !== 'Open') { setError(t('Only open loans can be edited')); return; }
      const nf = fromLoan(loan);
      setF(nf);
      setCust({ ...loan.customer, customerName: loan.customerName, code: loan.code });
      const lines = nf.items.filter((i) => i.description.trim()).length;
      setCountTouched(String(lines) !== nf.itemCount);
      setNoWeights(loan.items.length > 1 && loan.items.some((i) => i.weight == null));
      setLoaded(true);
    }).catch((e) => setError(e.message));
  }, [editId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api('/loans/articles').then((d) => setArticles(d.articles)).catch(() => {}); }, []);

  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : e.target.value });
  // No. of articles (urupadi) = number of article lines entered, not the sum of their Qty
  const lineCount = f.items.filter((i) => i.description.trim()).length;
  const itemCount = countTouched ? f.itemCount : (lineCount ? String(lineCount) : '');
  const itemWeight = (i) => (Number(i.grams) || 0) + (Number(i.mg) || 0) / 1000;
  const weight = Math.round(f.items.reduce((s, i) => s + itemWeight(i), 0) * 1000) / 1000;
  const wtText = (w) => `${Math.floor(w)} ${t('g')} ${String(Math.round((w % 1) * 1000)).padStart(3, '0')} ${t('mg')}`;

  const setItem = (i, k, v) => setF({ ...f, items: f.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) });
  const addItem = () => setF({ ...f, items: [...f.items, { description: '', qty: '1', grams: '', mg: '', photo: null }] });
  const delItem = (i) => setF({ ...f, items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [{ description: '', qty: '1', grams: '', mg: '', photo: null }] });
  const setPeriod = (m) => setF({ ...f, redeemMonths: m, dueDate: m ? addMonths(f.loanDate, m) : f.dueDate });
  const setLoanDate = (e) => setF({ ...f, loanDate: e.target.value, dueDate: f.redeemMonths ? addMonths(e.target.value, f.redeemMonths) : f.dueDate });

  const overValue = f.approxValue && f.principal && Number(f.principal) > Number(f.approxValue);

  async function save(e) {
    e.preventDefault();
    const fail = (m) => { printAfter.current = false; setError(m); };
    if (!cust) return fail(t('Choose the customer'));
    if (f.items.some((i) => i.description.trim() && !(itemWeight(i) > 0))) return fail(t('Enter the weight of each article'));
    if (!(weight > 0)) return fail(t('Enter the weight of the articles'));
    if (f.items.filter((i) => i.photo).length > 10) return fail(t('At most 10 article photos per loan'));
    setBusy(true); setError('');
    try {
      const r = await api(editId ? `/loans/${editId}` : '/loans', { method: editId ? 'PUT' : 'POST', body: {
        loanNo: f.loanNo, customerId: cust.id, loanDate: f.loanDate, principal: Number(f.principal),
        interestRate: 0, grossWeight: Math.round(weight * 1000) / 1000,
        itemCount: Number(itemCount), approxValue: f.approxValue === '' ? null : Number(f.approxValue),
        redeemMonths: f.redeemMonths ? Number(f.redeemMonths) : null, dueDate: f.dueDate || null, remarks: f.remarks,
        items: f.items.map((i) => ({ description: i.description, qty: Number(i.qty) || 1, weight: Math.round(itemWeight(i) * 1000) / 1000, photo: i.photo || null })),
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
      setF(EMPTY()); setCust(null); setCustInfo(null); setCountTouched(false); setSec('articles'); window.scrollTo(0, 0); loadNo();
    } catch (x) { printAfter.current = false; setError(x.message); } finally { setBusy(false); }
  }

  const receiptData = (draft) => ({
    loanNo: f.loanNo, loanDate: f.loanDate, dueDate: f.dueDate, redeemMonths: f.redeemMonths,
    customer: custInfo && cust && custInfo.id === cust.id ? custInfo : cust,
    items: f.items.map((i) => ({ description: i.description, qty: i.qty, weight: itemWeight(i), photo: i.photo })),
    totalWeight: weight, itemCount, approxValue: f.approxValue, principal: f.principal,
    words: Number(f.principal) > 0 ? inWords(f.principal) : '', remarks: f.remarks, draft,
  });
  const ready = !!cust && lineCount > 0 && f.items.every((i) => !i.description.trim() || itemWeight(i) > 0) && Number(f.principal) > 0;

  // Arrow keys in the article rows: Left/Right move between boxes (inside a box only once the cursor
  // is at its start/end), Up/Down move to the same box in the row above/below.
  const NAV = '.ap input, input[aria-label="Qty"], .row-wt input, .aph-btn, .x-btn, .add-btn';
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

  const idx = LOAN_TABS.indexOf(sec);
  const tabs = [
    { id: 'articles', title: t('Pledged articles'), sub: t('Articles, weight & photos'), icon: 'gem',
      done: lineCount > 0 && f.items.every((i) => !i.description.trim() || itemWeight(i) > 0) },
    { id: 'amount', title: t('Loan amount & redemption'), sub: t('Amount & redemption date'), icon: 'rupee', done: Number(f.principal) > 0 },
    { id: 'summary', title: t('Summary'), sub: t('Check & print receipt'), icon: 'file', done: ready },
  ];
  const doneCount = tabs.filter((x) => x.done).length;
  // Left/right arrow keys move between tabs
  const onTabKey = (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    const next = LOAN_TABS[(idx + d + LOAN_TABS.length) % LOAN_TABS.length];
    setSec(next);
    setTimeout(() => document.getElementById(`tabbtn-${next}`)?.focus(), 0);
  };
  // An empty required field in the closed tab: open that tab (first one only), then show the browser's message
  const onInvalid = (e) => {
    printAfter.current = false;
    if (invalidSeen.current) return;
    invalidSeen.current = true;
    setTimeout(() => { invalidSeen.current = false; }, 300);
    const id = e.target.closest('[data-sec]')?.dataset.sec;
    if (id && id !== sec) { setSec(id); setTimeout(() => e.target.reportValidity(), 50); }
  };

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
        <div className="panel">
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

        <div className="panel tab-card">
          <div className="form-tabs n3" role="tablist" aria-label={t('Loan details')} onKeyDown={onTabKey}>
            {tabs.map((x, i) => (
              <button key={x.id} id={`tabbtn-${x.id}`} type="button" role="tab" aria-selected={sec === x.id} aria-controls={`tab-${x.id}`}
                      tabIndex={sec === x.id ? 0 : -1} className={`ftab ${sec === x.id ? 'on' : ''}`} onClick={() => setSec(x.id)}>
                <span className="ftab-ic"><Icon name={x.icon} size={17} />{x.done && <span className="ftab-tick"><Icon name="check" size={14} /></span>}</span>
                <span className="ftab-txt">
                  <strong><small>{i + 1}.</small> {x.title}</strong>
                  <em className={x.done ? 'ok' : ''}>{x.done ? t('Completed') : x.sub}</em>
                </span>
              </button>
            ))}
          </div>
          <div className="ftab-progress" role="progressbar" aria-label={t('Completed')} aria-valuemin={0} aria-valuemax={tabs.length} aria-valuenow={doneCount}>
            <i style={{ width: `${(doneCount / tabs.length) * 100}%` }} />
          </div>

          <div id="tab-articles" role="tabpanel" aria-labelledby="tabbtn-articles" className="tab-pane" data-sec="articles" hidden={sec !== 'articles'}>
          <div className="form loan-no">
            <label>{t('Loan No *')}<input value={f.loanNo} onChange={set('loanNo', (v) => v.slice(0, 20))} required /></label>
            <label>{t('Loan date *')}<input type="date" value={f.loanDate} onChange={setLoanDate} max={today()} required /></label>
          </div>
          <div className="items-grid" onKeyDown={onGridKey}>
            <div className="items-head"><span>#</span><span>{t('Article description')}</span><span>{t('Qty')}</span><span>{t('Weight incl. deduction *')}</span><span className="items-ph">{t('Photo')}</span><span /><span /></div>
            {f.items.map((it, i) => (
              <div className="items-row" key={i}>
                <span className="muted-cell">{i + 1}</span>
                <ArticlePick value={it.description} onChange={(v) => setItem(i, 'description', v)} articles={articles} setArticles={setArticles}
                             placeholder={t('e.g. Dollar chain - 1')} label={t('Article description')} required={i === 0 || itemWeight(it) > 0} />
                <input value={it.qty} onChange={(e) => setItem(i, 'qty', digits(e.target.value, 3))} inputMode="numeric" aria-label={t('Qty')} />
                <div className="wt row-wt">
                  <input value={it.grams} onChange={(e) => setItem(i, 'grams', digits(e.target.value, 5))} inputMode="numeric" placeholder="0"
                         aria-label={t('Grams')} required={i === 0 || !!it.description.trim()} />
                  <span>{t('g')}</span>
                  <input value={it.mg} onChange={(e) => setItem(i, 'mg', digits(e.target.value, 3))} inputMode="numeric" placeholder="000" aria-label={t('Milligrams')} />
                  <span>{t('mg')}</span>
                </div>
                <ArticlePhoto value={it.photo} onChange={(v) => setItem(i, 'photo', v)} title={it.description || t('Article {n}', { n: i + 1 })} />
                <button type="button" className="x-btn" onClick={() => delItem(i)} aria-label={t('Remove')}><Icon name="x" size={16} /></button>
                {i === f.items.length - 1
                  ? <button type="button" className="add-btn" onClick={addItem} title={t('Add article')} aria-label={t('Add article')}><Icon name="plus" size={18} /></button>
                  : <span />}
              </div>
            ))}
          </div>

          <div className="form three" style={{ marginTop: 16 }}>
            <label>{t('Total weight')}
              <input value={wtText(weight)} readOnly tabIndex={-1} className="total-wt" aria-live="polite" />
            </label>
            <label>{t('No. of articles (urupadi) *')}
              <input value={itemCount} onChange={(e) => { setCountTouched(true); setF({ ...f, itemCount: digits(e.target.value, 4) }); }} inputMode="numeric" required />
            </label>
            <label>{t('Approx. value of articles (₹)')}<input value={f.approxValue} onChange={set('approxValue', money)} inputMode="decimal" placeholder="70000" /></label>
          </div>
          </div>

          <div id="tab-amount" role="tabpanel" aria-labelledby="tabbtn-amount" className="tab-pane" data-sec="amount" hidden={sec !== 'amount'}>
          <div className="form three">
            <label>{t('Loan amount (₹) *')}<input value={f.principal} onChange={set('principal', money)} inputMode="decimal" required placeholder="68000" /></label>
            <label>{t('Agreed redemption period')}
              <select value={f.redeemMonths} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map((m) => <option key={m} value={m}>{t(m === 1 ? '{n} month' : '{n} months', { n: m })}</option>)}
                <option value="">{t('Custom date')}</option>
              </select>
            </label>
            <label>{t('Agreed redemption date')}<input type="date" value={f.dueDate} min={f.loanDate}
              onChange={(e) => setF({ ...f, dueDate: e.target.value, redeemMonths: '' })} /></label>
            {f.principal && <p className="hint span3 words">{inr(f.principal)} · {inWords(f.principal)}</p>}
            {overValue && <p className="hint span3 warn-txt">{t('Loan amount is more than the approximate value of the articles.')}</p>}
            <label className="span3">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={250} /></label>
          </div>
          </div>

          <div id="tab-summary" role="tabpanel" aria-labelledby="tabbtn-summary" className="tab-pane" data-sec="summary" hidden={sec !== 'summary'}>
            <div className="sum-bar">
              <span className={ready ? 'sum-ok' : 'sum-warn'}>
                <Icon name={ready ? 'check' : 'alert'} size={16} />
                {ready ? t('Everything is filled in. Check the receipt, then save.') : t('Some details are missing. Fill them in before saving.')}
              </span>
              <button type="button" className="btn ghost-2" onClick={() => setPrintData(receiptData(true))}><Icon name="file" size={16} /> {t('Print')}</button>
            </div>
            {sec === 'summary' && <ReceiptPaper><LoanReceipt data={receiptData(true)} company={company} wt={wtText} /></ReceiptPaper>}
          </div>

          <div className="tab-nav">
            <button type="button" className="btn step-btn prev" disabled={idx <= 0} onClick={() => setSec(LOAN_TABS[idx - 1])}>
              <Icon name="chevL" size={16} /> {t('Previous')}</button>
            <span className="step-dots" aria-label={t('Step {n} of {total}', { n: idx + 1, total: LOAN_TABS.length })}>
              {LOAN_TABS.map((x, i) => <i key={x} className={i === idx ? 'on' : i < idx ? 'past' : ''} />)}
              <em>{t('Step {n} of {total}', { n: idx + 1, total: LOAN_TABS.length })}</em>
            </span>
            <button type="button" className="btn step-btn next" disabled={idx >= LOAN_TABS.length - 1} onClick={() => setSec(LOAN_TABS[idx + 1])}>
              {t('Next')} <Icon name="chevR" size={16} /></button>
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
