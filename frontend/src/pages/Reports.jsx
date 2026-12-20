import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

// Reports -> Outstanding Report, Overdue Report, Collection Month Wise
const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const amt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wt = (w) => (w == null || w === '' ? '—' : `${Number(w).toFixed(3)} g`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

// Download the report as a CSV file that opens in Excel
export function downloadCsv(name, head, rows) {
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Print: the report table on A4 landscape with the shop's name on top (className loan-stmt: A4 upright)
export function ReportPrint({ title, sub, children, onDone, className = '' }) {
  const [company, setCompany] = useState(undefined);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { api('/company/letterhead').then((r) => setCompany(r.company || null)).catch(() => setCompany(null)); }, []);
  useEffect(() => {
    if (company === undefined) return undefined;
    const after = () => done.current();
    window.addEventListener('afterprint', after, { once: true });
    const tm = setTimeout(() => window.print(), 200);
    return () => { clearTimeout(tm); window.removeEventListener('afterprint', after); };
  }, [company]);
  const addr = company && [company.address, [company.city, company.pincode].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
  return createPortal(
    <div className={`print-root report-print ${className}`}>
      <div className="rp-head">
        <div><strong>{company?.companyName || 'Amman Bankers'}</strong>{addr && <small>{addr}</small>}</div>
        <div className="rp-title"><b>{title}</b><small>{sub}</small></div>
      </div>
      {children}
    </div>, document.body);
}

function Toolbar({ children, onPrint, onCsv, busy }) {
  const t = useT();
  return (
    <div className="toolbar rp-bar">
      {children}
      <div className="rp-btns">
        <button type="button" className="btn ghost-2" onClick={onCsv} disabled={busy}><Icon name="file" size={16} /> {t('Excel')}</button>
        <button type="button" className="btn" onClick={onPrint} disabled={busy}><Icon name="file" size={16} /> {t('Print')}</button>
      </div>
    </div>
  );
}

// The table shared by Outstanding and Overdue
function LoanTable({ rows, tot, overdue, t }) {
  return (
    <table className="grid rp-table">
      <thead><tr>
        <th>#</th><th>{t('Loan No')}</th><th>{t('Loan date')}</th><th>{t('Customer')}</th><th>{t('Mobile')}</th><th>{t('Articles')}</th>
        <th className="r">{t('Weight')}</th><th className="r">{t('Loan amount')}</th><th className="r">{t('Rate')}</th>
        <th>{t('Interest paid up to')}</th><th className="r">{t('Days')}</th><th className="r">{t('Interest due')}</th><th className="r">{t('Total due')}</th>
        <th>{t('Due date')}</th>{overdue && <th className="r">{t('Overdue days')}</th>}
      </tr></thead>
      <tbody>
        {rows.map((x, i) => (
          <tr key={x.id}>
            <td className="muted-cell">{i + 1}</td><td><strong className="code">{x.loanNo}</strong></td><td className="nowrap">{dmy(x.loanDate)}</td>
            <td><strong>{x.customerName}</strong> <small className="code">{x.code}</small></td><td className="nowrap">{x.mobile || '—'}</td>
            <td className="rp-art" title={x.articles || ''}>{x.articles || '—'}</td>
            <td className="r nowrap">{wt(x.grossWeight)}</td><td className="r nowrap">{amt(x.principal)}</td>
            <td className="r nowrap">{x.rate ? `${x.rate}%` : '—'}</td><td className="nowrap">{x.paidTo ? dmy(x.paidTo) : t('Not paid yet')}</td>
            <td className="r">{x.days}</td><td className="r nowrap">{amt(x.interest)}</td><td className="r nowrap"><strong>{amt(x.total)}</strong></td>
            <td className={`nowrap ${x.overdueDays > 0 ? 'due-late' : ''}`}>{dmy(x.dueDate)}</td>
            {overdue && <td className="r due-late">{x.overdueDays}</td>}
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={overdue ? 15 : 14} className="empty-row">{t('No loans in this report.')}</td></tr>}
      </tbody>
      {rows.length > 0 && (
        <tfoot><tr>
          <td colSpan={6}>{t('Total')}: {t('{n} loans', { n: tot.count })}</td>
          <td className="r nowrap">{wt(tot.weight)}</td><td className="r nowrap">{amt(tot.principal)}</td><td colSpan={3} />
          <td className="r nowrap">{amt(tot.interest)}</td><td className="r nowrap">{amt(tot.total)}</td><td colSpan={overdue ? 2 : 1} />
        </tr></tfoot>
      )}
    </table>
  );
}
const loanCsv = (rows, t, overdue) => [
  [t('Loan No'), t('Loan date'), t('Customer'), t('Customer code'), t('Mobile'), t('Articles'), t('Weight (g)'), t('Loan amount'), t('Rate %'),
    t('Interest paid up to'), t('Days'), t('Interest due'), t('Total due'), t('Due date'), ...(overdue ? [t('Overdue days')] : [])],
  rows.map((x) => [x.loanNo, dmy(x.loanDate), x.customerName, x.code, x.mobile, x.articles, x.grossWeight, x.principal, x.rate,
    x.paidTo ? dmy(x.paidTo) : '', x.days, x.interest, x.total, dmy(x.dueDate), ...(overdue ? [x.overdueDays] : [])]),
];

function Stats({ tot, t, extra }) {
  return (
    <div className="stats">
      <div className="stat blue"><div><span>{t('Loans')}</span><strong>{tot ? tot.count : '…'}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
      <div className="stat green"><div><span>{t('Loan amount')}</span><strong>{tot ? inr(tot.principal) : '…'}</strong></div><div className="stat-ic"><Icon name="rupee" /></div></div>
      <div className="stat purple"><div><span>{t('Interest due')}</span><strong>{tot ? inr(tot.interest) : '…'}</strong></div><div className="stat-ic"><Icon name="calendar" /></div></div>
      <div className={`stat ${extra ? 'red' : 'blue'}`}><div><span>{t('Total due')}</span><strong>{tot ? inr(tot.total) : '…'}</strong></div><div className="stat-ic"><Icon name={extra ? 'alert' : 'wallet'} /></div></div>
    </div>
  );
}

function useSearch() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const tm = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(tm); }, [q]);
  return [q, setQ, term];
}

// Reports -> Outstanding Report: every loan not yet closed on the chosen date, with the interest due on it
export function OutstandingReport() {
  const t = useT();
  const [asOf, setAsOf] = useState(today());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ, term] = useSearch();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    setError('');
    const p = new URLSearchParams({ asOf, q: term, from, to });
    api(`/reports/outstanding?${p}`).then(setData).catch((e) => setError(e.message));
  }, [asOf, term, from, to]);
  const rows = data?.rows || [];
  const sub = `${t('As on')} ${dmy(asOf)}${from || to ? ` · ${t('Loan date')} ${dmy(from)} – ${dmy(to)}` : ''}${term ? ` · “${term}”` : ''}`;
  return (
    <>
      <PageHeader title={t('Outstanding Report')} icon="rupee" subtitle={t('Loans not yet closed, with the interest due up to the date.')} />
      <Stats tot={data?.totals} t={t} />
      <div className="panel">
        <Toolbar busy={!data} onPrint={() => setPrinting(true)} onCsv={() => { const [h, r] = loanCsv(rows, t); downloadCsv(`Outstanding-${asOf}`, h, r); }}>
          <div className="qa-search grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by loan no, customer, code, mobile, city...')} /></div>
          <div className="date-range">
            <label>{t('As on')}<input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value || today())} /></label>
            <label>{t('Loan date from')}<input type="date" value={from} max={to || asOf} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>{t('To')}<input type="date" value={to} min={from || undefined} max={asOf} onChange={(e) => setTo(e.target.value)} /></label>
            {(from || to) && <button type="button" className="btn sm ghost-2" onClick={() => { setFrom(''); setTo(''); }}>{t('Clear')}</button>}
          </div>
        </Toolbar>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">{data ? <LoanTable rows={rows} tot={data.totals} t={t} /> : !error && <p className="panel-note">{t('Loading…')}</p>}</div>
      </div>
      {printing && data && <ReportPrint title={t('Outstanding Report')} sub={sub} onDone={() => setPrinting(false)}><LoanTable rows={rows} tot={data.totals} t={t} /></ReportPrint>}
    </>
  );
}

