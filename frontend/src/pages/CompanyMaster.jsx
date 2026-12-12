import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { refreshBrand } from '../brand.js';
import { toast } from '../toast.js';
import { resizeImage } from '../image.js';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useT } from '../i18n.jsx';

const EMPTY = { companyName: '', tagline: '', address: '', city: '', state: 'Tamil Nadu', pincode: '', phone: '', mobile: '',
  email: '', website: '', gstin: '', licenseNo: '', logo: '' };

const toLogo = (file) => resizeImage(file, 256, 'image/png');

export default function CompanyMaster() {
  const { can } = useAuth();
  const t = useT();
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
    if (file.size > 5 * 1024 * 1024) return setError(t('Logo file is too large (max 5 MB)'));
    try { setF({ ...f, logo: await toLogo(file) }); setError(''); } catch (x) { setError(x.message); }
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/company', { method: 'PUT', body: f });
      setSaved(JSON.stringify(f)); setUpdatedAt(new Date().toISOString());
      refreshBrand();
      toast(t('Company details saved'));
    } catch (x) { setError(x.message); } finally { setBusy(false); }
  }

  if (!f) return (<><PageHeader title={t('Company Master')} icon="building" /><div className="panel"><p className="panel-note">{error || t('Loading…')}</p></div></>);

  return (
    <>
      <PageHeader title={t('Company Master')} icon="building" subtitle={t('Branding and contact details used on the app, receipts and reports.')} />
      <form className="company" onSubmit={save}>
        <div className="panel">
          <h3 className="sec">{t('Branding')}</h3>
          <div className="brand-row">
            <div className="logo-box">
              {f.logo ? <img src={f.logo} alt="Company logo" /> : <Icon name="building" size={36} />}
            </div>
            <div className="logo-actions">
              <strong>{t('Logo')}</strong>
              <small className="muted-cell">{t('PNG, JPG, WEBP or SVG. Shown in the top bar.')}</small>
              {editable && (
                <div className="row-btns">
                  <button type="button" className="btn sm" onClick={() => fileRef.current.click()}>{f.logo ? t('Change') : t('Upload')}</button>
                  {f.logo && <button type="button" className="btn sm ghost-2" onClick={() => setF({ ...f, logo: '' })}>{t('Remove')}</button>}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={onLogo} />
            </div>
          </div>
          <fieldset className="form two" disabled={!editable}>
            <label>{t('Company name *')}<input value={f.companyName} onChange={set('companyName')} required maxLength={150} placeholder="Amman Bankers" /></label>
            <label>{t('Tagline')}<input value={f.tagline} onChange={set('tagline')} maxLength={150} placeholder="Jewel Loans · Collections" /></label>
          </fieldset>
        </div>

        <div className="panel">
          <h3 className="sec">{t('Address & Contact')}</h3>
          <fieldset className="form three" disabled={!editable}>
            <label className="span3">{t('Address')}<textarea rows={2} value={f.address} onChange={set('address')} maxLength={300} placeholder={t('Door no, street, area')} /></label>
            <label>{t('City')}<input value={f.city} onChange={set('city')} maxLength={80} /></label>
            <label>{t('State')}<input value={f.state} onChange={set('state')} maxLength={80} /></label>
            <label>{t('Pincode')}<input value={f.pincode} onChange={set('pincode')} inputMode="numeric" pattern="\d{6}" maxLength={6} title={t('6 digits')} /></label>
            <label>{t('Phone')}<input value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} /></label>
            <label>{t('Mobile')}<input value={f.mobile} onChange={set('mobile')} inputMode="tel" maxLength={20} /></label>
            <label>{t('Email')}<input type="email" value={f.email} onChange={set('email')} maxLength={120} /></label>
            <label className="span3">{t('Website')}<input value={f.website} onChange={set('website')} maxLength={120} placeholder="https://" /></label>
          </fieldset>
        </div>

        <div className="panel">
          <h3 className="sec">{t('Statutory')}</h3>
          <fieldset className="form two" disabled={!editable}>
            <label>GSTIN<input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder={t('15 characters')} /></label>
            <label>{t('Pawnbroker licence no')}<input value={f.licenseNo} onChange={set('licenseNo')} maxLength={50} /></label>
          </fieldset>
        </div>

        {error && <div className="error">{error}</div>}
        {editable && (
          <div className="form-actions sticky">
            <span className="muted-cell">{dirty ? t('Unsaved changes') : updatedAt ? t('Last saved {when}', { when: new Date(updatedAt).toLocaleString('en-IN') }) : t('Not saved yet')}</span>
            <button type="button" className="btn ghost-2" disabled={!dirty || busy} onClick={() => setF(JSON.parse(saved))}>{t('Reset')}</button>
            <button className="btn" disabled={!dirty || busy}>{busy ? t('Saving…') : t('Save Company')}</button>
          </div>
        )}
      </form>
    </>
  );
}
