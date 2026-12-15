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
  email: '', website: '', gstin: '', licenseNo: '', logo: '', whatsappNo: '', whatsappOwner: 'Shop' };
// wa.me needs the country code: a 10-digit Indian mobile gets 91 in front
const waNumber = (v) => { const n = String(v || '').replace(/\D/g, ''); return n.length === 10 ? `91${n}` : n; };

const toLogo = (file) => resizeImage(file, 256, 'image/png');

// Link WhatsApp by scanning a QR code, then send a test or today's notifications
function WhatsAppLink({ number, editable }) {
  const t = useT();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState('');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState(null);
  const load = () => api('/whatsapp/status').then(setSt).catch(() => setSt({ state: 'disconnected' }));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!to && number) setTo(number); }, [number]); // eslint-disable-line react-hooks/exhaustive-deps
  // while the QR is up (or it is connecting) check every 2 seconds
  useEffect(() => {
    if (!st || !['qr', 'connecting'].includes(st.state)) return undefined;
    const tm = setInterval(load, 2000);
    return () => clearInterval(tm);
  }, [st?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (key, path, body) => {
    setBusy(key); setMsg(null);
    try { return await api(path, { method: 'POST', body }); } catch (x) { setMsg({ err: true, text: t(x.message) }); return null; } finally { setBusy(''); }
  };
  const connect = async () => { const r = await run('connect', '/whatsapp/connect'); if (r) setSt(r); };
  const logout = async () => { if (!window.confirm(t('Disconnect WhatsApp from this app?'))) return; const r = await run('logout', '/whatsapp/logout'); if (r) setSt(r); };
  const test = async () => {
    const r = await run('test', '/whatsapp/test', { to });
    if (r) { setMsg({ text: t('Test message sent to {n}', { n: r.to }) }); toast(t('Test message sent to {n}', { n: r.to })); }
  };
  const sendDue = async () => {
    const r = await run('due', '/whatsapp/send-due');
    if (!r) return;
    if (r.skipped) setMsg({ err: true, text: t(r.skipped) });
    else setMsg({ text: r.sent.length ? t('{n} notifications sent to {to}', { n: r.sent.filter((x) => x.status === 'Sent').length, to: r.to }) : t('Nothing more to send today: every due notification was already sent.') });
  };
  if (!st) return <div className="wa-status"><span>{t('Loading…')}</span></div>;
  const on = st.state === 'connected';
  return (
    <>
      <div className={`wa-status${on ? ' on' : ''}`}>
        <span>{on ? <>{t('WhatsApp is connected')}{st.me ? <b> · +{st.me}</b> : null}. {t('Notifications are sent every day at 11 AM to the number above.')}</>
          : st.state === 'qr' ? t('Open WhatsApp on the phone → Linked devices → Link a device, and scan this code.')
          : st.state === 'connecting' ? t('Connecting…')
          : st.error ? t(st.error) : t('WhatsApp is not connected yet. Connect it once with the shop phone to send notifications directly.')}</span>
        {editable && (on
          ? <button type="button" className="btn ghost-2" onClick={logout} disabled={!!busy}>{t('Disconnect')}</button>
          : st.state !== 'qr' && <button type="button" className="btn" onClick={connect} disabled={!!busy || st.state === 'connecting'}>
              <Icon name="whatsapp" size={16} /> {busy === 'connect' || st.state === 'connecting' ? t('Connecting…') : t('Connect WhatsApp')}</button>)}
      </div>
      {st.state === 'qr' && st.qr && <div className="wa-qr"><img src={st.qr} alt={t('WhatsApp QR code')} /><small>{t('The code changes every few seconds; this page updates by itself.')}</small></div>}
      {on && editable && (
        <div className="wa-test">
          <label>{t('Send a test to')}<input value={to} onChange={(e) => setTo(e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 20))} inputMode="tel" placeholder="9843998950" /></label>
          <button type="button" className="btn" onClick={test} disabled={!!busy || !to}><Icon name="whatsapp" size={16} /> {busy === 'test' ? t('Sending…') : t('Send test')}</button>
          <button type="button" className="btn ghost-2" onClick={sendDue} disabled={!!busy}><Icon name="bell" size={16} /> {busy === 'due' ? t('Sending…') : t('Send today\'s notifications now')}</button>
        </div>
      )}
      {msg && <p className={msg.err ? 'error' : 'hint wa-ok'}>{msg.text}</p>}
    </>
  );
}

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
      if (!v.whatsappOwner) v.whatsappOwner = 'Shop';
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

        <div className="panel wa-panel">
          <div className="wa-head">
            <span className="wa-ic"><Icon name="whatsapp" size={22} /></span>
            <div><h3>WhatsApp</h3><small>{t('Number used to send messages and receipts to customers')}</small></div>
          </div>
          <fieldset className="wa-grid" disabled={!editable}>
            <div className="field">
              <span className="field-label">{t('Number belongs to')}</span>
              <div className="seg wa-seg">
                {[['Shop', 'Shop'], ['Owner', 'Owner']].map(([k, l]) => (
                  <button type="button" key={k} className={f.whatsappOwner === k ? 'on' : ''} onClick={() => setF({ ...f, whatsappOwner: k })}>{t(l)}</button>
                ))}
              </div>
            </div>
            <label>{t(f.whatsappOwner === 'Owner' ? 'Owner WhatsApp Number' : 'Shop WhatsApp Number')}
              <input value={f.whatsappNo} onChange={(e) => setF({ ...f, whatsappNo: e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 20) })}
                     inputMode="tel" maxLength={20} placeholder={f.mobile || '9876543210'} />
              <small className="muted-cell">{t('10-digit mobile, or with country code')}</small>
            </label>
          </fieldset>
          <WhatsAppLink number={f.whatsappNo} editable={editable} />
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
