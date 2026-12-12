import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, openFile } from '../api.js';
import { useAuth } from '../auth.jsx';
import { resizeImage } from '../image.js';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import ImageView from '../components/ImageView.jsx';
import { readIdPhotos } from '../idocr.js';
import { useT } from '../i18n.jsx';

const EMPTY = { customerName: '', relationType: 'S/o', relationName: '', gender: '', dateOfBirth: '', mobile: '', altMobile: '',
  email: '', address: '', city: '', pincode: '', idProofType: 'Aadhaar', idProofNo: '', nomineeName: '', nomineeRelation: '',
  occupation: '', annualIncome: '', photo: '', documents: [], remarks: '', isActive: true };
const OPTS = { idProofs: ['Aadhaar', 'PAN', 'Voter ID', 'Driving Licence', 'Ration Card', 'Passport'],
  relations: ['S/o', 'D/o', 'W/o', 'C/o'], genders: ['Male', 'Female', 'Other'] };
const OCCUPATIONS = ['Daily wage worker', 'Farmer', 'Business', 'Salaried', 'Self-employed', 'Homemaker', 'Driver', 'Retired', 'Student'];
const NOMINEE_REL = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', 'Other'];
const MAX_DOCS = 3;
const OCR_LABEL = { customerName: 'Customer name', gender: 'Gender', dateOfBirth: 'Date of birth', relationName: 'Father / Husband name',
  address: 'Address', city: 'City / Village', pincode: 'Pincode', idProofNo: 'ID proof number' };
const digits = (v, n) => v.replace(/\D/g, '').slice(0, n);
const SECTIONS = ['docs', 'personal', 'contact', 'kyc'];

// One tab's content; stays mounted while hidden so values and validation still work
function Section({ id, open, children }) {
  return <div id={`tab-${id}`} role="tabpanel" aria-labelledby={`tabbtn-${id}`} className="tab-pane" data-sec={id} hidden={!open}>{children}</div>;
}

