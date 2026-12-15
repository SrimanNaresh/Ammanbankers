import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

// Financial year of a date: 1 April - 31 March ('2026-12-15' -> '2026-27')
const finYear = (d = new Date()) => {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};
const shiftYear = (fy, n) => { const s = Number(fy.slice(0, 4)) + n; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };
// Same as the server: Prefix + [year/] + number (padded) + Suffix
const format = (x, seq) => {
  const year = x.yearFormat === 'full' ? `${x.finYear}/` : x.yearFormat === 'short' ? `${x.finYear.slice(2)}/` : '';
  return `${x.prefix || ''}${year}${String(seq).padStart(Number(x.digits) || 0, '0')}${x.suffix || ''}`;
};
const digitsOnly = (v, n) => v.replace(/\D/g, '').slice(0, n);
// default dates of a financial year: 1 April - 31 March
const fyStart = (fy) => `${fy.slice(0, 4)}-04-01`;
const fyEnd = (fy) => `${Number(fy.slice(0, 4)) + 1}-03-31`;
const BLANK = (fy) => ({ id: null, finYear: fy, startDate: fyStart(fy), endDate: fyEnd(fy), prefix: '', suffix: '', startNo: '1', digits: '0', yearFormat: 'none', isActive: true });
const showDate = (d) => (d ? d.split('-').reverse().join('-') : '—');

