import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const BLANK = { id: null, description: '' };

// Configuration -> Notes: a list of notes, each one only a description (add, edit, delete); printed on the pledge receipt
export default function Notes() {
  const t = useT();
  const { can } = useAuth();
  const [notes, setNotes] = useState(null);
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const editing = f.id != null;

  useEffect(() => {
    api('/notes').then((d) => setNotes(d.notes)).catch((e) => setLoadErr(e.message));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const description = f.description.trim();
    if (!description) return setError(t('Enter the description'));
    setBusy(true);
    try {
      const d = await api(editing ? `/notes/${f.id}` : '/notes', { method: editing ? 'PUT' : 'POST', body: { description } });
      setNotes(d.notes);
      toast(t(editing ? 'Note updated' : 'Note added'));
      setF(BLANK);
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };
  const edit = (x) => {
    setError('');
    setF({ id: x.id, description: x.description });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (x) => {
    const short = x.description.length > 80 ? `${x.description.slice(0, 80)}…` : x.description;
    if (!window.confirm(t('Delete the note "{d}"?', { d: short }))) return;
    try {
      const d = await api(`/notes/${x.id}`, { method: 'DELETE' });
      setNotes(d.notes);
      if (f.id === x.id) setF(BLANK);
      toast(t('Note deleted'));
    } catch (er) { toast(t(er.message), 'error'); }
  };

  return (
    <>
      <PageHeader title={t('Notes')} icon="file" subtitle={t('These points are printed on the pledge receipt, above the signatures.')} />

      {(can('config.notes', 'add') || editing) && (
        <form className="panel ir-form" onSubmit={save}>
          <div className="loan-sec-bar">
            <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name={editing ? 'edit' : 'plus'} size={16} /></span>
              <span>{editing ? t('Edit note') : t('Add note')}</span></h3>
          </div>
          <div className="form five">
            <label className="span-all">{t('Description *')}
              <textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={1000} required />
            </label>
          </div>
          {error && <div className="error">{error}</div>}
          <div className="form-actions">
            {editing && <button type="button" className="btn ghost-2" onClick={() => { setF(BLANK); setError(''); }} disabled={busy}>{t('Cancel')}</button>}
            <button className="btn" disabled={busy}><Icon name="check" size={16} /> {busy ? t('Saving…') : editing ? t('Update note') : t('Add note')}</button>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="loan-sec-bar">
          <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="list" size={16} /></span><span>{t('Notes')}</span>
            <em>{notes ? t('{n} notes', { n: notes.length }) : ''}</em></h3>
        </div>
        {loadErr && <p className="error">{t(loadErr)}</p>}
        <div className="table-wrap">
          <table className="grid ic-table">
            <thead><tr><th>#</th><th>{t('Description')}</th><th /></tr></thead>
            <tbody>
              {notes?.map((x, i) => (
                <tr key={x.id} className={f.id === x.id ? 'ir-on' : ''}>
                  <td>{i + 1}</td>
                  <td className="note-text">{x.description}</td>
                  <td><div className="ir-acts">
                    {can('config.notes', 'edit') && <button type="button" className="btn sm" onClick={() => edit(x)}>{t('Edit')}</button>}
                    {can('config.notes', 'delete') && <button type="button" className="btn sm danger" onClick={() => remove(x)} aria-label={t('Delete')} title={t('Delete')}><Icon name="trash" size={14} /></button>}
                  </div></td>
                </tr>
              ))}
              {notes && !notes.length && <tr><td colSpan={3} className="empty-row">{t('No notes yet.')}</td></tr>}
              {!notes && !loadErr && <tr><td colSpan={3} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
