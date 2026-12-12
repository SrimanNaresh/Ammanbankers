import { useLayoutEffect, useRef, useState } from 'react';

const PAGE = 794; // A4 width in CSS pixels (210 mm at 96 dpi)

// Shows its child (the pledge receipt) as a full A4 page. On narrow screens the page is laid out at
// A4 width and scaled down to fit, so a phone shows the same page as a PC, only smaller.
export default function ReceiptPaper({ children }) {
  const outer = useRef(null);
  const page = useRef(null);
  const [fit, setFit] = useState({ scale: 1, height: 'auto' });

  useLayoutEffect(() => {
    const measure = () => {
      if (!outer.current || !page.current) return;
      const cs = getComputedStyle(outer.current);
      const room = outer.current.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const scale = Math.min(1, room / PAGE);
      setFit({ scale, height: page.current.offsetHeight * scale });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(outer.current);
    ro.observe(page.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="receipt-paper" ref={outer}>
      <div className="rp-fit" style={{ height: fit.height, width: fit.scale < 1 ? PAGE * fit.scale : undefined }}>
        <div className="rp-page" ref={page} style={fit.scale < 1 ? { transform: `scale(${fit.scale})` } : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