// Configuration -> Loan No Settings: prefix, suffix, start number and financial year of the loan numbers
export default function LoanNoSettings() {
  const t = useT();
  const { can } = useAuth();
  const current = finYear();
  const [data, setData] = useState(null);
  const [f, setF] = useState(BLANK(current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const editing = f.id != null;
  const canSave = editing ? can('config.loanno', 'edit') : can('config.loanno', 'add');

  useEffect(() => { api('/loan-no').then(setData).catch((e) => setLoadErr(e.message)); }, []);
  // a new entry starts on the first financial year that has no settings yet
  useEffect(() => {
    if (!data || editing) return;
    const taken = new Set(data.series.map((x) => x.finYear));
    if (!taken.has(f.finYear)) return;
    const free = [0, 1, 2, -1].map((n) => shiftYear(current, n)).find((y) => !taken.has(y));
    if (free) setF((x) => ({ ...x, finYear: free, startDate: fyStart(free), endDate: fyEnd(free) }));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });
  const years = [-1, 0, 1, 2].map((n) => shiftYear(current, n));
  if (f.finYear && !years.includes(f.finYear)) years.unshift(f.finYear);
  const used = new Set((data?.series || []).filter((x) => x.id !== f.id).map((x) => x.finYear));
  const row = data?.series.find((x) => x.id === f.id);
  const firstNo = Math.max(Number(f.startNo) || 1, (Number(row?.lastSeq) || 0) + 1);
  const preview = format(f, firstNo);
  const tooLong = preview.length > 20;

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!(Number(f.startNo) >= 1)) return setError(t('Start number must be 1 or more'));
    if (!f.startDate || !f.endDate) return setError(t('Enter the start date and end date'));
    if (f.endDate <= f.startDate) return setError(t('End date must be after the start date'));
    if (tooLong) return setError(t('Loan number would be longer than 20 characters: shorten the prefix or suffix'));
    setBusy(true);
    try {
      const body = { finYear: f.finYear, startDate: f.startDate, endDate: f.endDate, prefix: f.prefix, suffix: f.suffix, startNo: Number(f.startNo), digits: Number(f.digits) || 0,
        yearFormat: f.yearFormat, isActive: f.isActive };
      const d = await api(editing ? `/loan-no/${f.id}` : '/loan-no', { method: editing ? 'PUT' : 'POST', body });
      setData(d);
      toast(t(editing ? 'Loan No settings updated' : 'Loan No settings added'));
      setF(BLANK(current));
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };
  const edit = (x) => {
    setError('');
    setF({ id: x.id, finYear: x.finYear, startDate: x.startDate || fyStart(x.finYear), endDate: x.endDate || fyEnd(x.finYear), prefix: x.prefix || '', suffix: x.suffix || '', startNo: String(x.startNo), digits: String(x.digits || 0),
      yearFormat: x.yearFormat || 'none', isActive: !!x.isActive });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (x) => {
    if (!window.confirm(t('Delete the loan number settings for {fy}?', { fy: x.finYear }))) return;
    try {
      setData(await api(`/loan-no/${x.id}`, { method: 'DELETE' }));
      if (f.id === x.id) setF(BLANK(current));
      toast(t('Loan No settings deleted'));
    } catch (er) { toast(t(er.message), 'error'); }
  };

  return (
    <>
      <PageHeader title={t('Loan No Settings')} icon="receipt" subtitle={t('Prefix, suffix and start number of the loan numbers for each financial year.')} />

      {(can('config.loanno', 'add') || editing) && (
        <form className="panel ir-form ln-form" onSubmit={save}>
          <div className="loan-sec-bar">
            <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name={editing ? 'edit' : 'plus'} size={16} /></span>
              <span>{editing ? t('Edit loan number settings') : t('Add loan number settings')}</span></h3>
          </div>
          <div className="form ln-grid">
            <label>{t('Financial year *')}
              <select value={f.finYear} onChange={(e) => { const y = e.target.value; setF({ ...f, finYear: y, startDate: fyStart(y), endDate: fyEnd(y) }); }} required>
                {years.map((y) => <option key={y} value={y} disabled={used.has(y)}>{y}{y === current ? ` (${t('current')})` : ''}{used.has(y) ? ` · ${t('already set')}` : ''}</option>)}
              </select>
            </label>
            <label>{t('Start date *')}<input type="date" value={f.startDate} onChange={set('startDate')} required /></label>
            <label>{t('End date *')}<input type="date" value={f.endDate} min={f.startDate} onChange={set('endDate')} required /></label>
            <label>{t('Prefix')}<input value={f.prefix} onChange={set('prefix', (v) => v.slice(0, 10))} maxLength={10} placeholder="AB/" /></label>
            <label>{t('Year in number')}
              <select value={f.yearFormat} onChange={set('yearFormat')}>
                <option value="none">{t('Do not show')}</option>
                <option value="full">{f.finYear}/</option>
                <option value="short">{f.finYear.slice(2)}/</option>
              </select>
            </label>
            <label>{t('Start number *')}<input value={f.startNo} onChange={set('startNo', (v) => digitsOnly(v, 9))} inputMode="numeric" required placeholder="1" /></label>
            <label>{t('Digits')}
              <select value={f.digits} onChange={set('digits')}>
                <option value="0">{t('As is (1, 2 … 10)')}</option>
                {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} ({'0'.repeat(n - 1)}1)</option>)}
              </select>
            </label>
            <label>{t('Suffix')}<input value={f.suffix} onChange={set('suffix', (v) => v.slice(0, 10))} maxLength={10} placeholder="/G" /></label>
            <label>{t('Status')}
              <select value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
                <option value="1">{t('Active')}</option><option value="0">{t('Inactive')}</option>
              </select>
            </label>
            <div className="ln-actions">
              {editing && <button type="button" className="btn ghost-2" onClick={() => { setF(BLANK(current)); setError(''); }} disabled={busy}>{t('Cancel')}</button>}
              {canSave && <button className="btn" disabled={busy}><Icon name="check" size={16} /> {busy ? t('Saving…') : editing ? t('Update') : t('Add')}</button>}
            </div>
            <p className={`hint span-all ln-preview${tooLong ? ' warn-txt' : ''}`}>
              <span>{t(row?.lastSeq ? 'Next loan number' : 'First loan number')}:</span> <b>{preview}</b>
              <span className="muted-cell">→ {format(f, firstNo + 1)}, {format(f, firstNo + 2)} …</span>
              {tooLong && <span> · {t('At most 20 characters')}</span>}
            </p>
          </div>
          {error && <div className="error">{error}</div>}
        </form>
      )}

      <div className="panel">
        <div className="loan-sec-bar">
          <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="list" size={16} /></span><span>{t('Loan number series')}</span>
            <em>{data ? t('Next loan today: {no}', { no: data.nextNo }) : ''}</em></h3>
        </div>
        {loadErr && <p className="error">{t(loadErr)}</p>}
        <div className="table-wrap">
          <table className="grid ic-table">
            <thead><tr><th>{t('Financial year')}</th><th>{t('Start date')}</th><th>{t('End date')}</th><th>{t('Prefix')}</th><th>{t('Suffix')}</th><th className="num">{t('Start number')}</th>
              <th>{t('Format')}</th><th className="num">{t('Loans numbered')}</th><th>{t('Last used')}</th><th>{t('Status')}</th><th /></tr></thead>
            <tbody>
              {data?.series.map((x) => (
                <tr key={x.id} className={`${x.isActive ? '' : 'ir-off'}${f.id === x.id ? ' ir-on' : ''}`}>
                  <td><b>{x.finYear}</b>{x.finYear === data.currentYear && <span className="badge ok ln-cur">{t('current')}</span>}</td>
                  <td>{showDate(x.startDate)}</td>
                  <td>{showDate(x.endDate)}</td>
                  <td>{x.prefix || '—'}</td>
                  <td>{x.suffix || '—'}</td>
                  <td className="num">{x.startNo}</td>
                  <td><code className="ln-code">{format(x, x.startNo)}</code></td>
                  <td className="num">{x.used}</td>
                  <td>{x.lastSeq ? <code className="ln-code">{format(x, x.lastSeq)}</code> : '—'}</td>
                  <td><span className={`badge ${x.isActive ? 'ok' : 'off'}`}>{x.isActive ? t('Active') : t('Inactive')}</span></td>
                  <td className="ir-acts">
                    {can('config.loanno', 'edit') && <button type="button" className="btn sm" onClick={() => edit(x)}>{t('Edit')}</button>}
                    {can('config.loanno', 'delete') && !x.used && <button type="button" className="btn sm danger" onClick={() => remove(x)} aria-label={t('Delete')} title={t('Delete')}><Icon name="trash" size={14} /></button>}
                  </td>
                </tr>
              ))}
              {data && !data.series.length && <tr><td colSpan={11} className="empty-row">{t('No loan number settings yet. Loans are numbered 1, 2, 3 … Add the settings for a financial year above.')}</td></tr>}
              {!data && !loadErr && <tr><td colSpan={11} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint ir-note">{t('A new loan takes the settings whose start and end dates hold its loan date. Numbering starts again from the start number in each new financial year. A loan date with no settings keeps the plain numbers (last number + 1).')}</p>
      </div>
    </>
  );
}
