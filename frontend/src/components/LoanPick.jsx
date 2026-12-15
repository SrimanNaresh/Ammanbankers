import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import Icon from './Icon.jsx';

const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// Search an open loan by loan no, customer name / code or mobile
// endpoint: '/renewals/loans' or '/closures/loans' (open loans that screen may use)
export default function LoanPick({ onPick, endpoint }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef(null);
  useEffect(() => {
    if (!q.trim()) { setList([]); return undefined; }
    setBusy(true);
    const tm = setTimeout(() => {
      api(`${endpoint}?q=${encodeURIComponent(q.trim())}`).then((d) => { setList(d.loans); setHi(0); }).catch(() => setList([])).finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(tm);
  }, [q]);
  useEffect(() => {
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const pick = (l) => { onPick(l); setOpen(false); setQ(''); };
  const onKey = (e) => {
    if (!list.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (h + 1) % list.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h - 1 + list.length) % list.length); }
    if (e.key === 'Enter') { e.preventDefault(); pick(list[hi]); }
  };
  return (
    <div className="cust-search" ref={box}>
      <div className="qa-search"><Icon name="search" size={16} />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} autoFocus
               placeholder={t('Search by loan no, customer name, code or mobile...')} aria-label={t('Loan')} /></div>
      {open && q.trim() && (
        <div className="cust-results">
          {list.map((l, i) => (
            <button type="button" key={l.id} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onClick={() => pick(l)}>
              <strong>{t('Loan No')} {l.loanNo} · {l.customerName} <small className="code">{l.code}</small></strong>
              <small>{[l.mobile, `${t('Loan date')} ${dmy(l.loanDate)}`, inr(l.principal), l.dueDate && `${t('Due {date}', { date: dmy(l.dueDate) })}`].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
          {!busy && list.length === 0 && <p className="panel-note">{t('No open loans match “{q}”.', { q: q.trim() })}</p>}
          {busy && list.length === 0 && <p className="panel-note">{t('Loading…')}</p>}
        </div>
      )}
    </div>
  );
}
