import { useEffect } from 'react';
import { useT } from '../i18n.jsx';

// Full-screen view of one image; click anywhere or press Esc to close
export default function ImageView({ src, title, onClose }) {
  const t = useT();
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className="img-view" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <figure onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={title} />
        {title && <figcaption>{title}</figcaption>}
      </figure>
      <button type="button" className="img-view-x" aria-label={t('Close')} onClick={onClose}>×</button>
    </div>
  );
}