// Reports -> Overdue Report: open loans past their redemption date
export function OverdueReport() {
  const t = useT();
  const [asOf, setAsOf] = useState(today());
  const [min, setMin] = useState(1);
  const [q, setQ, term] = useSearch();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    setError('');
    const p = new URLSearchParams({ asOf, q: term, min });
    api(`/reports/overdue?${p}`).then(setData).catch((e) => setError(e.message));
  }, [asOf, term, min]);
  const rows = data?.rows || [];
  const MIN = [[1, 'All overdue'], [30, '30+ days'], [90, '90+ days'], [180, '180+ days'], [365, '1 year+']];
  const sub = `${t('As on')} ${dmy(asOf)} · ${t(MIN.find((m) => m[0] === min)?.[1] || '')}${term ? ` · “${term}”` : ''}`;
  return (
    <>
      <PageHeader title={t('Overdue Report')} icon="alert" subtitle={t('Open loans past their redemption date.')} />
      <Stats tot={data?.totals} t={t} extra />
      <div className="panel">
        <Toolbar busy={!data} onPrint={() => setPrinting(true)} onCsv={() => { const [h, r] = loanCsv(rows, t, true); downloadCsv(`Overdue-${asOf}`, h, r); }}>
          <div className="qa-search grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by loan no, customer, code, mobile, city...')} /></div>
          <div className="date-range"><label>{t('As on')}<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value || today())} /></label></div>
          <div className="seg">{MIN.map(([k, l]) => <button type="button" key={k} className={min === k ? 'on' : ''} onClick={() => setMin(k)}>{t(l)}</button>)}</div>
        </Toolbar>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">{data ? <LoanTable rows={rows} tot={data.totals} t={t} overdue /> : !error && <p className="panel-note">{t('Loading…')}</p>}</div>
      </div>
      {printing && data && <ReportPrint title={t('Overdue Report')} sub={sub} onDone={() => setPrinting(false)}><LoanTable rows={rows} tot={data.totals} t={t} overdue /></ReportPrint>}
    </>
  );
}

