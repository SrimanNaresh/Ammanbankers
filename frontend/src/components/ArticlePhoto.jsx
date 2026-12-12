import { useEffect, useRef, useState } from 'react';
import { resizeImage } from '../image.js';
import { useT } from '../i18n.jsx';
import { toast } from '../toast.js';
import Icon from './Icon.jsx';
import ImageView from './ImageView.jsx';

// Photo of one pledged article: a camera button (or the thumbnail once taken) with
// a small menu: Take photo / Upload image, plus View and Remove when there is a photo.
export default function ArticlePhoto({ value, onChange, title }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const cam = useRef(null);
  const file = useRef(null);
  const btn = useRef(null);
  const menu = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); };
  }, [open]);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      let d = await resizeImage(f, 1200, 'image/jpeg', 0.78);
      if (d.length > 560_000) d = await resizeImage(f, 900, 'image/jpeg', 0.7);
      onChange(d);
    } catch (x) { toast(t(x.message), 'error'); } finally { setBusy(false); }
  };
  const choose = (ref) => { setOpen(false); btn.current?.focus(); ref.current?.click(); };
  // The menu opens with the first choice focused; Up/Down move through the choices (wrapping), Enter picks
  useEffect(() => { if (open) menu.current?.querySelector('button')?.focus(); }, [open]);
  const items = () => [...(menu.current?.querySelectorAll('button') || [])];
  const onMenuKey = (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    let n = null;
    if (e.key === 'ArrowDown') n = (i + 1) % list.length;
    else if (e.key === 'ArrowUp') n = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = list.length - 1;
    else if (e.key === 'Tab') { setOpen(false); return; }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); return; } // stay in the menu
    if (n === null) return;
    e.preventDefault();
    list[n]?.focus();
  };
  const onBtnKey = (e) => {
    if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const list = items();
    (e.key === 'ArrowDown' ? list[0] : list.at(-1))?.focus();
  };

  return (
    <div className="aph" ref={box}>
      <button type="button" ref={btn} className={`aph-btn${value ? ' has' : ''}`} onClick={() => setOpen((o) => !o)} onKeyDown={onBtnKey} disabled={busy}
              title={value ? t('Article photo') : t('Add photo')} aria-label={value ? t('Article photo') : t('Add photo')} aria-expanded={open}>
        {busy ? <span className="aph-spin" /> : value ? <img src={value} alt="" /> : <Icon name="camera" size={17} />}
      </button>
      {open && (
        <div className="aph-menu" role="menu" ref={menu} onKeyDown={onMenuKey}>
          {value && <button type="button" role="menuitem" onClick={() => { setOpen(false); btn.current?.focus(); setView(true); }}><Icon name="search" size={15} />{t('View photo')}</button>}
          <button type="button" role="menuitem" onClick={() => choose(cam)}><Icon name="camera" size={15} />{value ? t('Retake photo') : t('Take photo')}</button>
          <button type="button" role="menuitem" onClick={() => choose(file)}><Icon name="upload" size={15} />{t('Upload image')}</button>
          {value && <button type="button" role="menuitem" className="del" onClick={() => { setOpen(false); btn.current?.focus(); onChange(null); }}><Icon name="trash" size={15} />{t('Remove photo')}</button>}
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onFile} />
      {view && value && <ImageView src={value} title={title} onClose={() => setView(false)} />}
    </div>
  );
}