export default function CustomerForm() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const { can } = useAuth();
  const t = useT();
  const [f, setF] = useState(isNew ? EMPTY : null);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const photoRef = useRef(null);
  const [sec, setSec] = useState('docs');
  const [view, setView] = useState(null); // index of the ID proof photo being viewed
  const camRef = useRef(null);
  const invalidSeen = useRef(false);
  const [ocr, setOcr] = useState(null); // reading text from the ID proof photos
  const fRef = useRef(f);
  fRef.current = f;
  const docRef = useRef(null);
  const firstRef = useRef(null);

  useEffect(() => {
    if (isNew) { setF(EMPTY); setMeta(null); return; }
    api(`/customers/${id}`).then(({ customer: c }) => {
      const v = { ...EMPTY };
      Object.keys(EMPTY).forEach((k) => { v[k] = c[k] ?? EMPTY[k]; });
      v.dateOfBirth = c.dateOfBirth ? c.dateOfBirth.slice(0, 10) : '';
      v.annualIncome = c.annualIncome == null ? '' : String(Number(c.annualIncome));
      setF(v); setMeta(c);
    }).catch((e) => setError(e.message));
  }, [id, isNew]);

  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : (e.target.type === 'checkbox' ? e.target.checked : e.target.value) });

  async function onPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setF({ ...f, photo: await resizeImage(file, 360, 'image/jpeg', 0.82) }); setError(''); } catch (x) { setError(x.message); }
  }

  // ID proof photos: shrink to <= 1400 px JPEG (smaller again if still large), keep at most MAX_DOCS
  async function onDocs(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const room = MAX_DOCS - f.documents.length;
    if (room <= 0) return setError(t('Only {n} ID proof photos can be added', { n: MAX_DOCS }));
    try {
      const imgs = [];
      for (const file of files.slice(0, room)) {
        let d = await resizeImage(file, 1400, 'image/jpeg', 0.8);
        if (d.length > 850_000) d = await resizeImage(file, 1000, 'image/jpeg', 0.7);
        imgs.push(d);
      }
      const all = [...f.documents, ...imgs].slice(0, MAX_DOCS);
      setF((cur) => ({ ...cur, documents: all }));
      setError(files.length > room ? t('Only {n} ID proof photos can be added', { n: MAX_DOCS }) : '');
      readDocs(all);
    } catch (x) { setError(x.message); }
  }

  // Reads the printed text on the photos and fills only the fields that are still empty
  async function readDocs(imgs) {
    if (!imgs.length || ocr?.busy) return;
    setOcr({ busy: true, pct: 0 });
    try {
      const r = await readIdPhotos(imgs, (p) => setOcr({ busy: true, pct: Math.round(p * 100) }));
      const cur = fRef.current;
      const next = { ...cur };
      const filled = [];
      const put = (k) => { if (r[k] && !String(cur[k] ?? '').trim()) { next[k] = r[k]; filled.push(k); } };
      ['customerName', 'gender', 'dateOfBirth', 'address', 'city', 'pincode'].forEach(put);
      if (r.relationName && !cur.relationName.trim()) { next.relationType = r.relationType; next.relationName = r.relationName; filled.push('relationName'); }
      if (r.idProofNo && !cur.idProofNo.trim()) { next.idProofType = r.idProofType; next.idProofNo = r.idProofNo; filled.push('idProofNo'); }
      setF((c) => ({ ...next, documents: c.documents }));
      setOcr({ filled, type: r.idProofType, found: Object.keys(r).length });
    } catch {
      setOcr({ error: true });
    }
  }
  const removeDoc = (i) => { setF((cur) => ({ ...cur, documents: cur.documents.filter((_, j) => j !== i) })); setError(''); };

  async function save(e, allowDuplicate = false, another = false) {
    e?.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...f, allowDuplicate, dateOfBirth: f.dateOfBirth || null, annualIncome: f.annualIncome === '' ? null : Number(f.annualIncome) };
      if (isNew) {
        const r = await api('/customers', { method: 'POST', body });
        toast(t('Customer {code} registered', { code: r.code }));
        if (r.warning) toast(t(r.warning), 'error');
        if (another) { setF(EMPTY); setOcr(null); setSec('docs'); window.scrollTo(0, 0); setTimeout(() => firstRef.current?.focus(), 0); } else nav('/customers');
      } else {
        const r = await api(`/customers/${id}`, { method: 'PUT', body });
        toast(t('Customer updated'));
        if (r.warning) toast(t(r.warning), 'error');
        nav('/customers');
      }
    } catch (x) {
      if (x.message.includes('is already used by') && window.confirm(`${x.message}.\n\n${t('Save anyway?')}`)) {
        setBusy(false);
        return save(null, true, another);
      }
      setError(x.message);
    } finally { setBusy(false); }
  }

  const title = isNew ? t('Customer Registration') : t('Edit Customer {code}', { code: meta?.code || '' });
  if (!f) return (<><PageHeader title={title} icon="userPlus" /><div className="panel"><p className="panel-note">{error || t('Loading…')}</p></div></>);
  const idx = SECTIONS.indexOf(sec);
  const tabs = [
    { id: 'docs', title: t('ID proof photos'), sub: t('Scan the card to fill details'), icon: 'camera', done: f.documents.length > 0 },
    { id: 'personal', title: t('Personal details'), sub: t('Name, family & occupation'), icon: 'users', done: !!f.customerName.trim() },
    { id: 'contact', title: t('Contact & Address'), sub: t('Mobile, email & address'), icon: 'phone', done: /^[6-9]\d{9}$/.test(f.mobile) },
    { id: 'kyc', title: t('KYC & Nominee'), sub: t('ID proof & nominee'), icon: 'idCard', done: !!(f.idProofType && f.idProofNo) },
  ];
  const doneCount = tabs.filter((x) => x.done).length;
  // Left/right arrow keys move between tabs
  const onTabKey = (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    const next = SECTIONS[(idx + d + SECTIONS.length) % SECTIONS.length];
    setSec(next);
    setTimeout(() => document.getElementById(`tabbtn-${next}`)?.focus(), 0);
  };
  // A required field inside a closed tab: open that tab, then let the browser show its message
  // The browser fires "invalid" for every empty required field; open the tab of the first one only
  const onInvalid = (e) => {
    if (invalidSeen.current) return;
    invalidSeen.current = true;
    setTimeout(() => { invalidSeen.current = false; }, 300);
    const id = e.target.closest('[data-sec]')?.dataset.sec;
    if (id && id !== sec) { setSec(id); setTimeout(() => e.target.reportValidity(), 50); }
  };
  const idHint = f.idProofType === 'Aadhaar' ? t('12 digits') : f.idProofType === 'PAN' ? 'ABCDE1234F' : '';

  return (
    <>
      <PageHeader title={title} icon="userPlus" subtitle={isNew ? t('Register a new customer with KYC details before issuing a loan.') : t(meta.createdByName ? 'Registered {date} by {name}' : 'Registered {date}', { date: new Date(meta.createdAt).toLocaleDateString('en-IN'), name: meta.createdByName })}>
        {can('customers.list') && <Link className="btn light" to="/customers"><Icon name="users" size={16} /> {t('Customer List')}</Link>}
      </PageHeader>

      <form className="company" onSubmit={save} onInvalidCapture={onInvalid}>
        <div className="panel tab-card">
          <div className="form-tabs" role="tablist" aria-label={t('Customer details')} onKeyDown={onTabKey}>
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

        <Section id="docs" open={sec === 'docs'}>
          <div className="doc-section field">
            <span className="field-label doc-head">{t('ID proof photos')} <span className="muted-cell">({f.documents.length}/{MAX_DOCS})</span>
              {!isNew && f.hasIdPdf && <button type="button" className="pdf-link" onClick={() => openFile(`/customers/${id}/id-proof.pdf`).catch((x) => setError(x.message))}>
                <Icon name="file" size={14} /> {t('View saved PDF')}</button>}
            </span>
            <div className="doc-grid">
              {f.documents.map((d, i) => (
                <div className="doc-tile" key={i}>
                  <button type="button" className="doc-img" onClick={() => setView(i)} aria-label={t('View photo {n}', { n: i + 1 })}><img src={d} alt="" /></button>
                  <span className="doc-n">{i + 1}</span>
                  <button type="button" className="doc-x" onClick={() => removeDoc(i)} aria-label={t('Remove photo {n}', { n: i + 1 })}><Icon name="x" size={14} /></button>
                </div>
              ))}
              {f.documents.length < MAX_DOCS && (
                <div className="doc-add">
                  <button type="button" className="doc-cam" onClick={() => camRef.current.click()}><Icon name="camera" size={22} /><span>{t('Take photo')}</span></button>
                  <button type="button" className="doc-up" onClick={() => docRef.current.click()}><Icon name="upload" size={14} /> {t('Upload')}</button>
                </div>
              )}
            </div>
            <small className="muted-cell">{t('Front and back of the ID proof. Up to {n} photos.', { n: MAX_DOCS })} {f.documents.length > 0 && t('They are saved on the server as one PDF.')}</small>
            {f.documents.length > 0 && (
              <div className={`ocr-strip ${ocr?.error ? 'err' : ocr?.filled?.length ? 'ok' : ocr && !ocr.busy ? 'warn' : ''}`} aria-live="polite">
                <Icon name={ocr?.filled?.length ? 'check' : 'idCard'} size={18} />
                <div className="ocr-txt">
                  {ocr?.busy ? <><strong>{t('Reading details from the photos…')} {ocr.pct}%</strong><span className="ocr-bar"><i style={{ width: `${ocr.pct}%` }} /></span></>
                    : ocr?.error ? <><strong>{t('Could not read the photos')}</strong><small>{t('Check the internet connection (needed the first time) and try again, or type the details.')}</small></>
                    : ocr?.filled?.length ? <><strong>{t('Filled from {doc}', { doc: t(ocr.type || 'ID proof') })}: {ocr.filled.map((k) => t(OCR_LABEL[k])).join(', ')}</strong><small>{t('Please check every filled value against the card before saving.')}</small></>
                    : ocr ? <><strong>{ocr.found ? t('No empty fields to fill') : t('No details could be read')}</strong><small>{ocr.found ? t('The form already has these details.') : t('Use a clear, straight photo in good light, or type the details.')}</small></>
                    : <><strong>{t('Read details from the photos')}</strong><small>{t('Fills name, date of birth, gender, address and ID number from the card.')}</small></>}
                </div>
                {!ocr?.busy && <button type="button" className="btn sm ocr-btn" onClick={() => readDocs(f.documents)}>{ocr ? t('Read again') : t('Read details')}</button>}
              </div>
            )}
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={onDocs} />
            <input ref={docRef} type="file" accept="image/*" multiple hidden onChange={onDocs} />
          </div>
        </Section>
        <Section id="personal" open={sec === 'personal'}>
          <div className="cust-top">
            <div className="form cust-grid grow">
              <label className="span2">{t('Customer name *')}<input ref={firstRef} value={f.customerName} onChange={set('customerName')} required maxLength={100} autoFocus={isNew} /></label>
              <label>{t('Gender')}
                <select value={f.gender} onChange={set('gender')}><option value="">—</option>{OPTS.genders.map((g) => <option key={g} value={g}>{t(g)}</option>)}</select>
              </label>
              <label>{t('Date of birth')}<input type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} max={new Date().toISOString().slice(0, 10)} /></label>
              <label>{t('Relation')}
                <select value={f.relationType} onChange={set('relationType')}>{OPTS.relations.map((g) => <option key={g}>{g}</option>)}</select>
              </label>
              <label className="span3w">{t('Father / Husband name')}<input value={f.relationName} onChange={set('relationName')} maxLength={100} /></label>
              <label className="span2">{t('Occupation')}<input list="occ-list" value={f.occupation} onChange={set('occupation')} maxLength={60} placeholder={t('e.g. Farmer')} />
                <datalist id="occ-list">{OCCUPATIONS.map((o) => <option key={o} value={t(o)} />)}</datalist></label>
              <label className="span2">{t('Annual income (₹)')}<input value={f.annualIncome} onChange={set('annualIncome', (v) => digits(v, 11))} inputMode="numeric" placeholder="150000" /></label>
            </div>
            <div className="photo-col">
              <button type="button" className="photo-box" onClick={() => photoRef.current.click()} aria-label={f.photo ? t('Change photo') : t('Add photo')}>
                {f.photo ? <img src={f.photo} alt="Customer" /> : <Icon name="users" size={40} />}
                <span className="photo-badge" aria-hidden="true"><Icon name="camera" size={14} /></span>
              </button>
              {f.photo && <button type="button" className="photo-x" onClick={() => setF({ ...f, photo: '' })} aria-label={t('Remove')}><Icon name="x" size={13} /></button>}
              <div className="row-btns">
                <button type="button" className="btn sm" onClick={() => photoRef.current.click()}>{f.photo ? t('Change photo') : t('Add photo')}</button>
                {f.photo && <button type="button" className="btn sm ghost-2" onClick={() => setF({ ...f, photo: '' })}>{t('Remove')}</button>}
              </div>
              <input ref={photoRef} type="file" accept="image/*" capture="user" hidden onChange={onPhoto} />
            </div>
          </div>
        </Section>

        <Section id="contact" open={sec === 'contact'}>
          <div className="form three contact-grid">
            <label>{t('Mobile *')}<input value={f.mobile} onChange={set('mobile', (v) => digits(v, 10))} inputMode="numeric" required pattern="[6-9]\d{9}" title={t('10-digit mobile number')} placeholder={t('10 digits')} /></label>
            <label>{t('Alternate mobile')}<input value={f.altMobile} onChange={set('altMobile', (v) => digits(v, 10))} inputMode="numeric" pattern="\d{10}" title={t('10 digits')} /></label>
            <label className="cg-full">{t('Email')}<input type="email" value={f.email} onChange={set('email')} maxLength={120} /></label>
            <label className="span3">{t('Address')}<textarea rows={2} value={f.address} onChange={set('address')} maxLength={250} placeholder={t('Door no, street, area')} /></label>
            <label>{t('City / Village')}<input value={f.city} onChange={set('city')} maxLength={80} /></label>
            <label>{t('Pincode')}<input value={f.pincode} onChange={set('pincode', (v) => digits(v, 6))} inputMode="numeric" pattern="\d{6}" title={t('6 digits')} /></label>
          </div>
        </Section>

        <Section id="kyc" open={sec === 'kyc'}>
          <div className="form cust-grid">
            <label>{t('ID proof')}
              <select value={f.idProofType} onChange={set('idProofType')}><option value="">—</option>{OPTS.idProofs.map((g) => <option key={g} value={g}>{t(g)}</option>)}</select>
            </label>
            <label>{t('ID proof number')}<input value={f.idProofNo} onChange={set('idProofNo', (v) => (f.idProofType === 'Aadhaar' ? digits(v, 12) : v.toUpperCase()))} maxLength={30} placeholder={idHint} inputMode={f.idProofType === 'Aadhaar' ? 'numeric' : 'text'} /></label>
            <label>{t('Nominee name')}<input value={f.nomineeName} onChange={set('nomineeName')} maxLength={100} /></label>
            <label>{t('Nominee relation')}
              <select value={f.nomineeRelation} onChange={set('nomineeRelation')}><option value="">—</option>{NOMINEE_REL.map((g) => <option key={g} value={g}>{t(g)}</option>)}</select>
            </label>
            <label className="span3">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={250} /></label>
            {!isNew && <label className="check-row"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} /> {t('Active customer')}</label>}
          </div>
        </Section>

          <div className="tab-nav">
            <button type="button" className="btn step-btn prev" disabled={idx <= 0} onClick={() => setSec(SECTIONS[idx - 1])}>
              <Icon name="chevL" size={16} /> {t('Previous')}</button>
            <span className="step-dots" aria-label={t('Step {n} of {total}', { n: idx + 1, total: SECTIONS.length })}>
              {SECTIONS.map((x, i) => <i key={x} className={i === idx ? 'on' : i < idx ? 'past' : ''} />)}
              <em>{t('Step {n} of {total}', { n: idx + 1, total: SECTIONS.length })}</em>
            </span>
            <button type="button" className="btn step-btn next" disabled={idx >= SECTIONS.length - 1} onClick={() => setSec(SECTIONS[idx + 1])}>
              {t('Next')} <Icon name="chevR" size={16} /></button>
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        <div className="form-actions sticky">
          <span className="muted-cell">{t('* required')}</span>
          <button type="button" className="btn ghost-2" onClick={() => nav(-1)} disabled={busy}>{t('Cancel')}</button>
          {isNew && <button type="button" className="btn ghost-2" disabled={busy}
                            onClick={(e) => { const form = e.currentTarget.form; if (form.reportValidity()) save(null, false, true); }}>{t('Save & New')}</button>}
          <button className="btn" disabled={busy}>{busy ? t('Saving…') : isNew ? t('Register Customer') : t('Save Changes')}</button>
        </div>
      </form>
      {view !== null && f.documents[view] && <ImageView src={f.documents[view]} title={t('ID proof photo {n}', { n: view + 1 })} onClose={() => setView(null)} />}
    </>
  );
}
