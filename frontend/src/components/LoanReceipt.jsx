import { useT } from '../i18n.jsx';

const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length === 10 ? `${d}T00:00:00` : d);
  return Number.isNaN(x.getTime()) ? '—' : `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()}`;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtId = (type, no) => (type === 'Aadhaar' && /^\d{12}$/.test(no || '') ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : no);

// Pledge receipt: shown on the Summary tab and used as the printed page.
// data: { loanNo, loanDate, dueDate, redeemMonths, customer, items: [{ description, qty, weight, photo }],
//         totalWeight, itemCount, approxValue, principal, words, remarks, draft }
export default function LoanReceipt({ data, company, wt }) {
  const t = useT();
  const c = data.customer || {};
  const co = company || {};
  const addr = [c.address, [c.city, c.pincode].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
  const coAddr = [co.address, co.city, [co.state, co.pincode].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
  const coContact = [co.phone && `${t('Ph')}: ${co.phone}`, co.mobile && `${t('Mobile')}: ${co.mobile}`, co.email].filter(Boolean).join(' · ');
  const items = data.items.filter((i) => i.description.trim());
  const photos = items.filter((i) => i.photo);

  return (
    <div className="receipt">
      {data.draft && <div className="rc-draft">{t('Not saved yet')}</div>}
      <header className="rc-head">
        {co.logo && <img className="rc-logo" src={co.logo} alt="" />}
        <div className="rc-co">
          <h2>{co.companyName || 'Amman Bankers'}</h2>
          {co.tagline && <p className="rc-tag">{co.tagline}</p>}
          {coAddr && <p>{coAddr}</p>}
          {coContact && <p>{coContact}</p>}
          {(co.licenseNo || co.gstin) && <p>{[co.licenseNo && `${t('Licence No')}: ${co.licenseNo}`, co.gstin && `GSTIN: ${co.gstin}`].filter(Boolean).join(' · ')}</p>}
        </div>
      </header>

      <div className="rc-title">
        <h3>{t('Pledge Receipt')}</h3>
        <div className="rc-meta">
          <span>{t('Loan No')}: <b>{data.loanNo || '—'}</b></span>
          <span>{t('Loan date')}: <b>{fmtDate(data.loanDate)}</b></span>
        </div>
      </div>

      <section className="rc-box">
        <h4>{t('Pledger')}</h4>
        <div className="rc-grid">
          <div><span>{t('Name')}</span><b>{c.customerName || '—'} {c.code && <small>({c.code})</small>}</b></div>
          <div><span>{t('Relation')}</span><b>{c.relationName ? `${c.relationType || ''} ${c.relationName}`.trim() : '—'}</b></div>
          <div><span>{t('Mobile')}</span><b>{c.mobile || '—'}</b></div>
          <div><span>{c.idProofType ? t(c.idProofType) : t('ID proof')}</span><b>{c.idProofNo ? fmtId(c.idProofType, c.idProofNo) : '—'}</b></div>
          <div className="wide"><span>{t('Address')}</span><b>{addr || '—'}</b></div>
          {c.nomineeName && <div className="wide"><span>{t('Nominee')}</span><b>{c.nomineeName}{c.nomineeRelation ? ` (${t(c.nomineeRelation)})` : ''}</b></div>}
        </div>
      </section>

      <section className="rc-box">
        <h4>{t('Pledged articles')}</h4>
        <table className="rc-table">
          <thead><tr><th>#</th><th>{t('Article description')}</th><th className="num">{t('Qty')}</th><th className="num">{t('Weight incl. deduction')}</th></tr></thead>
          <tbody>
            {items.length ? items.map((it, i) => (
              <tr key={i}><td>{i + 1}</td><td>{it.description}</td><td className="num">{it.qty || 1}</td><td className="num">{wt(it.weight)}</td></tr>
            )) : <tr><td colSpan={4} className="rc-empty">{t('No articles entered yet.')}</td></tr>}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>{t('No. of articles (urupadi)')}: <b>{data.itemCount || '—'}</b></td><td className="num">{t('Total')}</td><td className="num"><b>{wt(data.totalWeight)}</b></td></tr>
          </tfoot>
        </table>
      </section>

      <section className="rc-box rc-amount">
        <div className="rc-grid">
          <div><span>{t('Loan amount')}</span><b className="rc-big">{data.principal ? inr(data.principal) : '—'}</b></div>
          <div><span>{t('Approx. value of articles')}</span><b>{data.approxValue ? inr(data.approxValue) : '—'}</b></div>
          <div><span>{t('Agreed redemption period')}</span><b>{data.redeemMonths ? t(Number(data.redeemMonths) === 1 ? '{n} month' : '{n} months', { n: data.redeemMonths }) : t('Custom date')}</b></div>
          <div><span>{t('Agreed redemption date')}</span><b>{fmtDate(data.dueDate)}</b></div>
          {data.words && <div className="wide"><span>{t('Amount in words')}</span><b>{data.words}</b></div>}
          {data.remarks && <div className="wide"><span>{t('Remarks')}</span><b>{data.remarks}</b></div>}
        </div>
      </section>

      {photos.length > 0 && (
        <section className="rc-box">
          <h4>{t('Article photos')}</h4>
          <div className="rc-photos">
            {photos.map((it, i) => <figure key={i}><img src={it.photo} alt="" /><figcaption>{it.description}</figcaption></figure>)}
          </div>
        </section>
      )}

      <p className="rc-note">{t('The articles above are received as pledge for the loan amount stated. Bring this receipt when redeeming.')}</p>
      <footer className="rc-sign">
        <div><span />{t('Signature of pledger')}</div>
        <div><span />{t('For {name}', { name: co.companyName || 'Amman Bankers' })}</div>
      </footer>
    </div>
  );
}
