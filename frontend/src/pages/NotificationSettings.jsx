import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';
import ArticlePick from '../components/ArticlePick.jsx';
import { notifyChanged } from '../components/NotificationBell.jsx';

const today = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const BLANK = () => ({ id: null, type: 'General', title: '', message: '', startDate: today(), endDate: today(), reminderDate: '', isActive: true });

// Where a notification stands today
export function stateOf(x, d = today()) {
  if (!x.isActive) return 'Inactive';
  if (d > x.endDate) return 'Expired';
  if (d >= x.startDate) return 'Running';
  if (x.reminderDate && d >= x.reminderDate) return 'Reminding';
  return 'Upcoming';
}
const STATE_CLS = { Running: 'ok', Reminding: 'warn', Upcoming: 'info', Expired: 'off', Inactive: 'off' };

// Configuration -> Notification: type, start date, end date and reminder date of notices for the staff
export default function NotificationSettings() {
  const t = useT();
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const [show, setShow] = useState('current');
  const [types, setTypes] = useState([]); // type names, for the dropdown
  const editing = f.id != null;
  const canSave = editing ? can('config.notify', 'edit') : can('config.notify', 'add');

  useEffect(() => { api('/notifications').then((d) => { setData(d); setTypes(d.types.map((x) => x.name)); }).catch((e) => setLoadErr(e.message)); }, []);
  // after Add / Edit / Delete in the dropdown: notices may carry a renamed type, so reload them too
  const typesChanged = (list) => { setTypes(list); api('/notifications').then(setData).catch(() => {}); notifyChanged(); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!types.includes(f.type)) return setError(t('Choose the type from the list'));
    if (!f.title.trim()) return setError(t('Enter the title'));
    if (!f.startDate || !f.endDate) return setError(t('Enter the start date and end date'));
    if (f.endDate < f.startDate) return setError(t('End date cannot be before the start date'));
    if (f.reminderDate && f.reminderDate > f.endDate) return setError(t('Reminder date cannot be after the end date'));
    setBusy(true);
    try {
      const body = { type: f.type, title: f.title, message: f.message, startDate: f.startDate, endDate: f.endDate, reminderDate: f.reminderDate || null, isActive: f.isActive };
      setData(await api(editing ? `/notifications/${f.id}` : '/notifications', { method: editing ? 'PUT' : 'POST', body }));
      toast(t(editing ? 'Notification updated' : 'Notification added'));
      setF(BLANK());
      notifyChanged();
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };
  const edit = (x) => {
    setError('');
    setF({ ...x, message: x.message || '', reminderDate: x.reminderDate || '', isActive: !!x.isActive });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (x) => {
    if (!window.confirm(t('Delete the notification “{t}”?', { t: x.title }))) return;
    try {
      setData(await api(`/notifications/${x.id}`, { method: 'DELETE' }));
      if (f.id === x.id) setF(BLANK());
      toast(t('Notification deleted'));
      notifyChanged();
    } catch (er) { toast(t(er.message), 'error'); }
  };

  const d = data?.today || today();
  const rows = (data?.notifications || []).filter((x) => show === 'all' || !['Expired', 'Inactive'].includes(stateOf(x, d)));
  const SHOW = [['current', 'Current & upcoming'], ['all', 'All']];

  return (
    <>
      <PageHeader title={t('Notification')} icon="bell" subtitle={t('Notices for the staff. They show under the bell in the top bar from the reminder date until the end date.')} />

      {(can('config.notify', 'add') || editing) && (
        <form className="panel ir-form ln-form" onSubmit={save}>
          <div className="loan-sec-bar">
            <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name={editing ? 'edit' : 'plus'} size={16} /></span>
              <span>{editing ? t('Edit notification') : t('Add notification')}</span></h3>
          </div>
          <div className="form ln-grid nt-grid">
            <label>{t('Type *')}
              <ArticlePick kind="notify" path="/notifications/type-names" perm="config.notify" value={f.type} required
                onChange={(v) => setF((x) => ({ ...x, type: v }))} articles={types} setArticles={typesChanged}
                placeholder={t('Choose…')} label={t('Type')} />
            </label>
            <label>{t('Start date *')}<input type="date" value={f.startDate} onChange={(e) => { const v = e.target.value; setF({ ...f, startDate: v, endDate: f.endDate < v ? v : f.endDate }); }} required /></label>
            <label>{t('End date *')}<input type="date" value={f.endDate} min={f.startDate} onChange={set('endDate')} required /></label>
            <label title={t('The bell starts showing it on this date (leave empty to start on the start date)')}>{t('Reminder date')}
              <input type="date" value={f.reminderDate} max={f.endDate} onChange={set('reminderDate')} /></label>
            <label>{t('Status')}
              <select value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
                <option value="1">{t('Active')}</option><option value="0">{t('Inactive')}</option>
              </select>
            </label>
            <label className="nt-title">{t('Title *')}<input value={f.title} onChange={set('title')} maxLength={150} required placeholder={t('e.g. Shop closed for Pongal')} /></label>
            <label className="nt-msg">{t('Message')}<input value={f.message} onChange={set('message')} maxLength={1000} placeholder={t('Details (optional)')} /></label>
            <div className="ln-actions">
              {editing && <button type="button" className="btn ghost-2" onClick={() => { setF(BLANK()); setError(''); }} disabled={busy}>{t('Cancel')}</button>}
              {canSave && <button className="btn" disabled={busy}><Icon name="check" size={16} /> {busy ? t('Saving…') : editing ? t('Update') : t('Add')}</button>}
            </div>
            <p className="hint span-all">
              {t('Shows under the bell')}: <b>{dmy(f.reminderDate && f.reminderDate < f.startDate ? f.reminderDate : f.startDate)}</b> → <b>{dmy(f.endDate)}</b>
              {f.reminderDate && f.reminderDate < f.startDate && <span className="muted-cell"> · {t('reminder before it starts on {d}', { d: dmy(f.startDate) })}</span>}
            </p>
          </div>
          {error && <div className="error">{error}</div>}
        </form>
      )}


      <div className="panel">
        <div className="loan-sec-bar">
          <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="list" size={16} /></span><span>{t('Notifications')}</span></h3>
          <div className="seg">{SHOW.map(([k, l]) => <button type="button" key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{t(l)}</button>)}</div>
        </div>
        {loadErr && <p className="error">{t(loadErr)}</p>}
        <div className="table-wrap">
          <table className="grid ic-table">
            <thead><tr><th>{t('Type')}</th><th>{t('Title')}</th><th>{t('Start date')}</th><th>{t('End date')}</th><th>{t('Reminder date')}</th><th>{t('Status')}</th><th /></tr></thead>
            <tbody>
              {rows.map((x) => {
                const st = stateOf(x, d);
                return (
                  <tr key={x.id} className={`${st === 'Expired' || st === 'Inactive' ? 'ir-off' : ''}${f.id === x.id ? ' ir-on' : ''}`}>
                    <td><span className={`nt-type t-${x.type.replace(/\s/g, '')}`}>{t(x.type)}</span></td>
                    <td><b>{x.title}</b>{x.message && <small className="nt-sub">{x.message}</small>}</td>
                    <td className="nowrap">{dmy(x.startDate)}</td>
                    <td className="nowrap">{dmy(x.endDate)}</td>
                    <td className="nowrap">{x.reminderDate ? dmy(x.reminderDate) : '—'}</td>
                    <td><span className={`badge ${STATE_CLS[st]}`}>{t(st)}</span></td>
                    <td className="ir-acts">
                      {can('config.notify', 'edit') && <button type="button" className="btn sm" onClick={() => edit(x)}>{t('Edit')}</button>}
                      {can('config.notify', 'delete') && <button type="button" className="btn sm danger" onClick={() => remove(x)} aria-label={t('Delete')} title={t('Delete')}><Icon name="trash" size={14} /></button>}
                    </td>
                  </tr>
                );
              })}
              {data && !rows.length && <tr><td colSpan={7} className="empty-row">{t(show === 'all' ? 'No notifications yet.' : 'No current or upcoming notifications.')}</td></tr>}
              {!data && !loadErr && <tr><td colSpan={7} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
