import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useBrand } from '../brand.js';
import { MENU } from '../menus.js';
import { api } from '../api.js';
import { toast } from '../toast.js';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import MobileMenu from './MobileMenu.jsx';
import { LangToggle, useT } from '../i18n.jsx';
import NotificationBell from './NotificationBell.jsx';

function ChangePassword({ onClose }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const t = useT();
  async function save(e) {
    e.preventDefault();
    if (f.newPassword !== f.confirm) return setErr(t('New passwords do not match'));
    setBusy(true); setErr('');
    try {
      await api('/auth/change-password', { method: 'POST', body: f });
      toast(t('Password changed')); onClose();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={t('Change password')} onClose={onClose} width={420}
      footer={<><button className="btn ghost-2" onClick={onClose}>{t('Cancel')}</button><button className="btn" form="cp" disabled={busy}>{busy ? t('Saving…') : t('Change password')}</button></>}>
      <form id="cp" className="form" onSubmit={save}>
        <label>{t('Current password')}<input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} required /></label>
        <label>{t('New password')}<input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} minLength={6} required /></label>
        <label>{t('Confirm new password')}<input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></label>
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
  const t = useT();
  const loc = useLocation();
  const [pos, setPos] = useState(() => (localStorage.getItem('ab_menu_pos') === 'top' ? 'top' : 'left'));
  const [drop, setDrop] = useState(null);
  const tn = useRef(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [open, setOpen] = useState(() => MENU.find((m) => m.items?.some((i) => i.to === loc.pathname))?.label || null);
  const [q, setQ] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [userMenu, setUserMenu] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const um = useRef(null);

  useEffect(() => {
    const net = () => setOnline(navigator.onLine);
    const away = (e) => {
      if (um.current && !um.current.contains(e.target)) setUserMenu(false);
      if (tn.current && !tn.current.contains(e.target)) setDrop(null);
    };
    const esc = (e) => e.key === 'Escape' && setDrop(null);
    document.addEventListener('keydown', esc);
    window.addEventListener('online', net); window.addEventListener('offline', net);
    document.addEventListener('mousedown', away);
    return () => { window.removeEventListener('online', net); window.removeEventListener('offline', net); document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, []);
  useEffect(() => { setMobileOpen(false); setDrop(null); }, [loc.pathname]);

  const term = q.trim().toLowerCase();
  const allowed = MENU
    .map((m) => ({ ...m, text: t(m.label), items: m.items?.filter((i) => can(i.key)).map((i) => ({ ...i, text: t(i.label) })) }))
    .filter((m) => (m.items ? m.items.length : can(m.key)));
  const menu = allowed
    .map((m) => (term ? { ...m, items: m.items?.filter((i) => i.text.toLowerCase().includes(term) || m.text.toLowerCase().includes(term)) } : m))
    .filter((m) => !term || m.text.toLowerCase().includes(term) || m.items?.length);

  function toggleMenu() {
    if (window.matchMedia('(max-width: 900px)').matches) setMobileOpen(!mobileOpen);
    else {
      const next = pos === 'left' ? 'top' : 'left';
      localStorage.setItem('ab_menu_pos', next);
      setPos(next); setDrop(null);
    }
  }

  return (
    <div className={`app menu-${pos}`}>
      <header className="topbar">
        <button className="icon-btn" aria-label={t('Toggle menu')} title={t(pos === 'left' ? 'Move menu to top' : 'Move menu to left')} onClick={toggleMenu}><Icon name="menu" size={20} /></button>
        <div className="brand">
          <img src={brand.logo} alt="" width="30" height="30" />
          <strong>{brand.name}</strong>
          <span className="brand-sub">{brand.tagline}</span>
        </div>
        <div className="top-right">
          <span className={`conn ${online ? '' : 'off'}`}><i />{online ? t('Connected') : t('Offline')}</span>
          <LangToggle />
          <NotificationBell />
          <div className="user-menu" ref={um}>
            <button className="user-btn" onClick={() => setUserMenu(!userMenu)}>
              <span className="avatar">{(user?.username || 'U')[0].toUpperCase()}</span>
              <span className="uname">{user?.username}</span>
              <Icon name="chevD" size={16} />
            </button>
            {userMenu && (
              <div className="dropdown">
                <div className="dd-head"><strong>{user?.name}</strong><small>{user?.role}</small></div>
                <button className="neutral" onClick={() => { setUserMenu(false); setPwOpen(true); }}><Icon name="shield" size={16} /> {t('Change password')}</button>
                <button onClick={logout}><Icon name="logout" size={16} /> {t('Sign out')}</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="menu-search">
          <Icon name="search" size={16} />
          <input placeholder={t('Search menu...')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <nav>
          {menu.map((m) => {
            const isOpen = term ? true : open === m.label;
            const groupActive = m.items?.some((i) => i.to === loc.pathname);
            return (
              <div key={m.label}>
                {m.to ? (
                  <NavLink to={m.to} end className="nav-item" title={m.text}>
                    <Icon name={m.icon} size={20} /><span>{m.text}</span><Icon name="chevR" size={16} className="chev" />
                  </NavLink>
                ) : (
                  <button className={`nav-item ${isOpen ? 'expanded' : ''} ${groupActive ? 'group-active' : ''}`} title={m.text}
                          onClick={() => setOpen(isOpen ? null : m.label)}>
                    <Icon name={m.icon} size={20} /><span>{m.text}</span><Icon name="chevR" size={16} className="chev" />
                  </button>
                )}
                {m.items && isOpen && (
                  <div className="sub">
                    {m.items.map((i) => (i.to
                      ? <NavLink key={i.key} to={i.to} end className="sub-item live">{i.text}</NavLink>
                      : <span key={i.key} className="sub-item soon" title={t('Coming soon')}>{i.text}</span>))}
                  </div>
                )}
              </div>
            );
          })}
          {menu.length === 0 && <div className="no-match">{t('No menu matches “{q}”', { q })}</div>}
        </nav>
      </aside>
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}

      {pos === 'top' && (
        <nav className="topnav" ref={tn}>
          {menu.map((m) => {
            const groupActive = m.items?.some((i) => i.to === loc.pathname);
            return m.to ? (
              <NavLink key={m.label} to={m.to} end className="tn-item"><Icon name={m.icon} size={18} /><span>{m.text}</span></NavLink>
            ) : (
              <div key={m.label} className="tn-group">
                <button className={`tn-item ${drop === m.label ? 'expanded' : ''} ${groupActive ? 'active' : ''}`}
                        aria-expanded={drop === m.label} onClick={() => setDrop(drop === m.label ? null : m.label)}>
                  <Icon name={m.icon} size={18} /><span>{m.text}</span><Icon name="chevD" size={14} className="chev" />
                </button>
                {drop === m.label && (
                  <div className="tn-drop">
                    {m.items.map((i) => (i.to
                      ? <NavLink key={i.key} to={i.to} end className="sub-item live">{i.text}</NavLink>
                      : <span key={i.key} className="sub-item soon" title={t('Coming soon')}>{i.text}</span>))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      )}

      <main className="content">{children}</main>
      <MobileMenu menu={allowed} userName={user?.name || user?.username} />
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
      <Toasts />
    </div>
  );
}
