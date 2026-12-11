import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { SCREENS } from '../menus.js';
import { toast } from '../toast.js';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const ACTIONS = ['view', 'add', 'edit', 'delete'];
const GROUPS = [...new Set(SCREENS.map((s) => s.group))];

export default function MenuAccess() {
  const { can } = useAuth();
  const editable = can('config.access', 'edit');
  const [params, setParams] = useSearchParams();
  const [users, setUsers] = useState(null);
  const [q, setQ] = useState('');
  const [access, setAccess] = useState({});
  const [saved, setSaved] = useState('{}');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const selId = Number(params.get('user')) || null;
  const sel = users?.find((u) => u.id === selId);
  const dirty = JSON.stringify(access) !== saved;

  useEffect(() => { api('/users').then((d) => setUsers(d.users)).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!users || selId) return;
    const first = users.find((u) => u.role !== 'Admin') || users[0];
    if (first) setParams({ user: first.id }, { replace: true });
  }, [users, selId, setParams]);
  useEffect(() => {
    if (!selId) return;
    setError('');
    api(`/menu-access/${selId}`).then((d) => { setAccess(d.access); setSaved(JSON.stringify(d.access)); }).catch((e) => setError(e.message));
  }, [selId]);

  const pick = (id) => {
    if (dirty && !window.confirm('You have unsaved changes. Discard them?')) return;
    setParams({ user: id });
  };

  const isAdmin = sel?.role === 'Admin';
  const locked = !editable || isAdmin;
  const get = (k, a) => (isAdmin ? true : !!access[k]?.[a]);

  function toggle(k, a, v) {
    setAccess((cur) => {
      const row = { view: false, add: false, edit: false, delete: false, ...cur[k], [a]: v };
      if (a !== 'view' && v) row.view = true;           // any right implies view
      if (a === 'view' && !v) ACTIONS.forEach((x) => { row[x] = false; });
      const next = { ...cur };
      if (ACTIONS.some((x) => row[x])) next[k] = row; else delete next[k];
      return next;
    });
  }
  const setRow = (k, v) => ACTIONS.forEach((a) => toggle(k, a, v));
  const setGroup = (g, v) => SCREENS.filter((s) => s.group === g).forEach((s) => setRow(s.key, v));
  const setColumn = (a, v) => SCREENS.forEach((s) => toggle(s.key, a, v));
  const colAll = (a) => SCREENS.every((s) => get(s.key, a));
  const granted = useMemo(() => SCREENS.filter((s) => get(s.key, 'view')).length, [access, isAdmin]); // eslint-disable-line

  async function copy() {
    if (!copyFrom) return;
    const d = await api(`/menu-access/${copyFrom}`).catch((e) => { setError(e.message); return null; });
    if (d) { setAccess(d.access); toast('Copied - press Save to apply', 'info'); }
    setCopyFrom('');
  }

  async function save() {
    setBusy(true); setError('');
    try {
      await api(`/menu-access/${selId}`, { method: 'PUT', body: { access } });
      setSaved(JSON.stringify(access));
      toast(`Access saved for ${sel.username}`);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const list = (users || []).filter((u) => (u.username + ' ' + u.fullName).toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <PageHeader title="Menu Access" icon="shield" subtitle="Choose which screens each user can open, and what they can do there." />
      <div className="access">
        <aside className="panel users-pick">
          <h3>Users</h3>
          <div className="qa-search"><Icon name="search" size={16} /><input placeholder="Find user..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="pick-list">
            {list.map((u) => (
              <button key={u.id} className={`pick ${u.id === selId ? 'on' : ''}`} onClick={() => pick(u.id)}>
                <span className="avatar sm">{u.username[0].toUpperCase()}</span>
                <span className="pick-txt"><strong>{u.username}</strong><small>{u.fullName}</small></span>
                <span className={`pill role-${u.role.toLowerCase()}`}>{u.role}</span>
              </button>
            ))}
            {users && list.length === 0 && <p className="panel-note">No users match.</p>}
          </div>
        </aside>

        <div className="panel">
          {sel ? (
            <>
              <div className="access-head">
                <div>
                  <h2>{sel.fullName} <small>({sel.username})</small></h2>
                  <p className="panel-note">{isAdmin ? 'Admin role - full access to every screen.' : `${granted} of ${SCREENS.length} screens granted`}</p>
                </div>
                {!locked && (
                  <div className="access-tools">
                    <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copy access from user">
                      <option value="">Copy from user…</option>
                      {users.filter((u) => u.id !== selId && u.role !== 'Admin').map((u) => <option key={u.id} value={u.id}>{u.username}</option>)}
                    </select>
                    <button className="btn sm ghost-2" onClick={copy} disabled={!copyFrom}>Copy</button>
                  </div>
                )}
              </div>
              {error && <div className="error">{error}</div>}
              <div className="table-wrap">
                <table className="grid access-grid">
                  <thead>
                    <tr>
                      <th>Screen</th>
                      {ACTIONS.map((a) => (
                        <th key={a} className="c">
                          <label className="col-head">
                            <input type="checkbox" disabled={locked} checked={colAll(a)} onChange={(e) => setColumn(a, e.target.checked)} />
                            {a[0].toUpperCase() + a.slice(1)}
                          </label>
                        </th>
                      ))}
                      <th className="c">All</th>
                    </tr>
                  </thead>
                  <tbody>
                    {GROUPS.map((g) => {
                      const rows = SCREENS.filter((s) => s.group === g);
                      const gAll = rows.every((s) => ACTIONS.every((a) => get(s.key, a)));
                      return [
                        <tr key={g} className="group-row">
                          <td>{g}</td><td colSpan={4} />
                          <td className="c"><input type="checkbox" disabled={locked} checked={gAll} onChange={(e) => setGroup(g, e.target.checked)} aria-label={`All ${g}`} /></td>
                        </tr>,
                        ...rows.map((s) => (
                          <tr key={s.key}>
                            <td className="screen">{s.label}{!s.to && s.key !== 'dashboard' && <em className="soon-tag">soon</em>}</td>
                            {ACTIONS.map((a) => (
                              <td key={a} className="c">
                                <input type="checkbox" disabled={locked} checked={get(s.key, a)} onChange={(e) => toggle(s.key, a, e.target.checked)} aria-label={`${s.label} ${a}`} />
                              </td>
                            ))}
                            <td className="c">
                              <input type="checkbox" disabled={locked} checked={ACTIONS.every((a) => get(s.key, a))} onChange={(e) => setRow(s.key, e.target.checked)} aria-label={`${s.label} all`} />
                            </td>
                          </tr>
                        )),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
              {!locked && (
                <div className="form-actions sticky">
                  <span className="muted-cell">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
                  <button className="btn ghost-2" disabled={!dirty || busy} onClick={() => setAccess(JSON.parse(saved))}>Reset</button>
                  <button className="btn" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save Access'}</button>
                </div>
              )}
            </>
          ) : <p className="panel-note">{error || (users ? 'Select a user.' : 'Loading…')}</p>}
        </div>
      </div>
    </>
  );
}
