import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../i18n.jsx';
import ImageView from './ImageView.jsx';
import { resizeImage } from '../image.js';
import { toast } from '../toast.js';
import Icon from './Icon.jsx';
import { setAvatarPhoto } from './CustomerAvatar.jsx';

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
  const [busy, setBusy] = useState(false);
  const camRef = useRef(null);
  const fileRef = useRef(null);
  const { can } = useAuth();
  const canPhoto = can('customers.list', 'edit') || can('loans.new', 'add');

  // Customer photo: taken or uploaded here, saved to the customer straight away
  const savePhoto = async (photo) => {
    setBusy(true);
    try {
      await api(`/customers/${c.id}/photo`, { method: 'PUT', body: { photo } });
      const next = { ...c, photo };
      setC(next); onLoad?.(next); setAvatarPhoto(c.id, photo);
      toast(t(photo ? 'Customer photo saved' : 'Customer photo removed'));
    } catch (x) { toast(t(x.message), 'error'); } finally { setBusy(false); }
  };
  const onPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { await savePhoto(await resizeImage(file, 360, 'image/jpeg', 0.82)); } catch (x) { toast(t(x.message), 'error'); }
  };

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
  const idNoLabel = c.idProofType ? `${t(c.idProofType)} ${t('No.')}` : t('ID proof number');
  const idNo = c.idProofNo && fmtId(c.idProofType, c.idProofNo);
  // Every detail of the customer, grouped: label on the left, value on the right ("—" when not filled)
  const groups = [
    [t('Personal'), [
      [t('Name'), c.customerName && `${c.customerName}${c.code ? ` (${c.code})` : ''}`],
      [`${t(rel)}${c.relationType ? ` (${c.relationType})` : ''}`, c.relationName],
      [t('Gender'), c.gender && t(c.gender)],
      [t('Date of birth'), c.dateOfBirth && fmtDate(c.dateOfBirth)],
      [t('Age'), age !== null && t('{n} yrs', { n: age })],
      [t('Occupation'), c.occupation && t(c.occupation)],
      [t('Annual income'), c.annualIncome != null && c.annualIncome !== '' && inr(c.annualIncome)],
    ]],
    [t('Contact'), [
      [t('Mobile'), c.mobile],
      [t('Alternate mobile'), c.altMobile],
      [t('Email'), c.email],
      [t('Address'), c.address],
      [t('City'), c.city],
      [t('Pincode'), c.pincode],
    ]],
    [t('ID proof & nominee'), [
      [t('ID proof type'), c.idProofType && t(c.idProofType)],
      [idNoLabel, idNo, 'id'],
      [t('Nominee'), c.nomineeName],
      [t('Nominee relation'), c.nomineeRelation && t(c.nomineeRelation)],
      [t('Registered on'), c.createdAt && fmtDate(c.createdAt)],
      [t('Remarks'), c.remarks],
    ]],
  ];

  return (
    <div className="pd">
      <div className="pd-head">
        <span className="pd-title">{t('Customer details')}</span>
      </div>
      {/* top band: photo with its buttons, and the main facts at a glance */}
      <div className="pd-top">
        <div className="pd-ph">
          <button type="button" className={`pd-photo${busy ? ' busy' : ''}`} disabled={busy || (!c.photo && !canPhoto)}
                  onClick={() => (c.photo ? setView('photo') : fileRef.current?.click())}
                  title={c.photo ? t('View photo') : canPhoto ? t('Add photo') : ''}>
            {c.photo ? <img src={c.photo} alt={c.customerName} /> : <span>{c.customerName?.[0]?.toUpperCase()}</span>}
          </button>
          {canPhoto && (
            <div className="pd-ph-acts">
              <button type="button" onClick={() => camRef.current?.click()} disabled={busy} title={t('Take photo')} aria-label={t('Take photo')}><Icon name="camera" size={14} /></button>
              <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} title={t('Upload')} aria-label={t('Upload')}><Icon name="upload" size={14} /></button>
              {c.photo && <button type="button" className="del" disabled={busy} title={t('Remove photo')} aria-label={t('Remove photo')}
                onClick={() => { if (window.confirm(t('Remove the customer photo?'))) savePhoto(null); }}><Icon name="x" size={14} /></button>}
            </div>
          )}
          <input ref={camRef} type="file" accept="image/*" capture="user" hidden onChange={onPhoto} />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} />
        </div>
        <div className="pd-facts">
          <span className="pd-gender">{c.customerName}</span>
          {(c.gender || age !== null) && <span>{[c.gender && t(c.gender), age !== null && t('{n} yrs', { n: age })].filter(Boolean).join(' · ')}</span>}
          {idNo && <span className="pd-idno" title={idNoLabel}><Icon name="idCard" size={13} /> {idNo}</span>}
          {c.createdAt && <span className="pd-since"><Icon name="calendar" size={13} /> {t('Customer since {date}', { date: fmtDate(c.createdAt) })}</span>}
        </div>
      </div>
      <div className="pd-groups">
        {groups.map(([title, list]) => {
          return (
            <section key={title} className="pd-group">
              <h4>{title}</h4>
              <dl>
                {list.map(([k, v, cls]) => (
                  <div key={k} className={`pd-row${cls ? ` ${cls}` : ''}${v ? '' : ' empty'}`}><dt>{k}</dt><dd>{v || '—'}</dd></div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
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
      {view === 'photo' && c.photo && <ImageView src={c.photo} title={c.customerName} onClose={() => setView(null)} />}
      {view !== null && c.documents[view] && (
        <ImageView src={c.documents[view]} title={`${c.customerName} · ${t('ID proof photo {n}', { n: view + 1 })}`} onClose={() => setView(null)} />
      )}
    </div>
  );
}