const KIND = { Interest: 'Interest', Principal: 'Principal received', TopUp: 'Top-up given', Loan: 'New loan', Renewal: 'Renewal' };
const OUT = new Set(['TopUp', 'Loan']);

function MonthTable({ months, tot, t, onPick, pick }) {
  const cell = (n, a) => (a ? <>{amt(a)}<small>{n}</small></> : <span className="muted-cell">—</span>);
  return (
    <table className="grid rp-table rp-month">
      <thead>
        <tr><th rowSpan={2}>{t('Month')}</th><th colSpan={2} className="c rp-in">{t('Received')}</th><th colSpan={2} className="c rp-out">{t('Given')}</th>
          <th rowSpan={2} className="r">{t('Renewals')}</th><th rowSpan={2} className="r">{t('Total received')}</th><th rowSpan={2} className="r">{t('Total given')}</th><th rowSpan={2} className="r">{t('Net')}</th></tr>
        <tr><th className="r rp-in">{t('Interest')}</th><th className="r rp-in">{t('Principal')}</th><th className="r rp-out">{t('New loans')}</th><th className="r rp-out">{t('Top-ups')}</th></tr>
      </thead>
      <tbody>
        {months.map((m) => (
          <tr key={m.month} className={`${onPick ? 'clickable' : ''} ${pick === m.month ? 'on' : ''}`} onClick={onPick && (() => onPick(m.month))}>
            <td><strong>{t(MONTHS[Number(m.month.slice(5, 7)) - 1])} {m.month.slice(0, 4)}</strong></td>
            <td className="r rp-n">{cell(m.interestN, m.interest)}</td><td className="r rp-n">{cell(m.principalN, m.principal)}</td>
            <td className="r rp-n">{cell(m.loansN, m.loans)}</td><td className="r rp-n">{cell(m.topUpN, m.topUp)}</td>
            <td className="r rp-n">{cell(m.renewalsN, m.renewals)}</td>
            <td className="r">{amt(m.received)}</td><td className="r">{amt(m.given)}</td>
            <td className={`r ${m.net < 0 ? 'neg' : ''}`}><strong>{amt(m.net)}</strong></td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr>
        <td>{t('Total')}</td><td className="r">{amt(tot.interest)}</td><td className="r">{amt(tot.principal)}</td><td className="r">{amt(tot.loans)}</td>
        <td className="r">{amt(tot.topUp)}</td><td className="r">{amt(tot.renewals)}</td><td className="r">{amt(tot.received)}</td><td className="r">{amt(tot.given)}</td>
        <td className={`r ${tot.net < 0 ? 'neg' : ''}`}>{amt(tot.net)}</td>
      </tr></tfoot>
    </table>
  );
}

// Reports -> Collection Month Wise: money received and given each month of a financial year
export function CollectionReport() {
  const t = useT();
  const [fy, setFy] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(null);
  const [detail, setDetail] = useState(null);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    setError(''); setData(null); setPick(null);
    api(`/reports/collection${fy ? `?fy=${fy}` : ''}`).then((d) => { setData(d); if (!fy) setFy(d.fy); }).catch((e) => setError(e.message));
  }, [fy]);
  useEffect(() => {
    setDetail(null);
    if (pick) api(`/reports/collection/month?m=${pick}`).then(setDetail).catch((e) => setError(e.message));
  }, [pick]);
  const tot = data?.totals;
  const csv = () => downloadCsv(`Collection-${data.fy}`,
    [t('Month'), t('Interest'), t('Principal received'), t('New loans'), t('Top-ups'), t('Renewals'), t('Total received'), t('Total given'), t('Net')],
    [...data.months.map((m) => [monthName(m.month), m.interest, m.principal, m.loans, m.topUp, m.renewals, m.received, m.given, m.net]),
      [t('Total'), tot.interest, tot.principal, tot.loans, tot.topUp, tot.renewals, tot.received, tot.given, tot.net]]);
  return (
    <>
      <PageHeader title={t('Collection Month Wise')} icon="calendar" subtitle={t('Money received and given each month of the financial year.')} />
      <div className="stats">
        <div className="stat purple"><div><span>{t('Interest collected')}</span><strong>{tot ? inr(tot.interest) : '…'}</strong></div><div className="stat-ic"><Icon name="calendar" /></div></div>
        <div className="stat green"><div><span>{t('Principal received')}</span><strong>{tot ? inr(tot.principal) : '…'}</strong></div><div className="stat-ic"><Icon name="rupee" /></div></div>
        <div className="stat blue"><div><span>{t('Loans given')}</span><strong>{tot ? inr(tot.given) : '…'}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
        <div className={`stat ${tot && tot.net < 0 ? 'red' : 'green'}`}><div><span>{t('Net cash')}</span><strong>{tot ? inr(tot.net) : '…'}</strong></div><div className="stat-ic"><Icon name="wallet" /></div></div>
      </div>
      <div className="panel">
        <Toolbar busy={!data} onPrint={() => setPrinting(true)} onCsv={csv}>
          <div className="date-range"><label>{t('Financial year')}
            <select value={fy} onChange={(e) => setFy(e.target.value)}>{(data?.fys || [fy]).filter(Boolean).map((y) => <option key={y} value={y}>{y}</option>)}</select></label></div>
          <span className="muted-cell grow">{t('Click a month to see its entries.')}</span>
        </Toolbar>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">{data ? <MonthTable months={data.months} tot={tot} t={t} onPick={(m) => setPick(pick === m ? null : m)} pick={pick} /> : !error && <p className="panel-note">{t('Loading…')}</p>}</div>
      </div>
      {pick && (
        <div className="panel">
          <div className="loan-sec-bar"><h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="list" size={16} /></span><span>{t(MONTHS[Number(pick.slice(5, 7)) - 1])} {pick.slice(0, 4)}</span></h3>
            <button type="button" className="btn sm ghost-2" onClick={() => setPick(null)}>{t('Close')}</button></div>
          <div className="table-wrap">
            <table className="grid rp-table">
              <thead><tr><th>{t('Date')}</th><th>{t('Type')}</th><th>{t('Receipt No')}</th><th>{t('Loan No')}</th><th>{t('Customer')}</th><th>{t('Mode')}</th><th className="r">{t('Received')}</th><th className="r">{t('Given')}</th></tr></thead>
              <tbody>
                {detail?.rows.map((x, i) => (
                  <tr key={i}><td className="nowrap">{dmy(x.d)}</td><td>{t(KIND[x.kind] || x.kind)}</td><td>{x.receiptNo || '—'}</td><td className="code">{x.loanNo}</td>
                    <td>{x.customerName} <small className="code">{x.code}</small></td><td>{x.mode ? t(x.mode) : '—'}</td>
                    <td className="r">{x.kind === 'Renewal' || OUT.has(x.kind) ? '' : amt(x.amount)}</td>
                    <td className="r">{OUT.has(x.kind) ? amt(x.amount) : x.kind === 'Renewal' ? <span className="muted-cell" title={t('Renewal: only the top-up is paid out')}>({amt(x.amount)})</span> : ''}</td></tr>
                ))}
                {detail && !detail.rows.length && <tr><td colSpan={8} className="empty-row">{t('Nothing this month.')}</td></tr>}
                {!detail && <tr><td colSpan={8} className="empty-row">{t('Loading…')}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {printing && data && <ReportPrint title={t('Collection Month Wise')} sub={`${t('Financial year')} ${data.fy}`} onDone={() => setPrinting(false)}><MonthTable months={data.months} tot={tot} t={t} /></ReportPrint>}
    </>
  );
}
