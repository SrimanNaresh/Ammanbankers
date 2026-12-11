import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { resizeImage } from '../image.js';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const EMPTY = { customerName: '', relationType: 'S/o', relationName: '', gender: '', dateOfBirth: '', mobile: '', altMobile: '',
  email: '', address: '', city: '', pincode: '', idProofType: 'Aadhaar', idProofNo: '', nomineeName: '', nomineeRelation: '',
  photo: '', remarks: '', isActive: true };
const OPTS = { idProofs: ['Aadhaar', 'PAN', 'Voter ID', 'Driving Licence', 'Ration Card', 'Passport'],
  relations: ['S/o', 'D/o', 'W/o', 'C/o'], genders: ['Male', 'Female', 'Other'] };
const NOMINEE_REL = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', 'Other'];
const digits = (v, n) => v.replace(/\D/g, '').slice(0, n);

export default function CustomerForm() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const { can } = useAuth();
  const [f, setF] = useState(isNew ? EMPTY : null);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const photoRef = useRef(null);
  const firstRef = useRef(null);

  useEffect(() => {
    if (isNew) { setF(EMPTY); setMeta(null); return; }
    api(`/customers/${id}`).then(({ customer: c }) => {
      const v = { ...EMPTY };
      Object.keys(EMPTY).forEach((k) => { v[k] = c[k] ?? EMPTY[k]; });
      v.dateOfBirth = c.dateOfBirth ? c.dateOfBirth.slice(0, 10) : '';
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

  async function save(e, allowDuplicate = false, another = false) {
    e?.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...f, allowDuplicate, dateOfBirth: f.dateOfBirth || null };
      if (isNew) {
        const r = await api('/customers', { method: 'POST', body });
        toast(`Customer ${r.code} registered`);
        if (another) { setF(EMPTY); window.scrollTo(0, 0); firstRef.current?.focus(); } else nav('/customers');
      } else {
        await api(`/customers/${id}`, { method: 'PUT', body });
        toast('Customer updated');
        nav('/customers');
      }
    } catch (x) {
      if (x.message.includes('is already used by') && window.confirm(`${x.message}.\n\nSave anyway?`)) {
        setBusy(false);
        return save(null, true, another);
      }
      setError(x.message);
    } finally { setBusy(false); }
  }

  const title = isNew ? 'Customer Registration' : `Edit Customer ${meta?.code || ''}`;
  if (!f) return (<><PageHeader title={title} icon="userPlus" /><div className="panel"><p className="panel-note">{error || 'Loading…'}</p></div></>);
  const idHint = f.idProofType === 'Aadhaar' ? '12 digits' : f.idProofType === 'PAN' ? 'ABCDE1234F' : '';

  return (
    <>
      <PageHeader title={title} icon="userPlus" subtitle={isNew ? 'Register a new customer with KYC details before issuing a loan.' : `Registered ${new Date(meta.createdAt).toLocaleDateString('en-IN')}${meta.createdByName ? ` by ${meta.createdByName}` : ''}`}>
        {can('customers.list') && <Link className="btn light" to="/customers"><Icon name="users" size={16} /> Customer List</Link>}
      </PageHeader>

      <form className="company" onSubmit={save}>
        <div className="panel">
          <h3 className="sec">Personal details</h3>
          <div className="cust-top">
            <div className="photo-col">
              <div className="photo-box">{f.photo ? <img src={f.photo} alt="Customer" /> : <Icon name="users" size={40} />}</div>
              <div className="row-btns">
                <button type="button" className="btn sm" onClick={() => photoRef.current.click()}>{f.photo ? 'Change photo' : 'Add photo'}</button>
                {f.photo && <button type="button" className="btn sm ghost-2" onClick={() => setF({ ...f, photo: '' })}>Remove</button>}
              </div>
              <input ref={photoRef} type="file" accept="image/*" capture="user" hidden onChange={onPhoto} />
            </div>
            <div className="form three grow">
              <label className="span2">Customer name *<input ref={firstRef} value={f.customerName} onChange={set('customerName')} required maxLength={100} autoFocus={isNew} /></label>
              <label>Gender
                <select value={f.gender} onChange={set('gender')}><option value="">—</option>{OPTS.genders.map((g) => <option key={g}>{g}</option>)}</select>
              </label>
              <label>Relation
                <select value={f.relationType} onChange={set('relationType')}>{OPTS.relations.map((g) => <option key={g}>{g}</option>)}</select>
              </label>
              <label className="span2">Father / Husband name<input value={f.relationName} onChange={set('relationName')} maxLength={100} /></label>
              <label>Date of birth<input type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} max={new Date().toISOString().slice(0, 10)} /></label>
            </div>
          </div>
        </div>

        <div className="panel">
          <h3 className="sec">Contact &amp; Address</h3>
          <div className="form three">
            <label>Mobile *<input value={f.mobile} onChange={set('mobile', (v) => digits(v, 10))} inputMode="numeric" required pattern="[6-9]\d{9}" title="10-digit mobile number" placeholder="10 digits" /></label>
            <label>Alternate mobile<input value={f.altMobile} onChange={set('altMobile', (v) => digits(v, 10))} inputMode="numeric" pattern="\d{10}" title="10 digits" /></label>
            <label>Email<input type="email" value={f.email} onChange={set('email')} maxLength={120} /></label>
            <label className="span3">Address<textarea rows={2} value={f.address} onChange={set('address')} maxLength={250} placeholder="Door no, street, area" /></label>
            <label>City / Village<input value={f.city} onChange={set('city')} maxLength={80} /></label>
            <label>Pincode<input value={f.pincode} onChange={set('pincode', (v) => digits(v, 6))} inputMode="numeric" pattern="\d{6}" title="6 digits" /></label>
          </div>
        </div>

        <div className="panel">
          <h3 className="sec">KYC &amp; Nominee</h3>
          <div className="form three">
            <label>ID proof
              <select value={f.idProofType} onChange={set('idProofType')}><option value="">—</option>{OPTS.idProofs.map((g) => <option key={g}>{g}</option>)}</select>
            </label>
            <label>ID proof number<input value={f.idProofNo} onChange={set('idProofNo', (v) => (f.idProofType === 'Aadhaar' ? digits(v, 12) : v.toUpperCase()))} maxLength={30} placeholder={idHint} inputMode={f.idProofType === 'Aadhaar' ? 'numeric' : 'text'} /></label>
            <span />
            <label>Nominee name<input value={f.nomineeName} onChange={set('nomineeName')} maxLength={100} /></label>
            <label>Nominee relation
              <select value={f.nomineeRelation} onChange={set('nomineeRelation')}><option value="">—</option>{NOMINEE_REL.map((g) => <option key={g}>{g}</option>)}</select>
            </label>
            <span />
            <label className="span3">Remarks<input value={f.remarks} onChange={set('remarks')} maxLength={250} /></label>
            {!isNew && <label className="check-row"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} /> Active customer</label>}
          </div>
        </div>

        {error && <div className="error">{error}</div>}
        <div className="form-actions sticky">
          <span className="muted-cell">* required</span>
          <button type="button" className="btn ghost-2" onClick={() => nav(-1)} disabled={busy}>Cancel</button>
          {isNew && <button type="button" className="btn ghost-2" disabled={busy}
                            onClick={(e) => { const form = e.currentTarget.form; if (form.reportValidity()) save(null, false, true); }}>Save &amp; New</button>}
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Register Customer' : 'Save Changes'}</button>
        </div>
      </form>
    </>
  );
}
