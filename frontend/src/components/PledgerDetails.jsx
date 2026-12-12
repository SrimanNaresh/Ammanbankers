import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../i18n.jsx';
import ImageView from './ImageView.jsx';
import Icon from './Icon.jsx';

const fmtDate = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : `${String(x.getUTCDate()).padStart(2, '0')}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${x.getUTCFullYear()}`;
};
const ageOf = (d) => {
  const x = new Date(d);
  if (!d || Number.isNaN(x.getTime())) return null;
  const now = new Date();
  let a = now.getFullYear() - x.getUTCFullYear();
  if (now.getMonth() < x.getUTCMonth() || (now.getMonth() === x.getUTCMonth() && now.getDate() < x.getUTCDate())) a -= 1;
  return a;
};
// 123412341234 -> 1234 1234 1234
const fmtId = (type, no) => (type === 'Aadhaar' && /^\d{12}$/.test(no || '') ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : no);
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// Everything about the chosen pledger, shown under the customer box on the loan form
export default function PledgerDetails({ id, onLoad }) {
  const t = useT();
  const [c, setC] = useState(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState(null);
  const { can } = useAuth();
  // Open or folded is remembered on this device
  const [open, setOpen] = useState(() => localStorage.getItem('ab_pledger_open') !== '0');
  const toggle = () => setOpen((o) => { localStorage.setItem('ab_pledger_open', o ? '0' : '1'); return !o; });

  useEffect(() => {
    setC(null); setErr('');
    if (!id) return undefined;
    let live = true;
    const load = () => api(`/loans/customers/${id}`).then((d) => { if (live) { setC(d.customer); onLoad?.(d.customer); } }).catch((e) => live && setErr(e.message));
    load();
    // Coming back from editing the customer in another tab: show the new details
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => { live = false; document.removeEventListener('visibilitychange', onFocus); };
  }, [id]);

  if (!id) return null;
  if (err) return <p className="error">{t(err)}</p>;
  if (!c) return <div className="pd pd-loading">{t('Loading…')}</div>;

  const age = ageOf(c.dateOfBirth);
  const rel = { 'S/o': 'Father', 'D/o': 'Father', 'W/o': 'Husband', 'C/o': 'Care of' }[c.relationType] || 'Relation';
  const rows = [
    [`${t(rel)}${c.relationType ? ` (${c.relationType})` : ''}`, c.relationName],
    [t('Gender'), c.gender && t(c.gender)],
    [t('Date of birth'), c.dateOfBirth && fmtDate(c.dateOfBirth)],
    [t('Age'), age !== null && t('{n} yrs', { n: age })],
    [t('Mobile'), c.mobile],
    [t('Alternate mobile'), c.altMobile],
    [t('Email'), c.email],
    [t('Occupation'), c.occupation && t(c.occupation)],
    [t('ID proof type'), c.idProofType && t(c.idProofType)],
    [c.idProofType ? `${t(c.idProofType)} ${t('No.')}` : t('ID proof number'), c.idProofNo && fmtId(c.idProofType, c.idProofNo), 'id'],
    [t('Annual income'), c.annualIncome != null && c.annualIncome !== '' && inr(c.annualIncome)],
    [t('Registered on'), c.createdAt && fmtDate(c.createdAt)],
    [t('Nominee'), c.nomineeName],
    [t('Nominee relation'), c.nomineeRelation && t(c.nomineeRelation)],
    [t('City'), c.city],
    [t('Pincode'), c.pincode],
    [t('Address'), c.address, 'wide'],
    [t('Remarks'), c.remarks, 'wide'],
  ];

  return (
    <div className={`pd${open ? '' : ' folded'}`}>
      <button type="button" className="pd-head" onClick={toggle} aria-expanded={open}>
        <span className="pd-title">{t('Customer details')}</span>
        {!open && (
          <span className="pd-sum">
            {[c.relationName && `${c.relationType || ''} ${c.relationName}`.trim(),
              c.idProofNo && `${t(c.idProofType || 'ID proof')}: ${fmtId(c.idProofType, c.idProofNo)}`,
              c.city].filter(Boolean).join(' · ')}
          </span>
        )}
        <span className="pd-toggle">{open ? t('Hide details') : t('Show details')}<Icon name="chevD" size={16} /></span>
      </button>
      {open && (
      <div className="pd-body">
        <div className="pd-photo">
          {c.photo ? <img src={c.photo} alt={c.customerName} /> : <span>{c.customerName?.[0]?.toUpperCase()}</span>}
        </div>
        <div className="pd-grid">
          {rows.map(([k, v, cls]) => (
            <div key={k} className={`pd-item${cls ? ` ${cls}` : ''}${v ? '' : ' empty'}`}><span>{k}</span><strong>{v || '—'}</strong></div>
          ))}
        </div>
      </div>
      )}
      <div className="pd-foot">
        <span className={`pd-chip${c.openLoans ? ' warn' : ''}`}>
          {t('Open loans')}: <b>{c.openLoans}</b>{c.openLoans ? ` · ${inr(c.openPrincipal)}` : ''}
        </span>
        <span className="pd-chip">{t('Total loans')}: <b>{c.loanCount}</b></span>
        {!c.isActive && <span className="pd-chip warn">{t('Inactive')}</span>}
        {can('customers.list', 'edit') && (
          <a className="pd-edit" href={`/customers/${c.id}/edit`} target="_blank" rel="noopener">{t('Edit customer')} ↗</a>
        )}
        {c.documents.length > 0 && (
          <div className="pd-docs">
            <span>{t('ID proof photos')}</span>
            {c.documents.map((d, i) => (
              <button type="button" key={i} onClick={() => setView(i)} aria-label={t('ID proof photo {n}', { n: i + 1 })}><img src={d} alt="" /></button>
            ))}
          </div>
        )}
      </div>
      {view !== null && c.documents[view] && (
        <ImageView src={c.documents[view]} title={`${c.customerName} · ${t('ID proof photo {n}', { n: view + 1 })}`} onClose={() => setView(null)} />
      )}
    </div>
  );
}
