import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import PageHeader from '../components/PageHeader.jsx';
import LoanReceipt from '../components/LoanReceipt.jsx';
import ReceiptPaper from '../components/ReceiptPaper.jsx';
import PrintReceipt from '../components/PrintReceipt.jsx';
import { inWords } from '../words.js';
import CustomerAvatar from '../components/CustomerAvatar.jsx';

const d = (x) => (x ? new Date(x).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const iso = (x) => (x ? new Date(x).toISOString().slice(0, 10) : '');

// Saved loan -> the data the pledge receipt shows
// (the amount first lent: part payments received since are added back)
export const toReceipt = (l) => ({
  loanNo: l.loanNo, loanDate: iso(l.loanDate), dueDate: iso(l.dueDate), redeemMonths: l.redeemMonths, customer: l.customer,
  items: l.items.map((i) => ({ metalType: i.metalType, description: i.description, qty: i.qty, weight: i.weight, stoneWeight: i.stoneWeight, photo: i.photo })),
  totalWeight: l.grossWeight, totalStone: l.totalStone, itemCount: l.itemCount, approxValue: l.approxValue, principal: Number(l.principal) + (Number(l.partPaid) || 0),
  words: Number(l.principal) > 0 ? inWords(Number(l.principal) + (Number(l.partPaid) || 0)) : '', remarks: l.remarks, draft: false,
});

function Details({ id, company, wt, onClose, onPrint }) {
  const t = useT();
  const { user } = useAuth();
  const nav = useNavigate();
  const [l, setL] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/loans/${id}`).then((r) => setL(r.loan)).catch((e) => setError(e.message)); }, [id]);

  return (
    <Modal title={l ? `${t('Loan')} ${l.loanNo} · ${l.customerName}` : t('Loan')} onClose={onClose} width={860}
      footer={l && <>
        <span className="muted-cell">{l.createdByName ? t('Created {date} by {name}', { date: d(l.createdAt), name: l.createdByName }) : t('Created {date}', { date: d(l.createdAt) })}</span>
        <span className="grow" />
        <button className="btn ghost-2" onClick={onClose}>{t('Close')}</button>
        {user?.role === 'Admin' && l.status === 'Open' && <button className="btn ghost-2" onClick={() => nav(`/loans/${l.id}/edit`)}><Icon name="edit" size={16} /> {t('Edit')}</button>}
        <button className="btn" onClick={() => onPrint(toReceipt(l))}><Icon name="file" size={16} /> {t('Print receipt')}</button>
      </>}>
      {error && <div className="error">{t(error)}</div>}
      {!l && !error && <p className="panel-note">{t('Loading…')}</p>}
      {l && (
        <>
          <div className="loan-chips">
            <span className={`pill ${l.status === 'Open' ? (l.overdue ? 'overdue' : 'open') : 'closed'}`}>{t(l.overdue ? 'Overdue' : l.status)}</span>
            {l.status === 'Open' && l.dueDate && <span className="muted-cell">{t('Due {date}', { date: d(l.dueDate) })}</span>}
          </div>
          <ReceiptPaper><LoanReceipt data={toReceipt(l)} company={company} wt={wt} /></ReceiptPaper>
        </>
      )}
    </Modal>
  );
}

export default function LoanList() {
  const { can, user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const t = useT();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('open');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState(null);
  const [company, setCompany] = useState(null);
  const [printData, setPrintData] = useState(null);
  const size = 20;

  const wt = useCallback((w) => {
    if (w === null || w === undefined || w === '') return '—';
    const n = Number(w);
    return `${Math.floor(n)} ${t('g')} ${String(Math.round((n % 1) * 1000)).padStart(3, '0')} ${t('mg')}`;
  }, [t]);
  const donePrint = useCallback(() => setPrintData(null), []);

  useEffect(() => { api('/company/letterhead').then((r) => setCompany(r.company)).catch(() => {}); }, []);
  useEffect(() => { const tm = setTimeout(() => { setTerm(q); setPage(1); }, 300); return () => clearTimeout(tm); }, [q]);
  const load = () => {
    setError('');
    const p = new URLSearchParams({ q: term, status, page, pageSize: size, from, to });
    api(`/loans?${p}`).then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, [term, status, page, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  // Print straight from the list: load the loan, then print its receipt
  const printLoan = (id) => api(`/loans/${id}`).then((r) => setPrintData(toReceipt(r.loan))).catch((e) => setError(e.message));

  const s = data?.summary || {};
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;
  const v = (x) => (data ? x ?? 0 : '…');
  const STATUS = [['open', 'Open'], ['overdue', 'Overdue'], ['closed', 'Closed'], ['all', 'All']];

  return (
    <>
      <PageHeader title={t('Loan List')} icon="list" subtitle={t('Search, view and reprint jewel loans.')}>
        {can('loans.new', 'add') && <Link className="btn light" to="/loans/new"><Icon name="gem" size={16} /> {t('New Jewel Loan')}</Link>}
      </PageHeader>

      <div className="stats">
        <div className="stat blue"><div><span>{t('Open Loans')}</span><strong>{v(s.openCount)}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
        <div className="stat green"><div><span>{t('Outstanding Principal')}</span><strong>{data ? inr(s.outstanding) : '…'}</strong></div><div className="stat-ic"><Icon name="rupee" /></div></div>
        <div className="stat red"><div><span>{t('Overdue')}</span><strong>{v(s.overdue)}</strong></div><div className="stat-ic"><Icon name="alert" /></div></div>
        <div className="stat purple"><div><span>{t('Loans Today')}</span><strong>{v(s.today)}</strong></div><div className="stat-ic"><Icon name="calendar" /></div></div>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="qa-search grow"><Icon name="search" size={16} />
            <input placeholder={t('Search by loan no, customer, code, mobile, city...')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="date-range">
            <label>{t('From')}<input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
            <label>{t('To')}<input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
            {(from || to) && <button className="btn sm ghost-2" onClick={() => { setFrom(''); setTo(''); setPage(1); }}>{t('Clear')}</button>}
          </div>
          <div className="seg">
            {STATUS.map(([k, label]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => { setStatus(k); setPage(1); }}>{t(label)}</button>)}
          </div>
        </div>
        {error && <div className="error">{t(error)}</div>}
        <div className="table-wrap">
          <table className="grid">
            <thead><tr>
              <th>{t('Loan No')}</th><th>{t('Date')}</th><th>{t('Customer')}</th><th>{t('Articles')}</th>
              <th className="r">{t('Weight')}</th><th className="r">{t('Amount')}</th><th>{t('Due date')}</th><th>{t('Status')}</th><th className="r">{t('Actions')}</th>
            </tr></thead>
            <tbody>
              {data?.loans.map((l) => (
                <tr key={l.id} className="clickable" onClick={() => setView(l.id)}>
                  <td><strong className="code">{l.loanNo}</strong></td>
                  <td>{d(l.loanDate)}</td>
                  <td><div className="with-av"><CustomerAvatar id={l.customerId} name={l.customerName} hasPhoto={!!l.hasPhoto} /><div className="two-line"><strong>{l.customerName}</strong><small>{[l.code, l.mobile].filter(Boolean).join(' · ')}</small></div></div></td>
                  <td><div className="two-line art-cell"><span title={l.articles || ''}>{l.articles || '—'}</span>{l.itemCount ? <small>{t('{n} articles', { n: l.itemCount })}</small> : null}</div></td>
                  <td className="r nowrap">{wt(l.grossWeight)}</td>
                  <td className="r nowrap"><strong>{inr(l.principal)}</strong></td>
                  <td className={l.overdue ? 'due-late' : ''}>{d(l.dueDate)}</td>
                  <td><span className={`pill ${l.status === 'Open' ? (l.overdue ? 'overdue' : 'open') : 'closed'}`}>{t(l.overdue ? 'Overdue' : l.status)}</span></td>
                  <td className="r actions" onClick={(e) => e.stopPropagation()}>
                    <button className="btn sm ghost-2" onClick={() => setView(l.id)}>{t('View')}</button>
                    {isAdmin && l.status === 'Open' && <Link className="btn sm" to={`/loans/${l.id}/edit`}>{t('Edit')}</Link>}
                    <button className="btn sm ghost-2 icon-only" onClick={() => printLoan(l.id)} title={t('Print receipt')} aria-label={t('Print receipt')}><Icon name="file" size={15} /></button>
                  </td>
                </tr>
              ))}
              {data && data.loans.length === 0 && (
                <tr><td colSpan={9} className="empty-row">
                  {term || from || to ? t('No loans match the search.') : status === 'all' ? t('No loans yet.') : t('No loans in this list.')}
                  {!term && status === 'all' && can('loans.new', 'add') && <> <Link to="/loans/new">{t('Create the first loan')}</Link></>}
                </td></tr>
              )}
              {!data && !error && <tr><td colSpan={9} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && (
          <div className="pager">
            <span className="muted-cell">{t('Showing {from}–{to} of {total}', { from: (page - 1) * size + 1, to: Math.min(page * size, data.total), total: data.total })}
              {' · '}{t('Total amount')}: <strong>{inr(data.amount)}</strong></span>
            <button className="btn sm ghost-2" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
            <span className="muted-cell">{t('Page {page} of {pages}', { page, pages })}</span>
            <button className="btn sm ghost-2" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('Next')}</button>
          </div>
        )}
      </div>

      {view && <Details id={view} company={company} wt={wt} onClose={() => setView(null)} onPrint={setPrintData} />}
      {printData && <PrintReceipt data={printData} company={company} wt={wt} onDone={donePrint} />}
    </>
  );
}
