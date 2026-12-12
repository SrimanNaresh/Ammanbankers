import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useT } from '../i18n.jsx';
import Icon from './Icon.jsx';

// Tile colour per menu group (uses the existing .blue/.teal/... colour classes)
const COLOR = { Dashboard: 'blue', Customers: 'teal', Loans: 'amber', Collections: 'green', Billing: 'purple', Reports: 'indigo', Configuration: 'slate' };

// Phone-only floating menu: a round button bottom-right that opens a "Main Menu" card.
// `menu` is the already permission-filtered, translated list from Layout.
export default function MobileMenu({ menu, userName }) {
  const t = useT();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => { if (!open) { setGroup(null); setQ(''); } }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => { if (e.key === 'Escape') { if (group) setGroup(null); else if (q) setQ(''); else setOpen(false); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open, group, q]);

  const g = group && menu.find((m) => m.label === group);
  const live = (m) => m.items?.filter((i) => i.to) || [];

  // Filter: screens whose name (or their group's name) contains the text, in English or Tamil
  const term = q.trim().toLowerCase();
  const has = (...xs) => xs.some((x) => x && x.toLowerCase().includes(term));
  const found = term ? menu.flatMap((m) => (m.to
    ? (has(m.text, m.label) ? [{ key: m.label, text: m.text, to: m.to, group: m }] : [])
    : m.items.filter((i) => has(i.text, i.label, m.text, m.label)).map((i) => ({ ...i, group: m })))) : [];

  return (
    <>
      {open && <div className="mm-scrim" onClick={() => setOpen(false)} />}
      {open && (
        <div className="mm-card" role="dialog" aria-modal="true" aria-label={t('Main Menu')}>
          <div className="mm-head">
            {g ? (
              <button className="mm-head-ic" aria-label={t('Back')} onClick={() => setGroup(null)}><Icon name="chevL" size={22} /></button>
            ) : (
              <span className="mm-head-ic"><Icon name="grid" size={22} /></span>
            )}
            <div>
              <strong>{g ? g.text : t('Main Menu')}</strong>
              <small>{g ? t('{n} screens', { n: g.items.length }) : t('Hi {name} · where to next?', { name: userName })}</small>
            </div>
          </div>


          <div className="mm-list">
            {!g && term && found.map((i) => (i.to ? (
              <NavLink key={i.key} to={i.to} end className="mm-row">
                <span className={`mm-tile sm ${COLOR[i.group.label] || 'blue'}`}><Icon name={i.group.icon} size={18} /></span>
                <span className="mm-txt"><strong>{i.text}</strong>{!i.group.to && <small>{i.group.text}</small>}</span>
                <Icon name="chevR" size={18} className="mm-chev" />
              </NavLink>
            ) : (
              <div key={i.key} className="mm-row soon" aria-disabled="true">
                <span className="mm-tile sm slate"><Icon name={i.group.icon} size={18} /></span>
                <span className="mm-txt"><strong>{i.text}</strong><small>{i.group.text} · {t('Coming soon')}</small></span>
              </div>
            )))}
            {!g && term && found.length === 0 && <p className="mm-empty">{t('No screens match “{q}”.', { q: q.trim() })}</p>}

            {!g && !term && menu.map((m) => {
              const active = m.to ? loc.pathname === m.to : m.items?.some((i) => i.to === loc.pathname);
              const sub = m.to ? t('Admin Dashboard') : m.items.map((i) => i.text).join(' · ');
              return (
                <button key={m.label} className={`mm-row ${active ? 'on' : ''}`}
                        onClick={() => (m.to ? nav(m.to) : setGroup(m.label))}>
                  <span className={`mm-tile ${COLOR[m.label] || 'blue'}`}><Icon name={m.icon} size={22} /></span>
                  <span className="mm-txt"><strong>{m.text}</strong><small>{sub}</small></span>
                  {m.items && <em className="mm-count" title={t('{n} ready', { n: live(m).length })}>{m.items.length}</em>}
                  <Icon name="chevR" size={18} className="mm-chev" />
                </button>
              );
            })}

            {g && g.items.map((i) => (i.to ? (
              <NavLink key={i.key} to={i.to} end className="mm-row">
                <span className={`mm-tile sm ${COLOR[g.label] || 'blue'}`}><Icon name={g.icon} size={18} /></span>
                <span className="mm-txt"><strong>{i.text}</strong></span>
                <Icon name="chevR" size={18} className="mm-chev" />
              </NavLink>
            ) : (
              <div key={i.key} className="mm-row soon" aria-disabled="true">
                <span className="mm-tile sm slate"><Icon name={g.icon} size={18} /></span>
                <span className="mm-txt"><strong>{i.text}</strong><small>{t('Coming soon')}</small></span>
              </div>
            )))}

            {!g && menu.length === 0 && <p className="mm-empty">{t('No access')}</p>}
          </div>

          {!g && (
            <div className="mm-filter">
              <Icon name="search" size={17} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search menu...')}
                     aria-label={t('Search menu...')} enterKeyHint="go"
                     onKeyDown={(e) => { if (e.key === 'Enter' && found[0]?.to) nav(found[0].to); }} />
              {q && <button type="button" className="mm-filter-x" aria-label={t('Clear')} onClick={() => setQ('')}><Icon name="x" size={16} /></button>}
            </div>
          )}
        </div>
      )}

      <button className={`mm-fab ${open ? 'open' : ''}`} aria-label={open ? t('Close') : t('Main Menu')} aria-expanded={open}
              onClick={() => setOpen(!open)}>
        <Icon name={open ? 'x' : 'menu'} size={24} />
      </button>
    </>
  );
}
