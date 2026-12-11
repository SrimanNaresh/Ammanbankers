import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import PageHeader from '../components/PageHeader.jsx';

export const maskId = (no) => (no ? (no.length > 4 ? '•••• ' + no.slice(-4) : no) : '—');
const d = (x) => (x ? new Date(x).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const age = (dob) => (dob ? Math.floor((Date.now() - new Date(dob)) / 31557600000) : null);

function Details({ id, onClose, onChanged }) {
  const { can } = useAuth();
  const nav = useNavigate();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [showId, setShowId] = useState(false);
  useEffect(() => { api(`/customers/${id}`).then((r) => setC(r.customer)).catch((e) => setError(e.message)); }, [id]);

  async function remove() {
    if (!window.confirm(`Delete customer ${c.code} - ${c.customerName}? This cannot be undone.`)) return;
    try { await api(`/customers/${id}`, { method: 'DELETE' }); toast(`Customer ${c.code} deleted`); onChanged(); }
    catch (e) { setError(e.message); }
  }

  const row = (label, value) => <div className="kv"><span>{label}</span><strong>{value || '—'}</strong></div>;
  return (
    <Modal title={c ? `${c.code} · ${c.customerName}` : 'Customer'} onClose={onClose} width={680}
      footer={c && <>
        {can('customers.list', 'delete') && c.loanCount === 0 && <button className="btn danger" onClick={remove}>Delete</button>}
        <span className="grow" />
        <button className="btn ghost-2" onClick={onClose}>Close</button>
        {can('customers.list', 'edit') && <button className="btn" onClick={() => nav(`/customers/${id}/edit`)}>Edit</button>}
      </>}>
      {error && <div className="error">{error}</div>}
      {!c && !error && <p className="panel-note">Loading…</p>}
      {c && (
        <div className="cust-view">
          <div className="photo-box lg">{c.photo ? <img src={c.photo} alt="" /> : <Icon name="users" size={44} />}</div>
          <div className="kv-grid">
            {row('Name', c.customerName)}
            {row(c.relationType || 'Relation', c.relationName)}
            {row('Gender', c.gender)}
            {row('Date of birth', c.dateOfBirth ? `${d(c.dateOfBirth)} (${age(c.dateOfBirth)} yrs)` : null)}
            {row('Mobile', c.mobile)}
            {row('Alternate mobile', c.altMobile)}
            {row('Email', c.email)}
            {row('City', [c.city, c.pincode].filter(Boolean).join(' - '))}
            <div className="kv span2"><span>Address</span><strong>{c.address || '—'}</strong></div>
            <div className="kv"><span>{c.idProofType || 'ID proof'}</span>
              <strong>{showId ? c.idProofNo || '—' : maskId(c.idProofNo)}
                {c.idProofNo && <button className="link" onClick={() => setShowId(!showId)}>{showId ? 'Hide' : 'Show'}</button>}</strong></div>
            {row('Nominee', c.nomineeName ? `${c.nomineeName}${c.nomineeRelation ? ` (${c.nomineeRelation})` : ''}` : null)}
            {row('Loans', `${c.loanCount} total · ${c.openLoans} open`)}
            {row('Status', c.isActive ? 'Active' : 'Inactive')}
            {c.remarks && <div className="kv span2"><span>Remarks</span><strong>{c.remarks}</strong></div>}
            <div className="kv span2"><span>Registered</span><strong>{d(c.createdAt)}{c.createdByName ? ` by ${c.createdByName}` : ''}</strong></div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function CustomerList() {
  const { can } = useAuth();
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
      <PageHeader title="Customer List" icon="users" subtitle="Search, view and update registered customers.">
        {can('customers.register', 'add') && <Link className="btn light" to="/customers/new"><Icon name="userPlus" size={16} /> New Customer</Link>}
      </PageHeader>

      <div className="stats">
        <div className="stat blue"><div><span>Total Customers</span><strong>{v(s.total)}</strong></div><div className="stat-ic"><Icon name="users" /></div></div>
        <div className="stat green"><div><span>Active</span><strong>{v(s.active)}</strong></div><div className="stat-ic"><Icon name="check" /></div></div>
        <div className="stat teal"><div><span>With Open Loans</span><strong>{v(s.withLoans)}</strong></div><div className="stat-ic"><Icon name="gem" /></div></div>
        <div className="stat purple"><div><span>Registered Today</span><strong>{v(s.today)}</strong></div><div className="stat-ic"><Icon name="userPlus" /></div></div>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="qa-search grow"><Icon name="search" size={16} />
            <input placeholder="Search by name, code, mobile, city, ID number..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="seg">
            {['active', 'inactive', 'all'].map((x) => <button key={x} className={status === x ? 'on' : ''} onClick={() => { setStatus(x); setPage(1); }}>{x[0].toUpperCase() + x.slice(1)}</button>)}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="table-wrap">
          <table className="grid">
            <thead><tr><th>Code</th><th>Customer</th><th>Mobile</th><th>City</th><th>ID Proof</th><th className="c">Loans</th><th>Status</th><th className="r">Actions</th></tr></thead>
            <tbody>
              {data?.customers.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => setView(c.id)}>
                  <td><strong className="code">{c.code}</strong></td>
                  <td><div className="two-line"><strong>{c.customerName}</strong>{c.relationName && <small>{c.relationType} {c.relationName}</small>}</div></td>
                  <td>{c.mobile}</td>
                  <td>{c.city || '—'}</td>
                  <td>{c.idProofType ? <div className="two-line"><span>{c.idProofType}</span><small>{maskId(c.idProofNo)}</small></div> : '—'}</td>
                  <td className="c">{c.loanCount ? <span className="pill open">{c.openLoans}/{c.loanCount}</span> : <span className="muted-cell">0</span>}</td>
                  <td><span className={`pill ${c.isActive ? 'open' : 'closed'}`}>{c.isActive ? 'Active' : 'Inactive'}</span></td>
                  <td className="r actions" onClick={(e) => e.stopPropagation()}>
                    <button className="btn sm ghost-2" onClick={() => setView(c.id)}>View</button>
                    {can('customers.list', 'edit') && <Link className="btn sm" to={`/customers/${c.id}/edit`}>Edit</Link>}
                  </td>
                </tr>
              ))}
              {data && data.customers.length === 0 && (
                <tr><td colSpan={8} className="empty-row">
                  {term ? `No customers match “${term}”.` : 'No customers yet.'}
                  {!term && can('customers.register', 'add') && <> <Link to="/customers/new">Register the first customer</Link></>}
                </td></tr>
              )}
              {!data && !error && <tr><td colSpan={8} className="empty-row">Loading…</td></tr>}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && (
          <div className="pager">
            <span className="muted-cell">Showing {(page - 1) * size + 1}–{Math.min(page * size, data.total)} of {data.total}</span>
            <button className="btn sm ghost-2" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="muted-cell">Page {page} of {pages}</span>
            <button className="btn sm ghost-2" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>

      {view && <Details id={view} onClose={() => setView(null)} onChanged={() => { setView(null); load(); }} />}
    </>
  );
}
