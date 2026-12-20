import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { downloadCsv, ReportPrint } from './Reports.jsx';
import { PrintSlip, KIND_SHORT, amt, dmy, dmyTime, inr, today } from './Billing.jsx';

const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const KINDS = [['', 'All'], ['Interest', 'Interest'], ['Principal', 'Principal'], ['TopUp', 'Top-up']];
const SIZE = 20;
const loanPill = { Open: 'open', Closed: 'closed', Renewed: 'closed' };

// loan: the payments of one loan (no customer column, the loan's total below)
function Rows({ rows, t, onPrint, loan }) {
  return (
    <table className="grid rp-table">
      <thead><tr><th>{t('Date')}</th><th>{t('Receipt No')}</th><th>{t('Type')}</th><th>{t('Loan No')}</th>{!loan && <th>{t('Customer')}</th>}
        <th>{t('Mode')}</th><th>{t('Received by')}</th><th className="r">{t('Amount')}</th>{onPrint && <th className="r">{t('Print')}</th>}</tr></thead>
      <tbody>
        {rows.map((x) => (
          <tr key={x.id}>
            <td className="nowrap">{dmyTime(x.paidOn)}</td><td><strong className="code">{x.receiptNo || '—'}</strong></td>
            <td><span className={`pill k-${x.kind}`}>{t(KIND_SHORT[x.kind] || x.kind)}</span></td><td className="code">{x.loanNo}</td>
            {!loan && <td><strong>{x.customerName}</strong> <small className="code">{x.code}</small>{x.mobile && <small className="muted-cell lw-mob">{x.mobile}</small>}</td>}
            <td>{t(x.mode || 'Cash')}</td><td>{x.byName || '—'}</td>
            <td className={`r nowrap ${x.kind === 'TopUp' ? 'neg' : ''}`}><strong>{x.kind === 'TopUp' ? '− ' : ''}{amt(x.amount)}</strong></td>
            {onPrint && <td className="r"><button type="button" className="btn sm ghost-2 icon-only" onClick={() => onPrint(x.id)} title={t('Print receipt')} aria-label={t('Print receipt')}><Icon name="file" size={15} /></button></td>}
          </tr>
        ))}
      </tbody>
      {loan && <tfoot><tr><td colSpan={6}>{t('Total received')} <small>({t('Interest')} {amt(loan.interest)} + {t('Principal')} {amt(loan.principal)}){loan.topUp > 0 && ` · ${t('Top-up given')} ${amt(loan.topUp)}`}</small></td>
        <td className="r nowrap">{amt(loan.received)}</td>{onPrint && <td />}</tr></tfoot>}
    </table>
  );
}

// Customer by customer, and under each the loans with their payments. closed: { [customer id]: true } for the ones folded away
// onPrintGroup(customer, loan?): prints all of a customer's loans, or the one loan
function ByCustomer({ customers, t, onPrint, onPrintGroup, closed = {}, onToggle }) {
  return customers.map((c) => (
    <section key={c.id} className="ph-cust">
      <header className={onToggle ? 'can' : ''} onClick={onToggle && (() => onToggle(c.id))}>
        {onToggle && <button type="button" className="lw-tog" aria-expanded={!closed[c.id]} aria-label={t('Details')} onClick={(e) => { e.stopPropagation(); onToggle(c.id); }}><Icon name={closed[c.id] ? 'chevR' : 'chevD'} size={16} /></button>}
        <div className="grow"><strong>{c.customerName}</strong> <small className="code">{c.code}</small>{c.mobile && <small> · {c.mobile}</small>}
          <small> · {t('Loans')}: {c.loans.length}</small></div>
        <dl>
          <div><dt>{t('Interest')}</dt><dd>{amt(c.interest)}</dd></div>
          <div><dt>{t('Principal')}</dt><dd>{amt(c.principal)}</dd></div>
          <div className="tot"><dt>{t('Total received')}</dt><dd>{inr(c.received)}</dd></div>
        </dl>
        {onPrintGroup && <button type="button" className="btn sm" title={t('Print all loans of this customer')} onClick={(e) => { e.stopPropagation(); onPrintGroup(c); }}><Icon name="file" size={14} /> {t('Print')}</button>}
      </header>
      {!closed[c.id] && c.loans.map((l) => (
        <div key={l.id} className="ph-loan">
          <div className="ph-loan-head"><strong className="code">{l.loanNo}</strong> <span className={`pill ${loanPill[l.status] || ''}`}>{t(l.status)}</span>
            <span>{t('Loan date')}: <b>{dmy(l.loanDate)}</b></span><span>{t('Articles')}: <b>{l.articles || '—'}</b></span>
            <span>{t('First loan amount')}: <b>{inr(l.given)}</b></span><span>{t('Balance loan amount')}: <b>{inr(l.balance)}</b></span>
            {onPrintGroup && <button type="button" className="btn sm ghost-2" title={t('Print this loan')} onClick={() => onPrintGroup(c, l)}><Icon name="file" size={14} /> {t('Print')}</button>}</div>
          <div className="table-wrap"><Rows rows={l.payments} t={t} onPrint={onPrint} loan={l} /></div>
        </div>
      ))}
    </section>
  ));
}

