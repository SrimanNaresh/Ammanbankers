import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useBrand } from '../brand.js';
import { MENU } from '../menus.js';
import { api } from '../api.js';
import { toast } from '../toast.js';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';

function ChangePassword({ onClose }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    if (f.newPassword !== f.confirm) return setErr('New passwords do not match');
    setBusy(true); setErr('');
    try {
      await api('/auth/change-password', { method: 'POST', body: f });
      toast('Password changed'); onClose();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Change password" onClose={onClose} width={420}
      footer={<><button className="btn ghost-2" onClick={onClose}>Cancel</button><button className="btn" form="cp" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></>}>
      <form id="cp" className="form" onSubmit={save}>
        <label>Current password<input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} required /></label>
        <label>New password<input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} minLength={6} required /></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></label>
        {err && <div className="error">{err}</div>}
      </form>
    </Modal>
  );
}

function Toasts() {
  const [list, setList] = useState([]);
  useEffect(() => {
    const on = (e) => {
      const id = Math.random();
      setList((l) => [...l, { id, ...e.detail }]);
      setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 3500);
    };
    window.addEventListener('ab:toast', on);
    return () => window.removeEventListener('ab:toast', on);
  }, []);
  return <div className="toasts top">{list.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>)}</div>;
}

export default function Layout({ children }) {
  const { user, logout, can } = useAuth();
  const brand = useBrand();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [open, setOpen] = useState(() => MENU.find((m) => m.items?.some((i) => i.to === loc.pathname))?.label || null);
  const [q, setQ] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [userMenu, setUserMenu] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const um = useRef(null);

  useEffect(() => {
    const net = () => setOnline(navigator.onLine);
    const away = (e) => um.current && !um.current.contains(e.target) && setUserMenu(false);
    window.addEventListener('online', net); window.addEventListener('offline', net);
    document.addEventListener('mousedown', away);
    return () => { window.removeEventListener('online', net); window.removeEventListener('offline', net); document.removeEventListener('mousedown', away); };
  }, []);
  useEffect(() => setMobileOpen(false), [loc.pathname]);

  const term = q.trim().toLowerCase();
  const menu = MENU
    .map((m) => ({ ...m, items: m.items?.filter((i) => can(i.key)) }))
    .filter((m) => (m.items ? m.items.length : can(m.key)))
    .map((m) => (term ? { ...m, items: m.items?.filter((i) => i.label.toLowerCase().includes(term) || m.label.toLowerCase().includes(term)) } : m))
    .filter((m) => !term || m.label.toLowerCase().includes(term) || m.items?.length);

  function toggleMenu() {
    if (window.matchMedia('(max-width: 900px)').matches) setMobileOpen(!mobileOpen);
    else setCollapsed(!collapsed);
  }

  return (
    <div className={`app ${collapsed ? 'collapsed' : ''}`}>
      <header className="topbar">
        <button className="icon-btn" aria-label="Toggle menu" onClick={toggleMenu}><Icon name="menu" size={20} /></button>
        <div className="brand">
          <img src={brand.logo} alt="" width="30" height="30" />
          <strong>{brand.name}</strong>
          <span className="brand-sub">{brand.tagline}</span>
        </div>
        <div className="top-right">
          <span className={`conn ${online ? '' : 'off'}`}><i />{online ? 'Connected' : 'Offline'}</span>
          <div className="user-menu" ref={um}>
            <button className="user-btn" onClick={() => setUserMenu(!userMenu)}>
              <span className="avatar">{(user?.username || 'U')[0].toUpperCase()}</span>
              <span className="uname">{user?.username}</span>
              <Icon name="chevD" size={16} />
            </button>
            {userMenu && (
              <div className="dropdown">
                <div className="dd-head"><strong>{user?.name}</strong><small>{user?.role}</small></div>
                <button className="neutral" onClick={() => { setUserMenu(false); setPwOpen(true); }}><Icon name="shield" size={16} /> Change password</button>
                <button onClick={logout}><Icon name="logout" size={16} /> Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="menu-search">
          <Icon name="search" size={16} />
          <input placeholder="Search menu..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <nav>
          {menu.map((m) => {
            const isOpen = term ? true : open === m.label;
            const groupActive = m.items?.some((i) => i.to === loc.pathname);
            return (
              <div key={m.label}>
                {m.to ? (
                  <NavLink to={m.to} end className="nav-item" title={m.label}>
                    <Icon name={m.icon} size={20} /><span>{m.label}</span><Icon name="chevR" size={16} className="chev" />
                  </NavLink>
                ) : (
                  <button className={`nav-item ${isOpen ? 'expanded' : ''} ${groupActive ? 'group-active' : ''}`} title={m.label}
                          onClick={() => { if (collapsed) setCollapsed(false); setOpen(isOpen ? null : m.label); }}>
                    <Icon name={m.icon} size={20} /><span>{m.label}</span><Icon name="chevR" size={16} className="chev" />
                  </button>
                )}
                {m.items && isOpen && (
                  <div className="sub">
                    {m.items.map((i) => (i.to
                      ? <NavLink key={i.key} to={i.to} end className="sub-item live">{i.label}</NavLink>
                      : <span key={i.key} className="sub-item soon" title="Coming soon">{i.label}</span>))}
                  </div>
                )}
              </div>
            );
          })}
          {menu.length === 0 && <div className="no-match">No menu matches “{q}”</div>}
        </nav>
      </aside>
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}

      <main className="content">{children}</main>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
      <Toasts />
    </div>
  );
}
