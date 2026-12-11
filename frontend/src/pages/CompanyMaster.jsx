import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { refreshBrand } from '../brand.js';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const EMPTY = { companyName: '', tagline: '', address: '', city: '', state: 'Tamil Nadu', pincode: '', phone: '', mobile: '',
  email: '', website: '', gstin: '', licenseNo: '', logo: '' };

// Shrinks an uploaded image to at most 256px and returns a data URL
function toLogo(file) {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/svg+xml') {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); return;
    }
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 256 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('That file is not an image'));
    img.src = URL.createObjectURL(file);
  });
}

export default function CompanyMaster() {
  const { can } = useAuth();
  const editable = can('config.company', 'edit');
  const [f, setF] = useState(null);
  const [saved, setSaved] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api('/company').then(({ company }) => {
      const v = { ...EMPTY };
      if (company) Object.keys(EMPTY).forEach((k) => { v[k] = company[k] ?? ''; });
      setF(v); setSaved(JSON.stringify(v)); setUpdatedAt(company?.updatedAt || null);
    }).catch((e) => setError(e.message));
  }, []);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const dirty = f && JSON.stringify(f) !== saved;

  async function onLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError('Logo file is too large (max 5 MB)');
    try { setF({ ...f, logo: await toLogo(file) }); setError(''); } catch (x) { setError(x.message); }
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/company', { method: 'PUT', body: f });
      setSaved(JSON.stringify(f)); setUpdatedAt(new Date().toISOString());
      refreshBrand();
      toast('Company details saved');
    } catch (x) { setError(x.message); } finally { setBusy(false); }
  }

  if (!f) return (<><PageHeader title="Company Master" icon="building" /><div className="panel"><p className="panel-note">{error || 'Loading…'}</p></div></>);

  return (
    <>
      <PageHeader title="Company Master" icon="building" subtitle="Branding and contact details used on the app, receipts and reports." />
      <form className="company" onSubmit={save}>
        <div className="panel">
          <h3 className="sec">Branding</h3>
          <div className="brand-row">
            <div className="logo-box">
              {f.logo ? <img src={f.logo} alt="Company logo" /> : <Icon name="building" size={36} />}
            </div>
            <div className="logo-actions">
              <strong>Logo</strong>
              <small className="muted-cell">PNG, JPG, WEBP or SVG. Shown in the top bar.</small>
              {editable && (
                <div className="row-btns">
                  <button type="button" className="btn sm" onClick={() => fileRef.current.click()}>{f.logo ? 'Change' : 'Upload'}</button>
                  {f.logo && <button type="button" className="btn sm ghost-2" onClick={() => setF({ ...f, logo: '' })}>Remove</button>}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={onLogo} />
            </div>
          </div>
          <fieldset className="form two" disabled={!editable}>
            <label>Company name *<input value={f.companyName} onChange={set('companyName')} required maxLength={150} placeholder="Amman Bankers" /></label>
            <label>Tagline<input value={f.tagline} onChange={set('tagline')} maxLength={150} placeholder="Jewel Loans · Collections" /></label>
          </fieldset>
        </div>

        <div className="panel">
          <h3 className="sec">Address &amp; Contact</h3>
          <fieldset className="form three" disabled={!editable}>
            <label className="span3">Address<textarea rows={2} value={f.address} onChange={set('address')} maxLength={300} placeholder="Door no, street, area" /></label>
            <label>City<input value={f.city} onChange={set('city')} maxLength={80} /></label>
            <label>State<input value={f.state} onChange={set('state')} maxLength={80} /></label>
            <label>Pincode<input value={f.pincode} onChange={set('pincode')} inputMode="numeric" pattern="\d{6}" maxLength={6} title="6 digits" /></label>
            <label>Phone<input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} /></label>
            <label>Mobile<input value={f.mobile} onChange={set('mobile')} inputMode="tel" maxLength={20} /></label>
            <label>Email<input type="email" value={f.email} onChange={set('email')} maxLength={120} /></label>
            <label className="span3">Website<input value={f.website} onChange={set('website')} maxLength={120} placeholder="https://" /></label>
          </fieldset>
        </div>

        <div className="panel">
          <h3 className="sec">Statutory</h3>
          <fieldset className="form two" disabled={!editable}>
            <label>GSTIN<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder="15 characters" /></label>
            <label>Pawnbroker licence no<input value={f.licenseNo} onChange={set('licenseNo')} maxLength={50} /></label>
          </fieldset>
        </div>

        {error && <div className="error">{error}</div>}
        {editable && (
          <div className="form-actions sticky">
            <span className="muted-cell">{dirty ? 'Unsaved changes' : updatedAt ? `Last saved ${new Date(updatedAt).toLocaleString('en-IN')}` : 'Not saved yet'}</span>
            <button type="button" className="btn ghost-2" disabled={!dirty || busy} onClick={() => setF(JSON.parse(saved))}>Reset</button>
            <button className="btn" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save Company'}</button>
          </div>
        )}
      </form>
    </>
  );
}
