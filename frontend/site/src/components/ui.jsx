import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { fmtDate, toneOf, TONES } from './hooks.js';
import { LINKS } from '../data/site.js';
import './Button.css'; import './Navbar.css'; import './Footer.css'; import './SectionHeading.css'; import './PersonCard.css'; import './Reveal.css';


const toneFromText = (t = '') => toneOf(t.length);
/** @type {(props: any) => any} */
export const EmptyState = ({ title, hint }) => (
  <div className="empty" role="status"><p><strong>{title}</strong></p>{hint && <p>{hint}</p>}</div>
);
/** @type {(props: any) => any} */
export const SectionHeading = ({ title, text, to, cta }) => (
  <div className={`section-heading${to ? ' section-heading--row' : ''}`}>
    <h2 className="section-heading__title">{title}</h2>
    {text && <p className="section-heading__text">{text}</p>}
    {to && <Link className="section-heading__link" to={to}>{cta}</Link>}
  </div>
);
/** @type {(props: any) => any} */
export const Button = ({ href, to, ghost, secondary, children }) => {
  const cls = `btn ${ghost ? 'btn--ghost' : secondary ? 'btn--secondary' : 'btn--primary'}`;
  return to ? <Link className={cls} to={to}>{children}</Link> : <a className={cls} href={href} rel="noopener noreferrer">{children}</a>;
};

export function Reveal({ children }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return setSeen(true);
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`reveal${seen ? ' is-visible' : ''}`}>{children}</div>;
}
/** @type {(props: any) => any} */
export const PersonCard = ({ p, i = 0 }) => {
  const name = `${p.firstName} ${p.lastName}`;
  return (
    <li className={`person ${toneOf(i)}`}>
      <div className="person__avatar">
        {p.avatarUrl ? <img src={p.avatarUrl} alt={name} width="96" height="96" loading="lazy" /> : p.firstName?.[0]}
      </div>
      <p className="person__name">{name}</p>
      <p className="person__title">{p.title}</p>
    </li>
  );
};
/** @type {(props: any) => any} */
export const EventCard = ({ e }) => (
  <article className={`card ${toneFromText(e.title)}`}>
    <img className="card__img" src={e.bannerUrl} alt="" width="1280" height="320" loading="lazy" />
    <div className="card__body">
      <h3 className="card__title"><Link to={`/etkinlikler/${e.slug}`}>{e.title}</Link></h3>
      <p className="card__meta">{fmtDate(e.startDate)}</p>
      {e.descriptionShort && <p>{e.descriptionShort}</p>}
    </div>
  </article>
);
/** @type {(props: any) => any} */
export const PostCard = ({ p }) => (
  <article className={`card ${toneFromText(p.title)}`}>
    {p.coverImageUrl && <img className="card__img" src={p.coverImageUrl} alt="" width="1280" height="320" loading="lazy" />}
    <div className="card__body">
      <h3 className="card__title"><Link to={`/blog/${p.slug}`}>{p.title}</Link></h3>
      <p className="card__meta">{p.type === 'ANNOUNCEMENT' ? 'Duyuru' : 'Yazı'} · {fmtDate(p.createdAt)}</p>
      <p>{p.summary}</p>
    </div>
  </article>
);
/** @type {(props: any) => any} */
export const Gallery = ({ items = [] }) => items.length === 0 ? null : (
  <ul className="gallery">
    {items.map((g) => <li key={g._id}><img src={g.thumbUrl} alt={g.alt || ''} width="480" height="480" loading="lazy" /></li>)}
  </ul>
);
/** @type {(props: any) => any} */

export const Pager = ({ p, onPage }) => !p || p.totalPages <= 1 ? null : (
  <nav className="pager" aria-label="Sayfalama">
    <button className="btn btn--ghost btn--sm" disabled={!p.hasPrevPage} onClick={() => onPage(p.currentPage - 1)}>Önceki</button>
    <span className="card__meta">{p.currentPage} / {p.totalPages}</span>
    <button className="btn btn--ghost btn--sm" disabled={!p.hasNextPage} onClick={() => onPage(p.currentPage + 1)}>Sonraki</button>
  </nav>
);
/** @type {(props: any) => any} */
export const Async = ({ s, children }) => s.loading ? <p role="status">Yükleniyor…</p> : s.error ? <EmptyState title="İçerik yüklenemedi" hint="Lütfen sayfayı yenileyin." /> : children(s.data);

export function Layout() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const link = ({ isActive }) => `navbar__link${isActive ? ' active' : ''}`;
  return (
    <>
      <a className="skip-link" href="#main">İçeriğe geç</a>
      <header className="navbar"><div className="container navbar__inner">
        <Link className="navbar__brand" to="/" onClick={close}>
          <span className="navbar__dots" aria-hidden="true">{TONES.map((t) => <i key={t} className={`tone--${t}`} />)}</span>
          GDGoC Pamukkale University
        </Link>
        <button className="navbar__toggle" aria-expanded={open} aria-controls="menu" aria-label="Menüyü aç/kapat" onClick={() => setOpen((o) => !o)}>
          <span className="navbar__bars" />
        </button>
        <nav id="menu" className={`navbar__menu${open ? ' is-open' : ''}`} aria-label="Ana menü">
          <NavLink className={link} to="/" end onClick={close}>Ana sayfa</NavLink>
          <NavLink className={link} to="/etkinlikler" onClick={close}>Etkinlikler</NavLink>
          <NavLink className={link} to="/blog" onClick={close}>Blog</NavLink>
          <a className="navbar__link" href="/hackathon">Hackathon</a>
        </nav>
      </div></header>
      <main id="main"><Outlet /></main>
      <footer className="footer"><div className="container footer__inner">
        <p className="footer__name">GDG on Campus Pamukkale University</p>
        <p className="footer__socials"><a href={LINKS.instagram}>Instagram</a><a href={LINKS.linkedin}>LinkedIn</a><a href={LINKS.bevy}>Bevy</a></p>
      </div></footer>
    </>
  );
}
