import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../i18n.jsx';
import ImageView from './ImageView.jsx';

// Small round customer photo for the Customer and Loan lists. Each photo is fetched once, only for
// customers that have one, and kept for the session; the first letter of the name shows otherwise.
const cache = new Map(); // customer id -> Promise<data URL | null>
const load = (id) => {
  if (!cache.has(id)) cache.set(id, api(`/customers/${id}/photo`).then((d) => d.photo || null).catch(() => { cache.delete(id); return null; }));
  return cache.get(id);
};
// Called when the photo is changed elsewhere (loan form's Customer details), so the lists show the new one
export const setAvatarPhoto = (id, photo) => cache.set(id, Promise.resolve(photo || null));

export default function CustomerAvatar({ id, name, hasPhoto }) {
  const t = useT();
  const [src, setSrc] = useState(null);
  const [view, setView] = useState(false);
  useEffect(() => {
    setSrc(null);
    if (!id || !hasPhoto) return undefined;
    let live = true;
    load(id).then((p) => live && setSrc(p));
    return () => { live = false; };
  }, [id, hasPhoto]);

  const letter = (name || '?').trim()[0]?.toUpperCase() || '?';
  if (!src) return <span className="cav" aria-hidden="true">{letter}</span>;
  return (
    <>
      <button type="button" className="cav has" title={t('View photo')} aria-label={t('View photo')}
              onClick={(e) => { e.stopPropagation(); setView(true); }}>
        <img src={src} alt="" />
      </button>
      {view && (
        // clicks inside the viewer must not open the row under it
        <span onClick={(e) => e.stopPropagation()}><ImageView src={src} title={name} onClose={() => setView(false)} /></span>
      )}
    </>
  );
}
