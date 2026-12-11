import { useEffect, useState } from 'react';

let cache = null;
const subs = new Set();
export async function refreshBrand() {
  try {
    const r = await fetch('/api/company/brand');
    cache = r.ok ? await r.json() : {};
    localStorage.setItem('ab_brand', JSON.stringify(cache));
  } catch { /* offline: keep last known */ }
  subs.forEach((f) => f(cache));
}
export function useBrand() {
  const [b, setB] = useState(() => cache || (() => { try { return JSON.parse(localStorage.getItem('ab_brand')) || {}; } catch { return {}; } })());
  useEffect(() => { subs.add(setB); if (!cache) refreshBrand(); return () => subs.delete(setB); }, []);
  return {
    name: b.companyName || 'Amman Bankers',
    tagline: b.tagline || 'Jewel Loans · Collections',
    logo: b.logo || '/favicon.svg',
  };
}
