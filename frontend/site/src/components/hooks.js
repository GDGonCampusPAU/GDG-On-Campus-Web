import { useEffect, useState } from 'react';

/** @param {() => Promise<any>} fn @param {any[]} deps */
export function useAsync(fn, deps) {
  const key = JSON.stringify(deps);
  const [result, setResult] = useState(/** @type {{ key: string | null, data: any, error: any }} */ ({ key: null, data: null, error: null }));
  useEffect(() => {
    let live = true;
    fn().then(
      (data) => live && setResult({ key, data, error: null }),
      (error) => live && setResult({ key, data: null, error }),
    );
    return () => { live = false; };
    // fn is a new closure on every render; the request is identified by key only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = result.key === key;
  return { loading: !current, data: current ? result.data : null, error: current ? result.error : null };
}

/** @param {any} o */
export function useSeo({ title, description, image }) {
  useEffect(() => {
    document.title = title ? `${title} | GDGoC Pamukkale University` : 'GDG on Campus Pamukkale University';
    const set = (sel, attr, key, val) => {
      if (!val) return;
      let el = document.head.querySelector(sel);
      if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
      el.setAttribute('content', val);
    };
    set('meta[name=description]', 'name', 'description', description);
    set('meta[property="og:title"]', 'property', 'og:title', title);
    set('meta[property="og:description"]', 'property', 'og:description', description);
    set('meta[property="og:image"]', 'property', 'og:image', image);
  }, [title, description, image]);
}

export const fmtDate = (d) => new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
export const TONES = ['blue', 'green', 'yellow', 'red'];
export const toneOf = (i) => `tone--${TONES[Math.abs(i) % 4]}`;