// Collections -> Payment History: every payment by date, type and mode, with who received it
export default function PaymentHistory() {
  const t = useT();
  const [q, setQ] = useState('');
  const [f, setF] = useState({ q: '', from: '', to: '', kind: '', mode: '', page: 1 });
  const [view, setView] = useState('customers'); // customers = customer and loan wise, list = payment wise
  const [closed, setClosed] = useState({});
  const [data, setD] = useState(null);
  const [error, setError] = useState('');
  const [printId, setPrintId] = useState(null);
  const [sheet, setSheet] = useState(null); // all the chosen payments, to print
  const [busy, setBusy] = useState(false);
  const path = view === 'customers' ? '/collections/history/customers' : '/collections/history';
  const d = data?.view === view ? data : null; // the other view's rows are not shown while this one loads
  const set = (x) => setF((o) => ({ ...o, page: 1, ...x }));
  useEffect(() => {
    const tm = setTimeout(() => setF((o) => (o.q === q.trim() ? o : { ...o, q: q.trim(), page: 1 })), 300);
    return () => clearTimeout(tm);
  }, [q]);
  useEffect(() => {
    let live = true; // an answer that comes after the search changed is dropped
    setError('');
    api(`${path}?${new URLSearchParams({ ...f, pageSize: SIZE })}`).then((r) => live && setD({ ...r, view })).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [f, view]); // eslint-disable-line react-hooks/exhaustive-deps
  // every page of the chosen payments, for Excel and print
  const all = async (use) => {
    setBusy(true); setError('');
    try {
      const rows = [];
      for (let n = 1; ; n += 1) {
        const r = await api(`${path}?${new URLSearchParams({ ...f, page: n, pageSize: 100 })}`);
        const got = view === 'customers' ? r.customers : r.payments;
        rows.push(...got);
        if (rows.length >= r.total || !got.length) { use(rows, r); break; }
      }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  // one customer, or one loan of the customer, with the payments shown on screen
  const printGroup = (c, loan) => {
    const one = loan ? { ...c, loans: [loan], interest: loan.interest, principal: loan.principal, topUp: loan.topUp, received: loan.received } : c;
    const modes = {};
    for (const x of one.loans.flatMap((l) => l.payments)) if (x.kind !== 'TopUp') modes[x.mode || 'Cash'] = (modes[x.mode || 'Cash'] || 0) + x.amount;
    setSheet({ rows: [one], view: 'customers', upright: true, picked: [loan ? `${t('Loan No')}: ${loan.loanNo}` : c.customerName, picked].join(' · '),
      r: { received: one.received, modes: Object.entries(modes).map(([mode, amount]) => ({ mode, amount })), by: { TopUp: { n: one.topUp > 0 ? 1 : 0, amount: one.topUp } } } });
  };
  const csv = () => all((rows) => downloadCsv(`Payment-History${f.from ? `-${f.from}` : ''}${f.to ? `-${f.to}` : ''}`,
    [t('Date'), t('Receipt No'), t('Type'), t('Loan No'), t('Customer'), t('Customer code'), t('Mobile'), t('Mode'), t('Received by'), t('Remarks'), t('Amount')],
    // customer wise: the same columns, with the payments in customer and loan order
    (view === 'customers' ? rows.flatMap((c) => c.loans.flatMap((l) => l.payments)) : rows).map((x) => [dmyTime(x.paidOn), x.receiptNo, t(KIND_SHORT[x.kind] || x.kind), x.loanNo, x.customerName, x.code, x.mobile, t(x.mode || 'Cash'), x.byName, x.remarks, x.kind === 'TopUp' ? -x.amount : x.amount])));
  const now = today();
  const quick = [['All dates', '', ''], ['Today', now, now], ['This month', `${now.slice(0, 8)}01`, now]];
  const pages = d ? Math.max(1, Math.ceil(d.total / SIZE)) : 1;
  const by = d?.by || {};
  const modeLine = (r) => r.modes.map((m) => `${t(m.mode)}: ${inr(m.amount)}`).join(' · ');
  const range = f.from && f.from === f.to ? dmy(f.from) : f.from || f.to ? `${f.from ? dmy(f.from) : '…'} → ${f.to ? dmy(f.to) : '…'}` : t('All dates');
  const picked = [range, f.kind && t(KIND_SHORT[f.kind]), f.mode && t(f.mode), f.q && `“${f.q}”`].filter(Boolean).join(' · ');
  return (
    <>
      <PageHeader title={t('Payment History')} icon="clock" subtitle={t('Every payment by date, type and payment mode, with who received it.')} />
      <div className="stats">
        <div className="stat blue"><div><span>{t('Total received')}</span><strong>{d ? inr(d.received) : '…'}</strong></div><div className="stat-ic"><Icon name="wallet" /></div></div>
        <div className="stat purple"><div><span>{t('Interest')}</span><strong>{d ? inr(by.Interest.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="calendar" /></div></div>
        <div className="stat green"><div><span>{t('Principal received')}</span><strong>{d ? inr(by.Principal.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="rupee" /></div></div>
        <div className="stat red"><div><span>{t('Top-up given')}</span><strong>{d ? inr(by.TopUp.amount) : '…'}</strong></div><div className="stat-ic"><Icon name="wallet" /></div></div>
      </div>
      <div className="panel">
        <div className="toolbar rp-bar">
          <div className="seg">{[['customers', 'Customer & loan wise'], ['list', 'Payment wise']].map(([k, l]) => (
            <button type="button" key={k} className={view === k ? 'on' : ''} onClick={() => { setView(k); set({}); }}>{t(l)}</button>))}</div>
          <div className="seg">{quick.map(([l, a, b]) => <button type="button" key={l} className={f.from === a && f.to === b ? 'on' : ''} onClick={() => set({ from: a, to: b })}>{t(l)}</button>)}</div>
          <div className="date-range">
            <label>{t('From')}<input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
            <label>{t('To')}<input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
          </div>
          <div className="qa-search grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by receipt no, loan no, customer, code, mobile...')} /></div>
          <div className="seg">{KINDS.map(([k, l]) => <button type="button" key={k} className={f.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>{t(l)}</button>)}</div>
          <select className="ph-mode" value={f.mode} onChange={(e) => set({ mode: e.target.value })} aria-label={t('Payment mode')}>
            <option value="">{t('All modes')}</option>{MODES.map((m) => <option key={m} value={m}>{t(m)}</option>)}
          </select>
          <div className="rp-btns">
            <button type="button" className="btn ghost-2" onClick={csv} disabled={busy || !d?.total}><Icon name="file" size={16} /> {t('Excel')}</button>
            <button type="button" className="btn" onClick={() => all((rows, r) => setSheet({ rows, r, picked, view }))} disabled={busy || !d?.total}><Icon name="file" size={16} /> {t('Print')}</button>
          </div>
        </div>
        {error && <div className="error">{t(error)}</div>}
        {d?.modes.length > 0 && <p className="ph-modes"><span>{t('Received by mode')}</span>{d.modes.map((m) => <b key={m.mode}>{t(m.mode)}: {inr(m.amount)} <small>({m.n})</small></b>)}</p>}
        {view === 'customers' && d && <ByCustomer customers={d.customers} t={t} onPrint={setPrintId} onPrintGroup={printGroup} closed={closed} onToggle={(id) => setClosed((o) => ({ ...o, [id]: !o[id] }))} />}
        {view === 'list' && d?.total > 0 && <div className="table-wrap"><Rows rows={d.payments} t={t} onPrint={setPrintId} /></div>}
        {d && !d.total && <p className="panel-note">{t('No payments match the search.')}</p>}
        {!d && !error && <p className="panel-note">{t('Loading…')}</p>}
        {d?.total > 0 && (
          <div className="pager">
            <span className="muted-cell">{t('Showing {from}–{to} of {total}', { from: (d.page - 1) * SIZE + 1, to: Math.min(d.page * SIZE, d.total), total: d.total })}</span>
            <button type="button" className="btn sm ghost-2" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })}>{t('Previous')}</button>
            <span className="muted-cell">{t('Page {page} of {pages}', { page: f.page, pages })}</span>
            <button type="button" className="btn sm ghost-2" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })}>{t('Next')}</button>
          </div>
        )}
      </div>
      {printId && <PrintSlip id={printId} onDone={() => setPrintId(null)} />}
      {sheet && (
        <ReportPrint title={t('Payment History')} sub={sheet.picked} className={sheet.upright ? 'loan-stmt' : ''} onDone={() => setSheet(null)}>
          {sheet.view === 'customers' ? <ByCustomer customers={sheet.rows} t={t} /> : <Rows rows={sheet.rows} t={t} />}
          <p className="ph-total"><b>{t('Total received')}: {inr(sheet.r.received)}</b> ({modeLine(sheet.r)}){sheet.r.by.TopUp.n > 0 && ` · ${t('Top-up given')}: ${inr(sheet.r.by.TopUp.amount)}`}</p>
        </ReportPrint>
      )}
    </>
  );
}
