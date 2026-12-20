import { useT } from '../i18n.jsx';

const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).length === 10 ? `${d}T00:00:00` : d);
  return Number.isNaN(x.getTime()) ? '—' : `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()}`;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// weight (grams, 3 decimals) -> the g and mg cells of the articles table
const gmg = (w) => { const m = Math.round((Number(w) || 0) * 1000); return [String(Math.floor(m / 1000)), String(m % 1000).padStart(3, '0')]; };
const r3 = (n) => Math.round(n * 1000) / 1000;
const fmtId = (type, no) => (type === 'Aadhaar' && /^\d{12}$/.test(no || '') ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : no);

// Pledge receipt: shown on the Summary tab and used as the printed page.
// data: { loanNo, loanDate, dueDate, redeemMonths, customer, items: [{ metalType, description, qty, weight (incl. deduction), stoneWeight, photo }], totalStone,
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
  // Attachments: the article photos only. The pledger's ID proof is not printed; the pledger's own photo is in the Pledger box.
  const hasAtt = photos.length > 0;

  return (
    <div className="receipt">
      <div className="rc-watermark" aria-hidden="true"><span>{co.companyName || 'Amman Bankers'}</span></div>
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

      <section className="rc-box rc-pledger-box">
        {/* three columns: name, relation, mobile, ID | address, nominee | photo (as high as the heading and the lines) */}
        <div className="rc-pledger">
        <h4>{t('Pledger')}</h4>
        <div className="rc-grid">
          <div><span>{t('Name')}</span><b>{c.customerName || '—'} {c.code && <small>({c.code})</small>}</b></div>
          <div><span>{t('Relation')}</span><b>{c.relationName ? `${c.relationType || ''} ${c.relationName}`.trim() : '—'}</b></div>
          <div><span>{t('Mobile')}</span><b>{c.mobile || '—'}</b></div>
          <div><span>{c.idProofType ? t(c.idProofType) : t('ID proof')}</span><b>{c.idProofNo ? fmtId(c.idProofType, c.idProofNo) : '—'}</b></div>
        </div>
        <div className="rc-grid">
          <div><span>{t('Address')}</span><b>{addr || '—'}</b></div>
          {c.nomineeName && <div><span>{t('Nominee')}</span><b>{c.nomineeName}{c.nomineeRelation ? ` (${t(c.nomineeRelation)})` : ''}</b></div>}
        </div>
        {c.photo && <img className="rc-cust-photo" src={c.photo} alt={t('Pledger photo')} />}
        </div>
      </section>

      <section className="rc-box">
        <h4>{t('Pledged articles')}</h4>
        {/* same pattern as the loan form: Weight incl. deduction, Stone weight and Net weight, each as g | mg columns;
            one Total row: Gross (total weight), Stone and Net weight */}
        <table className="rc-table rc-wt-table">
          <thead>
            <tr>
              <th rowSpan={2} className="c">#</th><th rowSpan={2}>{t('Type')}</th><th rowSpan={2}>{t('Article description')}</th><th rowSpan={2} className="c">{t('Qty')}</th>
              <th colSpan={2} className="c">{t('Weight incl. deduction')}</th><th colSpan={2} className="c">{t('Stone weight')}</th><th colSpan={2} className="c">{t('Net weight')}</th>
            </tr>
            <tr className="rc-units">{[0, 1, 2].map((k) => [<th key={`g${k}`} className="c">{t('g')}</th>, <th key={`m${k}`} className="c">{t('mg')}</th>])}</tr>
          </thead>
          <tbody>
            {items.length ? items.map((it, i) => {
              const w = Number(it.weight) || 0; const st = Number(it.stoneWeight) || 0;
              return (
                <tr key={i}>
                  <td className="c">{i + 1}</td><td>{it.metalType ? t(it.metalType) : '—'}</td><td>{it.description}</td><td className="c">{it.qty || 1}</td>
                  {[w, st, Math.max(0, r3(w - st))].flatMap((x, k) => gmg(x).map((v, j) => <td key={`${k}${j}`} className="num">{v}</td>))}
                </tr>
              );
            }) : <tr><td colSpan={10} className="rc-empty">{t('No articles entered yet.')}</td></tr>}
          </tbody>
          <tfoot>
            {(() => {
              const gross = Number(data.totalWeight) || 0; const stone = Number(data.totalStone) || 0;
              return (
                <tr>
                  <td colSpan={3}>{t('No. of articles (urupadi)')}: <b>{data.itemCount || '—'}</b></td><td className="c"><b>{t('Total')}</b></td>
                  {[gross, stone, Math.max(0, r3(gross - stone))].flatMap((x, k) => gmg(x).map((v, j) => <td key={`${k}${j}`} className="num"><b>{v}</b></td>))}
                </tr>
              );
            })()}
          </tfoot>
        </table>
      </section>

      <section className="rc-box rc-amount">
        {/* three columns: amount, in words (45%) | redemption period, date (20%) | remarks (35%) */}
        <div className="rc-grid">
          <div className="rc-col">
            <div><span>{t('Loan amount')}</span><b className="rc-big">{data.principal ? inr(data.principal) : '—'}</b></div>
            {data.words && <div><span>{t('Amount in words')}</span><b>{data.words}</b></div>}
          </div>
          <div className="rc-col">
            <div><span>{t('Agreed redemption period')}</span><b>{data.redeemMonths ? t(Number(data.redeemMonths) === 1 ? '{n} month' : '{n} months', { n: data.redeemMonths }) : t('Custom date')}</b></div>
            <div><span>{t('Agreed redemption date')}</span><b>{fmtDate(data.dueDate)}</b></div>
          </div>
          <div className="rc-col">
            {data.remarks && <div><span>{t('Remarks')}</span><b>{data.remarks}</b></div>}
          </div>
        </div>
      </section>

      {hasAtt && (
        <section className="rc-box rc-att">
          <h4>{t('Attachments')} <small>({t('Article photos')})</small></h4>
          {photos.length > 0 && (
            <div className="rc-att-group">
              <div className="rc-photos">
                {photos.map((it) => <figure key={items.indexOf(it)}><img src={it.photo} alt="" /><figcaption>{items.indexOf(it) + 1}. {it.description}</figcaption></figure>)}
              </div>
            </div>
          )}
        </section>
      )}

      <p className="rc-note">{t('The articles above are received as pledge for the loan amount stated. Bring this receipt when redeeming.')}</p>
      {co.notes?.length > 0 && (
        <section className="rc-notes">
          <h4>{t('Notes')}</h4>
          <ol>{co.notes.map((n, i) => <li key={i}>{n}</li>)}</ol>
        </section>
      )}
      <footer className="rc-sign">
        <div><span />{t('Signature of pledger')}</div>
        <div><span />{t('For {name}', { name: co.companyName || 'Amman Bankers' })}</div>
      </footer>
    </div>
  );
}
