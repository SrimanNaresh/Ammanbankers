import { useT } from '../i18n.jsx';

const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length === 10 ? `${d}T00:00:00` : d);
  return Number.isNaN(x.getTime()) ? '—' : `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()}`;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtId = (type, no) => (type === 'Aadhaar' && /^\d{12}$/.test(no || '') ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : no);

// Pledge receipt: shown on the Summary tab and used as the printed page.
// data: { loanNo, loanDate, dueDate, redeemMonths, customer, items: [{ metalType, description, qty, weight (incl. deduction), photo }], totalStone,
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
  const docs = (c.documents || []).filter(Boolean);
  const hasAtt = docs.length > 0 || photos.length > 0; // the pledger's own photo is not printed

  return (
    <div className="receipt">
      <header className="rc-head">
        {co.logo && <img className="rc-logo" src={co.logo} alt="" />}
        <div className="rc-co">
          <h2>{co.companyName || 'Amman Bankers'}</h2>
          {co.tagline && <p className="rc-tag">{co.tagline}</p>}
          {coAddr && <p>{coAddr}</p>}
          {coContact && <p>{coContact}</p>}
          {co.gstin && <p>GSTIN: {co.gstin}</p>}
        </div>
        <div className="rc-form">
          <b>Form F</b>
          {co.licenseNo && <span>L. No. {co.licenseNo}</span>}
        </div>
      </header>
      <p className="rc-pledge-line">அடியிற்கண்ட சாமான்கள் எங்களிடம் அடகு வைக்கப்பட்டிருக்கின்றன.</p>

      <div className="rc-title">
        <h3>{t('Pledge Receipt')}{data.draft && <span className="rc-draft">{t('Not saved yet')}</span>}</h3>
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
          <thead><tr><th>#</th><th>{t('Type')}</th><th>{t('Article description')}</th><th className="num">{t('Qty')}</th><th className="num">{t('Weight incl. deduction')}</th></tr></thead>
          <tbody>
            {items.length ? items.map((it, i) => (
              <tr key={i}><td>{i + 1}</td><td>{it.metalType ? t(it.metalType) : '—'}</td><td>{it.description}</td><td className="num">{it.qty || 1}</td><td className="num">{wt(it.weight)}</td></tr>
            )) : <tr><td colSpan={5} className="rc-empty">{t('No articles entered yet.')}</td></tr>}
          </tbody>
          <tfoot>
            <tr><td colSpan={3}>{t('No. of articles (urupadi)')}: <b>{data.itemCount || '—'}</b></td><td className="num">{t('Gross weight')}</td><td className="num"><b>{wt(data.totalWeight)}</b></td></tr>
            <tr><td colSpan={3} /><td className="num">{t('Stone weight')}</td><td className="num"><b>{Number(data.totalStone) > 0 ? wt(Number(data.totalStone)) : '—'}</b></td></tr>
            <tr><td colSpan={3} /><td className="num">{t('Net weight')}</td><td className="num"><b>{wt(Math.max(0, Math.round(((Number(data.totalWeight) || 0) - (Number(data.totalStone) || 0)) * 1000) / 1000))}</b></td></tr>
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

      {hasAtt && (
        <section className="rc-box rc-att">
          <h4>{t('Attachments')}</h4>
          {docs.length > 0 && (
            <div className="rc-att-group">
              <h5>{t('Pledger')}</h5>
              <div className="rc-photos">
                {docs.map((d, i) => (
                  <figure key={i} className="rc-doc"><img src={d} alt="" />
                    <figcaption>{docs.length > 1 ? t('ID proof photo {n}', { n: i + 1 }) : t('ID proof')}</figcaption></figure>
                ))}
              </div>
            </div>
          )}
          {photos.length > 0 && (
            <div className="rc-att-group">
              <h5>{t('Article photos')}</h5>
              <div className="rc-photos">
                {photos.map((it) => <figure key={items.indexOf(it)}><img src={it.photo} alt="" /><figcaption>{items.indexOf(it) + 1}. {it.description}</figcaption></figure>)}
              </div>
            </div>
          )}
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
