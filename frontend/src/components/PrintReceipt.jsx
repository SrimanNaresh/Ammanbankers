import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import LoanReceipt from './LoanReceipt.jsx';

// Puts the pledge receipt on the page, opens the print dialog, and calls onDone when printing is finished
export default function PrintReceipt({ data, company, wt, onDone }) {
  useEffect(() => {
    window.addEventListener('afterprint', onDone, { once: true });
    const tm = setTimeout(() => window.print(), 250);
    return () => { clearTimeout(tm); window.removeEventListener('afterprint', onDone); };
  }, [onDone]);
  return createPortal(<div className="print-root"><LoanReceipt data={data} company={company} wt={wt} /></div>, document.body);
}
