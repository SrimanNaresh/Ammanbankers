import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../toast.js';
import { useT } from '../i18n.jsx';
import Icon from '../components/Icon.jsx';
import PageHeader from '../components/PageHeader.jsx';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const money = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 13);
const rateIn = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{0,2}).*/, '$1').slice(0, 5);
const BLANK = { id: null, metalType: '', minAmount: '', maxAmount: '', rate: '', gramRate: '', remarks: '', isActive: true };

// Configuration -> Interest Rates: % per month by metal type and loan amount range.
// Interest Collection fills in the rate from here for a loan's first collection.
export default function InterestRates() {
  const t = useT();
  const { can } = useAuth();
  const [rates, setRates] = useState(null);
  const [types, setTypes] = useState([]);
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const editing = f.id != null;
  const canSave = editing ? can('config.interest', 'edit') : can('config.interest', 'add');

  useEffect(() => {
    api('/interest-rates').then((d) => { setRates(d.rates); setTypes(d.types || []); }).catch((e) => setLoadErr(e.message));
  }, []);

  const set = (k, fix) => (e) => setF({ ...f, [k]: fix ? fix(e.target.value) : e.target.value });
  const range = (x) => (x.maxAmount != null ? `${inr(x.minAmount)} – ${inr(x.maxAmount)}` : t('{a} and above', { a: inr(x.minAmount) }));
  const perLakh = Number(f.rate) > 0 ? Math.round(100000 * Number(f.rate) / 100) : 0;

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!(Number(f.rate) > 0)) return setError(t('Enter the interest rate (% per month)'));
    if (Number(f.rate) > 30) return setError(t('Interest rate can be at most 30%'));
    if (f.maxAmount !== '' && !(Number(f.maxAmount) > Number(f.minAmount || 0))) return setError(t('Amount up to must be more than amount from'));
    setBusy(true);
    try {
      const body = { metalType: f.metalType || null, minAmount: f.minAmount || 0, maxAmount: f.maxAmount === '' ? null : f.maxAmount,
        rate: f.rate, gramRate: f.gramRate === '' ? null : f.gramRate, remarks: f.remarks, isActive: f.isActive };
      const d = await api(editing ? `/interest-rates/${f.id}` : '/interest-rates', { method: editing ? 'PUT' : 'POST', body });
      setRates(d.rates);
      toast(t(editing ? 'Interest rate updated' : 'Interest rate added'));
      setF(BLANK);
    } catch (x) { setError(t(x.message)); } finally { setBusy(false); }
  };
  const edit = (x) => {
    setError('');
    setF({ id: x.id, metalType: x.metalType || '', minAmount: String(Number(x.minAmount) || ''), maxAmount: x.maxAmount != null ? String(Number(x.maxAmount)) : '',
      rate: String(Number(x.rate)), gramRate: x.gramRate != null ? String(Number(x.gramRate)) : '', remarks: x.remarks || '', isActive: !!x.isActive });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (x) => {
    if (!window.confirm(t('Delete the interest rate {r}% for {w}?', { r: Number(x.rate), w: `${x.metalType ? t(x.metalType) : t('All types')}, ${range(x)}` }))) return;
    try {
      const d = await api(`/interest-rates/${x.id}`, { method: 'DELETE' });
      setRates(d.rates);
      if (f.id === x.id) setF(BLANK);
      toast(t('Interest rate deleted'));
    } catch (er) { toast(t(er.message), 'error'); }
  };

  return (
    <>
      <PageHeader title={t('Interest Rates')} icon="coins" subtitle={t('Interest rate per month by type and loan amount. Interest Collection fills in the rate from here.')} />

      {(can('config.interest', 'add') || editing) && (
        <form className="panel ir-form" onSubmit={save}>
          <div className="loan-sec-bar">
            <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name={editing ? 'edit' : 'plus'} size={16} /></span>
              <span>{editing ? t('Edit interest rate') : t('Add interest rate')}</span></h3>
          </div>
          <div className="form five six ir-grid">
            <label>{t('Type')}
              <select value={f.metalType} onChange={set('metalType')}>
                <option value="">{t('All types')}</option>
                {types.map((x) => <option key={x} value={x}>{t(x)}</option>)}
              </select>
            </label>
            <label>{t('Loan amount from (₹)')}<input value={f.minAmount} onChange={set('minAmount', money)} inputMode="decimal" placeholder="0" /></label>
            <label>{t('Loan amount up to (₹)')}<input value={f.maxAmount} onChange={set('maxAmount', money)} inputMode="decimal" placeholder={t('No limit')} /></label>
            <label>{t('Interest rate (% per month) *')}<input value={f.rate} onChange={set('rate', rateIn)} inputMode="decimal" placeholder="1.5" required /></label>
            <label>{t('Rate per gram (₹)')}<input value={f.gramRate} onChange={set('gramRate', money)} inputMode="decimal" placeholder="6500"
              title={t('Price of 1 gram of this type. The loan form works out each article\'s amount from it.')} /></label>
            <label>{t('Status')}
              <select value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
                <option value="1">{t('Active')}</option><option value="0">{t('Inactive')}</option>
              </select>
            </label>
            <label className="span-all">{t('Remarks')}<input value={f.remarks} onChange={set('remarks')} maxLength={150} /></label>
            {perLakh > 0 && <p className="hint span-all">{t('{r}% per month = {m} a month, {y} a year for every ₹1,00,000 ({ry}% a year).',
              { r: f.rate, m: inr(perLakh), y: inr(perLakh * 12), ry: Math.round(Number(f.rate) * 12 * 100) / 100 })}</p>}
          </div>
          {error && <div className="error">{error}</div>}
          <div className="form-actions">
            {editing && <button type="button" className="btn ghost-2" onClick={() => { setF(BLANK); setError(''); }} disabled={busy}>{t('Cancel')}</button>}
            {canSave && <button className="btn" disabled={busy}><Icon name="check" size={16} /> {busy ? t('Saving…') : editing ? t('Update rate') : t('Add rate')}</button>}
          </div>
        </form>
      )}

      <div className="panel">
        <div className="loan-sec-bar">
          <h3 className="loan-sec"><span className="loan-sec-ic"><Icon name="list" size={16} /></span><span>{t('Interest rates')}</span>
            <em>{rates ? t('{n} rates', { n: rates.length }) : ''}</em></h3>
        </div>
        {loadErr && <p className="error">{t(loadErr)}</p>}
        <div className="table-wrap">
          <table className="grid ic-table">
            <thead><tr><th>#</th><th>{t('Type')}</th><th>{t('Loan amount')}</th><th className="num">{t('Rate / month')}</th><th className="num">{t('Rate / year')}</th><th className="num">{t('Rate / gram')}</th>
              <th>{t('Remarks')}</th><th>{t('Status')}</th><th /></tr></thead>
            <tbody>
              {rates?.map((x, i) => (
                <tr key={x.id} className={`${x.isActive ? '' : 'ir-off'}${f.id === x.id ? ' ir-on' : ''}`}>
                  <td>{i + 1}</td>
                  <td><span className={`ir-type ${x.metalType ? '' : 'all'}`}>{x.metalType ? t(x.metalType) : t('All types')}</span></td>
                  <td>{range(x)}</td>
                  <td className="num"><b>{Number(x.rate)}%</b></td>
                  <td className="num">{Math.round(Number(x.rate) * 12 * 100) / 100}%</td>
                  <td className="num">{x.gramRate != null ? inr(x.gramRate) : '—'}</td>
                  <td>{x.remarks || '—'}</td>
                  <td><span className={`badge ${x.isActive ? 'ok' : 'off'}`}>{x.isActive ? t('Active') : t('Inactive')}</span></td>
                  <td className="ir-acts">
                    {can('config.interest', 'edit') && <button type="button" className="btn sm" onClick={() => edit(x)}>{t('Edit')}</button>}
                    {can('config.interest', 'delete') && <button type="button" className="btn sm danger" onClick={() => remove(x)} aria-label={t('Delete')} title={t('Delete')}><Icon name="trash" size={14} /></button>}
                  </td>
                </tr>
              ))}
              {rates && !rates.length && <tr><td colSpan={9} className="empty-row">{t('No interest rates yet. Add the first one above.')}</td></tr>}
              {!rates && !loadErr && <tr><td colSpan={9} className="empty-row">{t('Loading…')}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint ir-note">{t('For a loan, the rate for its type is used first, then the "All types" rate. Interest Collection uses the rate of the last collection on that loan when there is one.')} {t('The loan form prices each article at the rate per gram for its type (else the "All types" rate).')}</p>
      </div>
    </>
  );
}
