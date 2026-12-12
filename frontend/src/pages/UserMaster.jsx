import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useT } from '../i18n.jsx';

const blank = { username: '', fullName: '', role: 'Staff', password: '', confirm: '', isActive: true };
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null);

function UserForm({ initial, roles, onClose, onSaved, self }) {
  const isNew = !initial.id;
  const [f, setF] = useState({ ...blank, ...initial, password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const t = useT();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    if ((isNew || f.password) && f.password !== f.confirm) return setErr(t('Passwords do not match'));
    setBusy(true); setErr('');
    try {
      const body = { username: f.username.trim(), fullName: f.fullName, role: f.role, isActive: f.isActive, password: f.password || undefined };
      if (isNew) await api('/users', { method: 'POST', body });
      else await api(`/users/${f.id}`, { method: 'PUT', body });
      toast(isNew ? t('User {name} created', { name: body.username }) : t('User updated'));
      onSaved();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }

  return (
    <Modal title={isNew ? t('Add user') : t('Edit {name}', { name: initial.username })} onClose={onClose}
      footer={<><button className="btn ghost-2" onClick={onClose}>{t('Cancel')}</button><button className="btn" form="uf" disabled={busy}>{busy ? t('Saving…') : t('Save')}</button></>}>
      <form id="uf" className="form two" onSubmit={save}>
        <label>{t('Username')}<input value={f.username} onChange={set('username')} disabled={!isNew} required autoFocus={isNew} autoComplete="off" placeholder={t('e.g. ravi')} /></label>
        <label>{t('Full name')}<input value={f.fullName} onChange={set('fullName')} required autoFocus={!isNew} placeholder={t('e.g. Ravi Kumar')} /></label>
        <label>{t('Role')}
          <select value={f.role} onChange={set('role')} disabled={self}>
            {roles.map((r) => <option key={r} value={r}>{t(r)}</option>)}
          </select>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={f.isActive} onChange={set('isActive')} disabled={self} /> {t('Active (can sign in)')}
        </label>
        <label>{isNew ? t('Password') : t('New password')}
          <input type="password" value={f.password} onChange={set('password')} autoComplete="new-password"
                 required={isNew} minLength={6} placeholder={isNew ? t('At least 6 characters') : t('Leave blank to keep')} />
        </label>
        <label>{t('Confirm password')}
          <input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" required={isNew || !!f.password} />
        </label>
        {f.role === 'Admin' && <p className="hint span2">{t('Admins can open every screen. For other roles, choose screens in Menu Access.')}</p>}
        {self && <p className="hint span2">{t('You cannot change your own role or deactivate yourself.')}</p>}
        {err && <div className="error span2">{err}</div>}
      </form>
    </Modal>
  );
}

export default function UserMaster() {
  const { can, user: me } = useAuth();
  const t = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [editing, setEditing] = useState(null);

  const load = () => api('/users').then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const users = useMemo(() => (data?.users || []).filter((u) =>
    (status === 'all' || (status === 'active' ? u.isActive : !u.isActive))
    && (u.username + ' ' + u.fullName + ' ' + u.role).toLowerCase().includes(q.trim().toLowerCase())), [data, q, status]);
  const all = data?.users || [];

  return (
    <>
      <PageHeader title={t('User Master')} icon="userCog" subtitle={t('Create login accounts, set roles and reset passwords.')}>
        {can('config.users', 'add') && <button className="btn light" onClick={() => setEditing({})}><Icon name="userPlus" size={16} /> {t('Add User')}</button>}
      </PageHeader>

      <div className="stats three">
        <div className="stat blue"><div><span>{t('Total Users')}</span><strong>{data ? all.length : '…'}</strong></div><div className="stat-ic"><Icon name="users" /></div></div>
        <div className="stat green"><div><span>{t('Active')}</span><strong>{data ? all.filter((u) => u.isActive).length : '…'}</strong></div><div className="stat-ic"><Icon name="check" /></div></div>
        <div className="stat amber"><div><span>{t('Admins')}</span><strong>{data ? all.filter((u) => u.role === 'Admin').length : '…'}</strong></div><div className="stat-ic"><Icon name="shield" /></div></div>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="qa-search grow"><Icon name="search" size={16} /><input placeholder={t('Search by username, name or role...')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="seg">
            {['all', 'active', 'inactive'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{t(s[0].toUpperCase() + s.slice(1))}</button>)}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="table-wrap">
          <table className="grid">
            <thead><tr><th>{t('Username')}</th><th>{t('Full Name')}</th><th>{t('Role')}</th><th>{t('Status')}</th><th>{t('Last Login')}</th><th className="r">{t('Actions')}</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><span className="cell-user"><span className="avatar sm">{u.username[0].toUpperCase()}</span>{u.username}{u.id === me?.id && <em className="you">{t('you')}</em>}</span></td>
                  <td>{u.fullName}</td>
                  <td><span className={`pill role-${u.role.toLowerCase()}`}>{t(u.role)}</span></td>
                  <td><span className={`pill ${u.isActive ? 'open' : 'closed'}`}>{t(u.isActive ? 'Active' : 'Inactive')}</span></td>
                  <td className="muted-cell">{when(u.lastLoginAt) || t('Never')}</td>
                  <td className="r actions">
                    {can('config.access') && u.role !== 'Admin' && <Link className="btn sm ghost-2" to={`/config/menu-access?user=${u.id}`}>{t('Access')}</Link>}
                    {can('config.users', 'edit') && <button className="btn sm" onClick={() => setEditing(u)}>{t('Edit')}</button>}
                  </td>
                </tr>
              ))}
              {data && users.length === 0 && <tr><td colSpan={6} className="empty-row">{t('No users match.')}</td></tr>}
              {!data && !error && <tr><td colSpan={6} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <UserForm initial={editing} roles={data?.roles || ['Admin', 'Manager', 'Staff']} self={editing.id === me?.id}
                            onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}
