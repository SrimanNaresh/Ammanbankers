import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { inWords } from '../words.js';
import { downloadCsv, ReportPrint } from './Reports.jsx';

// Billing -> Receipts and Day Book
export const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const shift = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
// PaidOn is stored as India time without a zone, and arrives marked as UTC: show it as it is, not 5½ hours later
export const dmyTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\//g, '-') : '—');
const time = (v) => (v ? new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const amt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// What each kind of entry is called on screen
const KIND = { Interest: 'Interest', Principal: 'Loan closure / part payment', TopUp: 'Top-up given', Loan: 'New loan', Renewal: 'Renewal' };
export const KIND_SHORT = { Interest: 'Interest', Principal: 'Principal', TopUp: 'Top-up' };

// The receipt given to the customer, printed on the top half of an A4 sheet: one row for the interest, one for the principal, then the total
function ReceiptSlip({ list, company, t }) {
  const r = list[0];
  const co = company || {};
  const addr = [co.address, [co.city, co.pincode].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
  const given = r.kind === 'TopUp';
  const back = list.find((x) => x.kind === 'Principal');
  const closed = /^CL/.test(back?.receiptNo || '');
  const title = given ? t('Payment Voucher') : closed ? t('Loan Closure Receipt') : !back ? t('Interest Receipt') : list.length > 1 ? t('Payment Receipt') : t('Part Payment Receipt');
  const total = Math.round(list.reduce((n, x) => n + x.amount, 0) * 100) / 100;
  // remarks the program wrote itself say nothing the receipt does not show already
  const remarks = [...new Set(list.map((x) => x.remarks).filter((x) => x && !['Part payment', 'Loan closure', 'Renewal'].includes(x)))].join(' · ');
  const name = (x) => (x.kind === 'Interest' ? t('Interest') : x.kind === 'TopUp' ? t('Top-up given') : closed ? t('Loan amount paid back') : t('Principal (part payment)'));
  return (
    <div className="pay-slip">
      <div className="ps-head">
        {co.logo && <img src={co.logo} alt="" />}
        <div><strong>{co.companyName || 'Amman Bankers'}</strong>{addr && <small>{addr}</small>}
          {(co.mobile || co.phone) && <small>{t('Phone')}: {[co.mobile, co.phone].filter(Boolean).join(', ')}</small>}</div>
      </div>
      <div className="ps-title">{title}</div>
      <div className="ps-grid">
        <div><span>{t('Loan No')}</span><b>{r.loanNo}</b></div>
        <div><span>{t('Date')}</span><b>{dmyTime(r.paidOn)}</b></div>
        <div><span>{t('Loan date')}</span><b>{dmy(r.loanDate)}</b></div>
        <div><span>{t('Payment mode')}</span><b>{t(r.mode || 'Cash')}</b></div>
        <div className="wide"><span>{t('Customer')}</span><b>{r.customerName} ({r.code}){r.mobile ? ` · ${r.mobile}` : ''}</b></div>
        <div className="wide"><span>{t('Articles')}</span><b>{r.articles || '—'}</b></div>
        <div><span>{t('Loan amount')}</span><b>{inr(r.principal)}</b></div>
      </div>
      <table className="ps-rows">
        <thead><tr><th>{t('Receipt No')}</th><th>{t('Particulars')}</th><th className="r">{t('Amount (₹)')}</th></tr></thead>
        <tbody>{list.map((x) => (
          <tr key={x.id}><td>{x.receiptNo || '—'}</td>
            <td><b>{name(x)}</b>{x.kind === 'Interest' && x.fromDate && <small>{dmy(x.fromDate)} → {dmy(x.toDate)} · {t('{d} days', { d: x.days })} @ {Number(x.rate)}% / {t('month')}
              {x.due != null && x.due !== x.amount && ` · ${t('Interest due')}: ${inr(x.due)}`}</small>}</td>
            <td className="r">{amt(x.amount)}</td></tr>
        ))}</tbody>
        <tfoot>
          <tr><td colSpan={2}>{given ? t('Amount paid to the customer') : t('Total received')}</td><td className="r">{inr(total)}</td></tr>
          {back && !closed && <tr className="bal"><td colSpan={2}>{t('Balance loan amount')}</td><td className="r">{inr(r.principal - back.amount)}</td></tr>}
        </tfoot>
      </table>
      <div className="ps-words">{inWords(total)}</div>
      {remarks && <div className="ps-words">{t('Remarks')}: {remarks}</div>}
      <div className="ps-sign"><div><span />{given ? t('Received by (customer)') : t('Customer signature')}</div><div><span />{t('For')} {co.companyName || 'Amman Bankers'}</div></div>
    </div>
  );
}

// id: any entry of the payment; interest and principal taken together print as one receipt
export function PrintSlip({ id, onDone }) {
  const t = useT();
  const [d, setD] = useState(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    Promise.all([api('/company/letterhead').catch(() => ({})), api(`/billing/receipts/${id}`)])
      .then(([b, a]) => setD({ list: a.receipts, company: b.company })).catch(() => done.current());
  }, [id]);
  useEffect(() => {
    if (!d) return undefined;
    const after = () => done.current();
    window.addEventListener('afterprint', after, { once: true });
    const tm = setTimeout(() => window.print(), 200);
    return () => { clearTimeout(tm); window.removeEventListener('afterprint', after); };
  }, [d]);
  return d ? createPortal(<div className="print-root"><ReceiptSlip list={d.list} company={d.company} t={t} /></div>, document.body) : null;
}

const loanPill = { Open: 'open', Closed: 'closed', Renewed: 'closed' };

// The whole loan in figures, from the first loan to today: how the loan amount came to its balance, and the money received
export function LoanSummary({ s, partial, t }) {
  return (
    <>
      <div className="lw-sum">
        <dl>
          <div><dt>{t('First loan amount')}</dt><dd>{amt(s.given)}</dd></div>
          <div><dt>{t('Top-up given')}</dt><dd>+ {amt(s.topUp)}</dd></div>
          <div><dt>{t('Principal received')}</dt><dd>− {amt(s.principal)}</dd></div>
          <div className="tot"><dt>{t('Balance loan amount')}</dt><dd>{amt(s.balance)}</dd></div>
        </dl>
        <dl>
          <div><dt>{t('Principal received')}</dt><dd>{amt(s.principal)}</dd></div>
          <div><dt>{t('Interest received')}</dt><dd>{amt(s.interest)}</dd></div>
          <div className="tot"><dt>{t('Total received')}</dt><dd>{amt(s.principal + s.interest)}</dd></div>
        </dl>
        <dl>
          <div><dt>{t('No. of renewals')}</dt><dd>{s.renewals}</dd></div>
          <div><dt>{t('No. of receipts')}</dt><dd>{s.receipts}</dd></div>
          <div><dt>{t('Interest paid up to')}</dt><dd>{dmy(s.interestPaidTo)}</dd></div>
        </dl>
      </div>
      {partial && <p className="lw-hint">{t('The summary covers the whole loan, not only the receipts chosen by the search.')}</p>}
    </>
  );
}

// One loan in full: articles, its entries, receipts and summary; on screen and, without onPrint, on the printed statement
function LoanDetail({ l, t, onPrint }) {
  return (
    <>
      <p className="lw-art"><span>{t('Articles')}:</span> {l.articles || '—'}</p>
      <h4>{t('Loan entries')}</h4>
      <table className="lw-table">
        <thead><tr><th>{t('Loan No')}</th><th>{t('Loan date')}</th><th>{t('Closed on')}</th><th>{t('Status')}</th><th className="r">{t('Loan amount')}</th></tr></thead>
        <tbody>{l.entries.map((e) => (
          <tr key={e.id}><td className="code">{e.loanNo}</td><td>{dmy(e.loanDate)}</td><td>{dmy(e.closedOn)}</td>
            <td><span className={`pill ${loanPill[e.status] || ''}`}>{t(e.status)}</span></td><td className="r">{amt(e.principal)}</td></tr>
        ))}</tbody>
      </table>
      <h4>{t('Receipts')}</h4>
      <table className="lw-table">
        <thead><tr><th>{t('Receipt No')}</th><th>{t('Date')}</th><th>{t('Type')}</th><th>{t('Loan No')}</th><th>{t('Period')}</th><th>{t('Mode')}</th>
          <th className="r">{t('Amount')}</th>{onPrint && <th className="r">{t('Print')}</th>}</tr></thead>
        <tbody>{l.receipts.map((x) => (
          <tr key={x.id}><td><strong className="code">{x.receiptNo || '—'}</strong></td><td>{dmyTime(x.paidOn)}</td>
            <td><span className={`pill k-${x.kind}`}>{t(KIND_SHORT[x.kind] || x.kind)}</span></td><td className="code">{x.loanNo}</td>
            <td>{x.fromDate ? `${dmy(x.fromDate)} → ${dmy(x.toDate)} (${x.days})` : '—'}</td><td>{t(x.mode || 'Cash')}</td>
            <td className={`r ${x.kind === 'TopUp' ? 'neg' : ''}`}><strong>{x.kind === 'TopUp' ? '− ' : ''}{amt(x.amount)}</strong></td>
            {onPrint && <td className="r"><button type="button" className="btn sm ghost-2 icon-only" onClick={() => onPrint(x.id)} title={t('Print receipt')} aria-label={t('Print receipt')}><Icon name="file" size={15} /></button></td>}</tr>
        ))}</tbody>
      </table>
      <h4>{t('Summary')}</h4>
      <LoanSummary s={l.summary} partial={l.receipts.length < l.summary.receipts} t={t} />
    </>
  );
}

// The printed loan statement, A4 upright with the shop's name on top
function LoanStatement({ l, t, onDone }) {
  return (
    <ReportPrint className="loan-stmt" title={t('Loan Statement')} sub={`${t('Loan No')}: ${l.loanNo} · ${dmy(today())}`} onDone={onDone}>
      <div className="ls-who">
        <div><span>{t('Customer')}</span><b>{l.customerName} ({l.code})</b></div>
        <div><span>{t('Mobile')}</span><b>{l.mobile || '—'}</b></div>
        <div><span>{t('Loan date')}</span><b>{dmy(l.loanDate)}</b></div>
        <div><span>{t('Status')}</span><b>{t(l.status)}</b></div>
      </div>
      <LoanDetail l={l} t={t} />
    </ReportPrint>
  );
}

// Receipts, loan by loan: a row per loan (with its renewals); open it to see the loan's entries and every receipt
function LoanWise({ loans, t, onPrint, onPrintLoan }) {
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  return loans.map((l) => (
    <Fragment key={l.id}>
      <tr className={`lw-row${open[l.id] ? ' on' : ''}`} onClick={() => toggle(l.id)}>
        <td><button type="button" className="lw-tog" aria-expanded={!!open[l.id]} aria-label={t('Details')} onClick={(e) => { e.stopPropagation(); toggle(l.id); }}>
          <Icon name={open[l.id] ? 'chevD' : 'chevR'} size={15} /></button> <strong className="code">{l.loanNo}</strong></td>
        <td className="nowrap">{dmy(l.loanDate)}</td>
        <td><strong>{l.customerName}</strong> <small className="code">{l.code}</small>{l.mobile && <small className="muted-cell lw-mob">{l.mobile}</small>}</td>
        <td><span className={`pill ${loanPill[l.status] || ''}`}>{t(l.status)}</span></td>
        <td className="r">{l.receipts.length}</td>
        <td className="r nowrap"><strong>{amt(l.principal)}</strong></td>
        <td className="r nowrap">{amt(l.interest)}</td>
        <td className="r nowrap">{amt(l.principalPaid)}</td>
        <td className={`r nowrap ${l.topUp ? 'neg' : ''}`}>{amt(l.topUp)}</td>
      </tr>
      {open[l.id] && (
        <tr className="lw-detail"><td colSpan={9}>
          {/* the print button sits beside the articles line, clear of the row that folds the loan */}
          <button type="button" className="btn sm lw-print" onClick={() => onPrintLoan(l)}><Icon name="file" size={14} /> {t('Print')}</button>
          <LoanDetail l={l} t={t} onPrint={onPrint} />
        </td></tr>
      )}
    </Fragment>
  ));
}

// Billing -> Receipts: every receipt given, loan by loan or one by one, to search and print again
export function Receipts() {
  const t = useT();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState('');
  const [view, setView] = useState('loans'); // loans = loan wise, list = receipt wise
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printId, setPrintId] = useState(null);
  const [printLoan, setPrintLoan] = useState(null);
  const size = 20;
  const path = view === 'loans' ? '/billing/receipts/loans' : '/billing/receipts';
  useEffect(() => { const tm = setTimeout(() => { setTerm(q.trim()); setPage(1); }, 300); return () => clearTimeout(tm); }, [q]);
  useEffect(() => {
    setError('');
    let live = true; // an answer that comes after the search or the view changed is dropped
    const p = new URLSearchParams({ q: term, from, to, kind, page, pageSize: size });
    api(`${path}?${p}`).then((d) => live && setData({ ...d, view })).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [term, from, to, kind, page, view]);
  const shown = data?.view === view ? data : null; // the rows of the other view are not shown while this one loads
  const by = data?.by || {};
  const pages = shown ? Math.max(1, Math.ceil(shown.total / size)) : 1;
  const KINDS = [['', 'All'], ['Interest', 'Interest'], ['Principal', 'Principal'], ['TopUp', 'Top-up']];
  const csv = async () => {
    const p = new URLSearchParams({ q: term, from, to, kind, page: 1, pageSize: 100 });
    const all = [];
    for (let n = 1; ; n += 1) {
      p.set('page', n);
      const d = await api(`${path}?${p}`);
      const rows = view === 'loans' ? d.loans : d.receipts;
      all.push(...rows);
      if (all.length >= d.total || !rows.length) break;
    }
    const range = `${from ? `-${from}` : ''}${to ? `-${to}` : ''}`;
    if (view === 'loans') {
      return downloadCsv(`Receipts-LoanWise${range}`,
        [t('Loan No'), t('Loan date'), t('Customer'), t('Customer code'), t('Mobile'), t('Articles'), t('Status'), t('Receipts'), t('Loan amount'), t('Interest'), t('Principal received'), t('Top-up given')],
        all.map((l) => [l.loanNo, dmy(l.loanDate), l.customerName, l.code, l.mobile, l.articles, t(l.status), l.receipts.length, l.principal, l.interest, l.principalPaid, l.topUp]));
    }
    return downloadCsv(`Receipts${range}`,
      [t('Receipt No'), t('Date'), t('Type'), t('Loan No'), t('Customer'), t('Customer code'), t('Mobile'), t('Period'), t('Mode'), t('Amount')],
      all.map((x) => [x.receiptNo, dmyTime(x.paidOn), t(KIND_SHORT[x.kind] || x.kind), x.loanNo, x.customerName, x.code, x.mobile,
        x.fromDate ? `${dmy(x.fromDate)} - ${dmy(x.toDate)}` : '', t(x.mode || 'Cash'), x.kind === 'TopUp' ? -x.amount : x.amount]));
  };
  const reset = (fn) => (e) => { fn(e.target.value); setPage(1); };
  return (
    <>
      <PageHeader title={t('Receipts')} icon="receipt" subtitle={t('Every receipt given: interest, loan closures and part payments. Search and print again.')} />
      <div className="stats">
        <div className="stat blue"><div><span>{t('Receipts')}</span><strong>{data ? (data.view === 'loans' ? data.receipts : data.total) : '…'}</strong></div><div className="stat-ic"><Icon name="receipt" /></div></div>
        <div className="stat purple"><div><span>{t('Interest')}</span><strong>{data ? inr(by.Interest?.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="calendar" /></div></div>
        <div className="stat green"><div><span>{t('Principal received')}</span><strong>{data ? inr(by.Principal?.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="rupee" /></div></div>
        <div className="stat red"><div><span>{t('Top-up given')}</span><strong>{data ? inr(by.TopUp?.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="wallet" /></div></div>
      </div>
      <div className="panel">
        <div className="toolbar rp-bar">
          <div className="seg">{[['loans', 'Loan wise'], ['list', 'Receipt wise']].map(([k, l]) => (
            <button type="button" key={k} className={view === k ? 'on' : ''} onClick={() => { setView(k); setPage(1); }}>{t(l)}</button>))}</div>
          <div className="qa-search grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by receipt no, loan no, customer, code, mobile...')} /></div>
          <div className="date-range">
            <label>{t('From')}<input type="date" value={from} max={to || undefined} onChange={reset(setFrom)} /></label>
            <label>{t('To')}<input type="date" value={to} min={from || undefined} onChange={reset(setTo)} /></label>
            {(from || to) && <button type="button" className="btn sm ghost-2" onClick={() => { setFrom(''); setTo(''); setPage(1); }}>{t('Clear')}</button>}
          </div>
          <div className="seg">{KINDS.map(([k, l]) => <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setPage(1); }}>{t(l)}</button>)}</div>
          <div className="rp-btns"><button type="button" className="btn ghost-2" onClick={csv} disabled={!shown || !shown.total}><Icon name="file" size={16} /> {t('Excel')}</button></div>
        </div>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">
          <table className="grid rp-table">
            <thead>{view === 'loans' ? (
              <tr><th>{t('Loan No')}</th><th>{t('Loan date')}</th><th>{t('Customer')}</th><th>{t('Status')}</th><th className="r">{t('Receipts')}</th>
                <th className="r">{t('Loan amount')}</th><th className="r">{t('Interest')}</th><th className="r">{t('Principal received')}</th><th className="r">{t('Top-up given')}</th></tr>
            ) : (
              <tr><th>{t('Receipt No')}</th><th>{t('Date')}</th><th>{t('Type')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th>
              <th>{t('Period')}</th><th>{t('Mode')}</th><th className="r">{t('Amount')}</th><th className="r">{t('Print')}</th></tr>
            )}</thead>
            <tbody>
              {view === 'loans' && shown && <LoanWise loans={shown.loans} t={t} onPrint={setPrintId} onPrintLoan={setPrintLoan} />}
              {view === 'list' && shown?.receipts.map((x) => (
                <tr key={x.id}>
                  <td><strong className="code">{x.receiptNo || '—'}</strong></td><td className="nowrap">{dmyTime(x.paidOn)}</td>
                  <td><span className={`pill k-${x.kind}`}>{t(KIND_SHORT[x.kind] || x.kind)}</span></td>
                  <td className="code">{x.loanNo}</td>
                  <td><strong>{x.customerName}</strong> <small className="code">{x.code}</small>{x.mobile && <small className="muted-cell"> · {x.mobile}</small>}</td>
                  <td className="nowrap">{x.fromDate ? `${dmy(x.fromDate)} → ${dmy(x.toDate)} (${x.days})` : '—'}</td>
                  <td>{t(x.mode || 'Cash')}</td>
                  <td className={`r nowrap ${x.kind === 'TopUp' ? 'neg' : ''}`}><strong>{x.kind === 'TopUp' ? '− ' : ''}{amt(x.amount)}</strong></td>
                  <td className="r"><button type="button" className="btn sm ghost-2 icon-only" onClick={() => setPrintId(x.id)} title={t('Print receipt')} aria-label={t('Print receipt')}><Icon name="file" size={15} /></button></td>
                </tr>
              ))}
              {shown && !shown.total && <tr><td colSpan={9} className="empty-row">{term || from || to || kind ? t('No receipts match the search.') : t('No receipts yet.')}</td></tr>}
              {!shown && !error && <tr><td colSpan={9} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
        {shown && shown.total > 0 && (
          <div className="pager">
            <span className="muted-cell">{t('Showing {from}–{to} of {total}', { from: (page - 1) * size + 1, to: Math.min(page * size, shown.total), total: shown.total })}</span>
            <button type="button" className="btn sm ghost-2" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
            <span className="muted-cell">{t('Page {page} of {pages}', { page, pages })}</span>
            <button type="button" className="btn sm ghost-2" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('Next')}</button>
          </div>
        )}
      </div>
      {printId && <PrintSlip id={printId} onDone={() => setPrintId(null)} />}
      {printLoan && <LoanStatement l={printLoan} t={t} onDone={() => setPrintLoan(null)} />}
    </>
  );
}

function DayTable({ d, t }) {
  return (
    <table className="grid rp-table db-table">
      <thead><tr><th>{t('Time')}</th><th>{t('Particulars')}</th><th>{t('Receipt No')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th><th>{t('Mode')}</th>
        <th className="r">{t('Received (₹)')}</th><th className="r">{t('Paid out (₹)')}</th></tr></thead>
      <tbody>
        <tr className="db-bal"><td /><td colSpan={5}>{t('Opening balance')}</td><td className="r" colSpan={2}>{amt(d.opening.all)}</td></tr>
        {d.rows.map((x, i) => (
          <tr key={i}>
            <td className="nowrap">{time(x.at)}</td><td>{t(KIND[x.kind] || x.kind)}</td><td>{x.receiptNo || '—'}</td><td className="code">{x.loanNo}</td>
            <td>{x.customerName} <small className="code">{x.code}</small></td><td>{x.kind === 'Renewal' ? '—' : t(x.mode)}</td>
            <td className="r">{x.inAmt ? amt(x.inAmt) : ''}</td>
            <td className="r">{x.outAmt ? amt(x.outAmt) : x.kind === 'Renewal' ? <small className="muted-cell">{t('no cash')}</small> : ''}</td>
          </tr>
        ))}
        {!d.rows.length && <tr><td colSpan={8} className="empty-row">{t('No entries on this day.')}</td></tr>}
      </tbody>
      <tfoot>
        <tr><td colSpan={6}>{t('Total for the day')}</td><td className="r">{amt(d.totals.in)}</td><td className="r">{amt(d.totals.out)}</td></tr>
        <tr className="db-bal"><td colSpan={6}>{t('Closing balance')}</td><td className={`r ${d.closing.all < 0 ? 'neg' : ''}`} colSpan={2}>{amt(d.closing.all)}</td></tr>
      </tfoot>
    </table>
  );
}

// Billing -> Day Book: what came in and went out on a day
export function DayBook() {
  const t = useT();
  const [date, setDate] = useState(today());
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  useEffect(() => { setError(''); setD(null); api(`/billing/daybook?date=${date}`).then(setD).catch((e) => setError(e.message)); }, [date]);
  const net = d ? d.totals.in - d.totals.out : 0;
  const csv = () => downloadCsv(`DayBook-${date}`, [t('Time'), t('Particulars'), t('Receipt No'), t('Loan No'), t('Customer'), t('Mode'), t('Received (₹)'), t('Paid out (₹)')], [
    ['', t('Opening balance'), '', '', '', '', d.opening.all, ''],
    ...d.rows.map((x) => [time(x.at), t(KIND[x.kind] || x.kind), x.receiptNo || '', x.loanNo, x.customerName, x.kind === 'Renewal' ? '' : t(x.mode), x.inAmt || '', x.outAmt || '']),
    ['', t('Total for the day'), '', '', '', '', d.totals.in, d.totals.out],
    ['', t('Closing balance'), '', '', '', '', d.closing.all, ''],
  ]);
  return (
    <>
      <PageHeader title={t('Day Book')} icon="list" subtitle={t('Money received and paid out on a day, with the opening and closing balance.')} />
      <div className="stats">
        <div className="stat blue"><div><span>{t('Opening balance')}</span><strong className={d?.opening.all < 0 ? 'neg' : ''}>{d ? inr(d.opening.all) : '…'}</strong></div><div className="stat-ic"><Icon name="wallet" /></div></div>
        <div className="stat green"><div><span>{t('Received')}</span><strong>{d ? inr(d.totals.in) : '…'}</strong></div><div className="stat-ic"><Icon name="arrowR" /></div></div>
        <div className="stat red"><div><span>{t('Paid out')}</span><strong>{d ? inr(d.totals.out) : '…'}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
        <div className="stat purple"><div><span>{t('Closing balance')}</span><strong className={d?.closing.all < 0 ? 'neg' : ''}>{d ? inr(d.closing.all) : '…'}</strong></div><div className="stat-ic"><Icon name="coins" /></div></div>
      </div>
      <div className="panel">
        <div className="toolbar rp-bar">
          <div className="date-range db-date">
            <button type="button" className="btn sm ghost-2 icon-only" onClick={() => setDate(shift(date, -1))} title={t('Previous day')} aria-label={t('Previous day')}><Icon name="chevL" size={16} /></button>
            <label>{t('Date')}<input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} /></label>
            <button type="button" className="btn sm ghost-2 icon-only" onClick={() => setDate(shift(date, 1))} disabled={date >= today()} title={t('Next day')} aria-label={t('Next day')}><Icon name="chevR" size={16} /></button>
            {date !== today() && <button type="button" className="btn sm ghost-2" onClick={() => setDate(today())}>{t('Today')}</button>}
          </div>
          {d && Object.keys(d.modes).length > 0 && (
            <div className="db-modes">{Object.entries(d.modes).map(([m, v]) => <span key={m}><b>{t(m)}</b> +{amt(v.in)}{v.out ? ` / −${amt(v.out)}` : ''}</span>)}</div>
          )}
          <div className="rp-btns">
            <button type="button" className="btn ghost-2" onClick={csv} disabled={!d}><Icon name="file" size={16} /> {t('Excel')}</button>
            <button type="button" className="btn" onClick={() => setPrinting(true)} disabled={!d}><Icon name="file" size={16} /> {t('Print')}</button>
          </div>
        </div>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">{d ? <DayTable d={d} t={t} /> : !error && <p className="panel-note">{t('Loading…')}</p>}</div>
        {d && <p className="hint">{t('Net for the day')}: <b className={net < 0 ? 'neg' : ''}>{inr(net)}</b> · {t('Balances count loans given, renewal top-ups and receipts from the first loan; a renewal itself moves no cash.')}</p>}
      </div>
      {printing && d && <ReportPrint title={t('Day Book')} sub={dmy(date)} onDone={() => setPrinting(false)}><DayTable d={d} t={t} /></ReportPrint>}
    </>
  );
}
