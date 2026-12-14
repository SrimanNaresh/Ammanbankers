import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, openFile } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import PageHeader from '../components/PageHeader.jsx';
import ImageView from '../components/ImageView.jsx';
import { useT } from '../i18n.jsx';
import CustomerAvatar from '../components/CustomerAvatar.jsx';

export const maskId = (no) => (no ? (no.length > 4 ? '•••• ' + no.slice(-4) : no) : '—');
const d = (x) => (x ? new Date(x).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const age = (dob) => (dob ? Math.floor((Date.now() - new Date(dob)) / 31557600000) : null);

function Details({ id, onClose, onChanged }) {
  const { can } = useAuth();
  const nav = useNavigate();
  const t = useT();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [showId, setShowId] = useState(false);
  const [view, setView] = useState(null);
  useEffect(() => { api(`/customers/${id}`).then((r) => setC(r.customer)).catch((e) => setError(e.message)); }, [id]);

  async function remove() {
    if (!window.confirm(t('Delete customer {code} - {name}? This cannot be undone.', { code: c.code, name: c.customerName }))) return;
    try { await api(`/customers/${id}`, { method: 'DELETE' }); toast(t('Customer {code} deleted', { code: c.code })); onChanged(); }
    catch (e) { setError(e.message); }
  }

  const row = (label, value) => <div className="kv"><span>{t(label)}</span><strong>{value || '—'}</strong></div>;
  return (
    <Modal title={c ? `${c.code} · ${c.customerName}` : t('Customer')} onClose={onClose} width={680}
      footer={c && <>
        {can('customers.list', 'delete') && c.loanCount === 0 && <button className="btn danger" onClick={remove}>{t('Delete')}</button>}
        <span className="grow" />
        <button className="btn ghost-2" onClick={onClose}>{t('Close')}</button>
        {can('customers.list', 'edit') && <button className="btn" onClick={() => nav(`/customers/${id}/edit`)}>{t('Edit')}</button>}
      </>}>
      {error && <div className="error">{error}</div>}
      {!c && !error && <p className="panel-note">{t('Loading…')}</p>}
      {c && (
        <div className="cust-view">
          <div className="photo-box lg">{c.photo ? <img src={c.photo} alt="" /> : <Icon name="users" size={44} />}</div>
          <div className="kv-grid">
            {row('Name', c.customerName)}
            {row(c.relationType || 'Relation', c.relationName)}
            {row('Gender', c.gender && t(c.gender))}
            {row('Date of birth', c.dateOfBirth ? `${d(c.dateOfBirth)} (${t('{n} yrs', { n: age(c.dateOfBirth) })})` : null)}
            {row('Occupation', c.occupation)}
            {row('Annual income', c.annualIncome != null ? '₹' + Number(c.annualIncome).toLocaleString('en-IN') : null)}
            {row('Mobile', c.mobile)}
            {row('Alternate mobile', c.altMobile)}
            {row('Email', c.email)}
            {row('City', [c.city, c.pincode].filter(Boolean).join(' - '))}
            <div className="kv span2"><span>{t('Address')}</span><strong>{c.address || '—'}</strong></div>
            <div className="kv"><span>{t(c.idProofType || 'ID proof')}</span>
              <strong>{showId ? c.idProofNo || '—' : maskId(c.idProofNo)}
                {c.idProofNo && <button className="link" onClick={() => setShowId(!showId)}>{showId ? t('Hide') : t('Show')}</button>}</strong></div>
            {row('Nominee', c.nomineeName ? `${c.nomineeName}${c.nomineeRelation ? ` (${t(c.nomineeRelation)})` : ''}` : null)}
            {row('Loans', t('{total} total · {open} open', { total: c.loanCount, open: c.openLoans }))}
            {row('Status', t(c.isActive ? 'Active' : 'Inactive'))}
            {c.remarks && <div className="kv span2"><span>{t('Remarks')}</span><strong>{c.remarks}</strong></div>}
            {c.documents?.length > 0 && (
              <div className="kv span2"><span className="doc-head">{t('ID proof photos')}
                  {c.hasIdPdf && <button type="button" className="pdf-link" onClick={() => openFile(`/customers/${c.id}/id-proof.pdf`).catch((x) => toast(x.message, 'error'))}>
                    <Icon name="file" size={14} /> {t('View PDF')}</button>}</span>
                <div className="doc-grid sm">
                  {c.documents.map((d, i) => (
                    <div className="doc-tile" key={i}>
                      <button type="button" className="doc-img" onClick={() => setView(i)} aria-label={t('View photo {n}', { n: i + 1 })}><img src={d} alt="" /></button>
                      <span className="doc-n">{i + 1}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="kv span2"><span>{t('Registered')}</span><strong>{c.createdByName ? t('{date} by {name}', { date: d(c.createdAt), name: c.createdByName }) : d(c.createdAt)}</strong></div>
          </div>
        </div>
      )}
      {view !== null && c?.documents?.[view] && <ImageView src={c.documents[view]} title={t('ID proof photo {n}', { n: view + 1 })} onClose={() => setView(null)} />}
    </Modal>
  );
}

export default function CustomerList() {
  const { can } = useAuth();
  const t = useT();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState(null);
  const size = 20;

  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const load = () => {
    setError('');
    api(`/customers?q=${encodeURIComponent(term)}&status=${status}&page=${page}&pageSize=${size}`).then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, [term, status, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data?.summary || {};
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;
  const v = (x) => (data ? x ?? 0 : '…');

  return (
    <>
      <PageHeader title={t('Customer List')} icon="users" subtitle={t('Search, view and update registered customers.')}>
        {can('customers.register', 'add') && <Link className="btn light" to="/customers/new"><Icon name="userPlus" size={16} /> {t('New Customer')}</Link>}
      </PageHeader>

      <div className="stats">
        <div className="stat blue"><div><span>{t('Total Customers')}</span><strong>{v(s.total)}</strong></div><div className="stat-ic"><Icon name="users" /></div></div>
        <div className="stat green"><div><span>{t('Active')}</span><strong>{v(s.active)}</strong></div><div className="stat-ic"><Icon name="check" /></div></div>
        <div className="stat teal"><div><span>{t('With Open Loans')}</span><strong>{v(s.withLoans)}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
        <div className="stat purple"><div><span>{t('Registered Today')}</span><strong>{v(s.today)}</strong></div><div className="stat-ic"><Icon name="userPlus" /></div></div>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="qa-search grow"><Icon name="search" size={16} />
            <input placeholder={t('Search by name, code, mobile, city, ID number...')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="seg">
            {['active', 'inactive', 'all'].map((x) => <button key={x} className={status === x ? 'on' : ''} onClick={() => { setStatus(x); setPage(1); }}>{t(x[0].toUpperCase() + x.slice(1))}</button>)}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="table-wrap">
          <table className="grid">
            <thead><tr><th>{t('Code')}</th><th>{t('Customer')}</th><th>{t('Mobile')}</th><th>{t('City')}</th><th>{t('ID Proof')}</th><th className="c">{t('Loans')}</th><th>{t('Status')}</th><th className="r">{t('Actions')}</th></tr></thead>
            <tbody>
              {data?.customers.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => setView(c.id)}>
                  <td><strong className="code">{c.code}</strong></td>
                  <td><div className="with-av"><CustomerAvatar id={c.id} name={c.customerName} hasPhoto={!!c.hasPhoto} /><div className="two-line"><strong>{c.customerName}</strong>{c.relationName && <small>{c.relationType} {c.relationName}</small>}</div></div></td>
                  <td>{c.mobile}</td>
                  <td>{c.city || '—'}</td>
                  <td>{c.idProofType ? <div className="two-line"><span>{t(c.idProofType)}</span><small>{maskId(c.idProofNo)}</small></div> : '—'}</td>
                  <td className="c">{c.loanCount ? <span className="pill open">{c.openLoans}/{c.loanCount}</span> : <span className="muted-cell">0</span>}</td>
                  <td><span className={`pill ${c.isActive ? 'open' : 'closed'}`}>{t(c.isActive ? 'Active' : 'Inactive')}</span></td>
                  <td className="r actions" onClick={(e) => e.stopPropagation()}>
                    <button className="btn sm ghost-2" onClick={() => setView(c.id)}>{t('View')}</button>
                    {can('customers.list', 'edit') && <Link className="btn sm" to={`/customers/${c.id}/edit`}>{t('Edit')}</Link>}
                  </td>
                </tr>
              ))}
              {data && data.customers.length === 0 && (
                <tr><td colSpan={8} className="empty-row">
                  {term ? t('No customers match “{q}”.', { q: term }) : t('No customers yet.')}
                  {!term && can('customers.register', 'add') && <> <Link to="/customers/new">{t('Register the first customer')}</Link></>}
                </td></tr>
              )}
              {!data && !error && <tr><td colSpan={8} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && (
          <div className="pager">
            <span className="muted-cell">{t('Showing {from}–{to} of {total}', { from: (page - 1) * size + 1, to: Math.min(page * size, data.total), total: data.total })}</span>
            <button className="btn sm ghost-2" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</button>
            <span className="muted-cell">{t('Page {page} of {pages}', { page, pages })}</span>
            <button className="btn sm ghost-2" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('Next')}</button>
          </div>
        )}
      </div>

      {view && <Details id={view} onClose={() => setView(null)} onChanged={() => { setView(null); load(); }} />}
    </>
  );
}
