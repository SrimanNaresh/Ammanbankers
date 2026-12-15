import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../i18n.jsx';
import Icon from './Icon.jsx';

const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const SEEN = 'ab_notify_seen';
// The Notification screen calls this after a change so the bell reloads at once
export const notifyChanged = () => window.dispatchEvent(new Event('ab-notify'));

// Bell in the top bar: notices from Configuration -> Notification that are current today.
// The red count shows the ones this browser has not opened yet.
export default function NotificationBell() {
  const t = useT();
  const { can } = useAuth();
  const [list, setList] = useState([]);
  const [today, setToday] = useState('');
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch { return []; } });
  const box = useRef(null);

  useEffect(() => {
    const load = () => api('/notifications/active').then((d) => { setList(d.notifications); setToday(d.today); }).catch(() => {});
    load();
    const tm = setInterval(load, 10 * 60 * 1000);
    window.addEventListener('ab-notify', load);
    return () => { clearInterval(tm); window.removeEventListener('ab-notify', load); };
  }, []);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  // a notice counts as new again when it is edited (its dates / title change the key)
  const key = (x) => `${x.id}:${x.startDate}:${x.endDate}:${x.title}`;
  const unseen = list.filter((x) => !seen.includes(key(x))).length;
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unseen) {
      const keys = list.map(key);
      setSeen(keys);
      localStorage.setItem(SEEN, JSON.stringify(keys));
    }
  };

  return (
    <div className="user-menu nt-bell" ref={box}>
      <button type="button" className="icon-btn" onClick={toggle} aria-label={t('Notifications')} title={t('Notifications')}>
        <Icon name="bell" size={19} />
        {unseen > 0 && <span className="nt-count">{unseen > 9 ? '9+' : unseen}</span>}
      </button>
      {open && (
        <div className="dropdown nt-drop">
          <div className="dd-head"><strong>{t('Notifications')}</strong>
            {can('config.notify') && <Link to="/config/notification" onClick={() => setOpen(false)}>{t('Manage')}</Link>}</div>
          {list.map((x) => {
            const before = today && today < x.startDate;
            return (
              <div key={x.id} className="nt-item">
                <span className={`nt-type t-${x.type.replace(/\s/g, '')}`}>{t(x.type)}</span>
                <b>{x.title}</b>
                {x.message && <p>{x.message}</p>}
                <small>{before ? t('Starts {d}', { d: dmy(x.startDate) }) + ' · ' : ''}{x.startDate === x.endDate ? dmy(x.startDate) : `${dmy(x.startDate)} → ${dmy(x.endDate)}`}</small>
              </div>
            );
          })}
          {!list.length && <p className="panel-note">{t('No notifications today.')}</p>}
        </div>
      )}
    </div>
  );
}
