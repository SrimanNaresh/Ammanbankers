import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../i18n.jsx';
import { toast } from '../toast.js';
import Icon from './Icon.jsx';

// Article description box with its own dropdown (always below the box).
// The list's footer lets staff add, rename and remove the article names kept on the server.
// kind="type" serves the article type list (Gold, Silver, ...) at /loans/types the same way.
// Other lists pass their own `path` (GET/POST/PUT/DELETE returning { articles: [names] }) and `perm` (menu key for add/edit/delete).
const TEXT = {
  article: { added: 'Article "{n}" added', renamed: 'Article renamed to "{n}"', removeQ: 'Remove "{n}" from the article list?',
    removed: 'Article "{n}" removed', none: 'No articles yet.', noMatch: 'No article matches “{q}”.', newName: 'New article name',
    name: 'Article name', tapEdit: 'Tap an article to rename it', tapDel: 'Tap an article to remove it', show: 'Show articles' },
  type: { added: 'Type "{n}" added', renamed: 'Type renamed to "{n}"', removeQ: 'Remove "{n}" from the type list?',
    removed: 'Type "{n}" removed', none: 'No types yet.', noMatch: 'No type matches “{q}”.', newName: 'New type name',
    name: 'Type name', tapEdit: 'Tap a type to rename it', tapDel: 'Tap a type to remove it', show: 'Show types' },
};
export default function ArticlePick({ value, onChange, articles, setArticles, required, placeholder, label, kind = 'article', path: pathIn, perm = 'loans.new' }) {
  const path = pathIn || (kind === 'type' ? '/loans/types' : '/loans/articles');
  const tx = TEXT[kind] || TEXT.type;
  const t = useT();
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(-1);
  const [mode, setMode] = useState(null); // null | 'add' | 'edit' | 'delete'
  const [editing, setEditing] = useState(null); // name being renamed
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const input = useRef(null);
  const listRef = useRef(null);

  const q = typed ? value.trim().toLowerCase() : '';
  const shown = articles.filter((a) => !q || t(a).toLowerCase().includes(q) || a.toLowerCase().includes(q));

  const close = () => { setOpen(false); setMode(null); setEditing(null); setHi(-1); };
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) close(); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [open]);
  useEffect(() => { listRef.current?.querySelector('.ap-item.hi')?.scrollIntoView({ block: 'nearest' }); }, [hi]);

  const pick = (a) => { onChange(t(a)); setTyped(false); close(); input.current?.focus(); };

  const call = async (method, body, done) => {
    setBusy(true);
    try {
      const r = await api(path, { method, body });
      setArticles(r.articles);
      done?.();
    } catch (e) { toast(t(e.message), 'error'); } finally { setBusy(false); }
  };
  const startAdd = () => {
    setMode('add');
    setEditing(null);
    const v = value.trim();
    setDraft(typed && v && !articles.some((a) => a.toLowerCase() === v.toLowerCase() || t(a) === v) ? v : '');
  };
  const saveAdd = () => {
    const name = draft.trim();
    if (!name) return;
    call('POST', { name }, () => { toast(t(tx.added, { n: name })); onChange(name); setTyped(false); close(); });
  };
  const saveEdit = () => {
    const name = draft.trim();
    if (!name || !editing) return;
    if (name === editing) { setEditing(null); return; }
    const old = editing;
    call('PUT', { from: old, name }, () => {
      toast(t(tx.renamed, { n: name }));
      if (value === t(old) || value === old) onChange(name);
      setEditing(null);
    });
  };
  const remove = (a) => {
    if (!window.confirm(t(tx.removeQ, { n: t(a) }))) return;
    call('DELETE', { name: a }, () => toast(t(tx.removed, { n: t(a) })));
  };

  // Opens the full list with the current value highlighted (else the first one)
  const openAt = () => {
    const v = value.trim().toLowerCase();
    const at = articles.findIndex((a) => a.toLowerCase() === v || t(a).toLowerCase() === v);
    setTyped(false); setOpen(true); setHi(at >= 0 ? at : 0);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (mode) return;
    if (e.key === 'F4' || (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) { e.preventDefault(); openAt(); return; }
    if (!open) return; // closed: Left/Right move between boxes (handled by the loan form)
    // Up/Down move through the list and wrap around at the ends; Enter picks
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (shown.length ? (h + 1) % shown.length : -1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (shown.length ? (h <= 0 ? shown.length - 1 : h - 1) : -1)); }
    else if (e.key === 'Tab') close();
    else if (e.key === 'Enter' && open && hi >= 0 && shown[hi]) { e.preventDefault(); pick(shown[hi]); }
  };
  const draftKey = (save) => (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(null); if (mode === 'add') setMode(null); }
  };

  const canAdd = can(perm, 'add');
  const canEdit = can(perm, 'edit');
  const canDel = can(perm, 'delete');

  return (
    <div className="ap" ref={box}>
      <input ref={input} value={value} required={required} placeholder={placeholder} aria-label={label} autoComplete="off"
             role="combobox" aria-expanded={open}
             onClick={() => { if (!open) openAt(); }} onKeyDown={onKey}
             onChange={(e) => { onChange(e.target.value.slice(0, 150)); setTyped(true); setOpen(true); setHi(-1); }} />
      <button type="button" className="ap-caret" tabIndex={-1} aria-label={t(tx.show)}
              onClick={() => { if (open) close(); else { openAt(); input.current?.focus(); } }}>
        <Icon name="chevD" size={16} />
      </button>

      {open && (
        <div className="ap-menu">
          {mode === 'edit' && <p className="ap-tip">{t(tx.tapEdit)}</p>}
          {mode === 'delete' && <p className="ap-tip del">{t(tx.tapDel)}</p>}
          <div className="ap-list" ref={listRef} role="listbox">
            {shown.map((a, i) => (editing === a ? (
              <div className="ap-edit" key={a}>
                <input autoFocus value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} onKeyDown={draftKey(saveEdit)} aria-label={t(tx.name)} />
                <button type="button" className="ap-ok" onClick={saveEdit} disabled={busy || !draft.trim()} aria-label={t('Save')}><Icon name="check" size={16} /></button>
                <button type="button" className="ap-no" onClick={() => setEditing(null)} aria-label={t('Cancel')}><Icon name="x" size={16} /></button>
              </div>
            ) : (
              <button type="button" key={a} role="option" aria-selected={i === hi} disabled={busy}
                      className={`ap-item${i === hi ? ' hi' : ''}${mode ? ` ${mode}` : ''}`}
                      onMouseEnter={() => !mode && setHi(i)}
                      onClick={() => (mode === 'edit' ? (setEditing(a), setDraft(t(a))) : mode === 'delete' ? remove(a) : pick(a))}>
                <span>{t(a)}</span>
                {mode === 'edit' && <Icon name="edit" size={15} />}
                {mode === 'delete' && <Icon name="trash" size={15} />}
              </button>
            )))}
            {shown.length === 0 && <p className="ap-empty">{articles.length ? t(tx.noMatch, { q: value.trim() }) : t(tx.none)}</p>}
          </div>

          {mode === 'add' && (
            <div className="ap-edit ap-new">
              <input autoFocus value={draft} maxLength={60} placeholder={t(tx.newName)} onChange={(e) => setDraft(e.target.value)}
                     onKeyDown={draftKey(saveAdd)} aria-label={t(tx.newName)} />
              <button type="button" className="ap-ok" onClick={saveAdd} disabled={busy || !draft.trim()} aria-label={t('Save')}><Icon name="check" size={16} /></button>
              <button type="button" className="ap-no" onClick={() => setMode(null)} aria-label={t('Cancel')}><Icon name="x" size={16} /></button>
            </div>
          )}

          {(canAdd || canEdit || canDel) && (
            <div className="ap-foot">
              {mode === 'edit' || mode === 'delete' ? (
                <button type="button" className="ap-act done" onClick={() => { setMode(null); setEditing(null); }}><Icon name="check" size={15} />{t('Done')}</button>
              ) : (
                <>
                  {canAdd && <button type="button" className={`ap-act add${mode === 'add' ? ' on' : ''}`} onClick={startAdd}><Icon name="plus" size={15} />{t('Add')}</button>}
                  {canEdit && <button type="button" className="ap-act edit" onClick={() => { setMode('edit'); setTyped(false); }} disabled={!articles.length}><Icon name="edit" size={15} />{t('Edit')}</button>}
                  {canDel && <button type="button" className="ap-act del" onClick={() => { setMode('delete'); setTyped(false); }} disabled={!articles.length}><Icon name="trash" size={15} />{t('Delete')}</button>}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
