import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getEvents, getEvent, getTeam, getPosts, getPost } from '../api/index.js';
import { useAsync, useSeo, fmtDate, toneOf } from '../components/hooks.js';
import {  Async, Button, EmptyState, EventCard, Gallery, Pager, PersonCard, PostCard, SectionHeading } from '../components/ui.jsx';
import { Markdown, SafeHtml } from '../components/Safe.jsx';
import { LINKS, STATS } from '../data/site.js';

const Grid = ({ items, render, empty }) => items.length ? <div className="grid">{items.map(render)}</div> : <EmptyState title={empty} />;

export function Home() {
  useSeo({ title: null, description: 'GDG on Campus Pamukkale University: etkinlikler, yazılar ve ekip.' });
  const up = useAsync(() => getEvents({ when: 'upcoming', limit: 3 }), []);
  const past = useAsync(() => getEvents({ when: 'past', limit: 4 }), []);
  const posts = useAsync(() => getPosts({ limit: 3 }), []);
  const team = useAsync(() => getTeam(), []);
  return (
    <>
      <section className="hero"><div className="container hero__inner">
        <div>
          <h1 className="hero__title">Pamukkale'de geliştiricilerin topluluğu</h1>
          <p className="hero__text">Etkinlikler düzenliyor, birlikte öğreniyor ve üretiyoruz.</p>
          <Button to="/etkinlikler">Etkinlikleri gör</Button>
        </div>
        <img className="hero__img" src="/gdg-logo.png" alt="" width="447" height="447" />
      </div></section>
      <section className="section"><div className="container">
        <SectionHeading title="Yaklaşan etkinlikler" to="/etkinlikler" cta="Tümü" />
        <Async s={up}>{(r) => <Grid items={r.data} empty="Yaklaşan etkinlik yok" render={(e) => (
          <div key={e._id}><EventCard e={e} /><p className="card__cta"><a href={e.bevyUrl} rel="noopener noreferrer">Bevy'de kayıt ol</a></p></div>)} />}</Async>
      </div></section>
      <section className="section section--alt"><div className="container">
        <SectionHeading title="Son yazılar ve duyurular" to="/blog" cta="Tümü" />
        <Async s={posts}>{(r) => <Grid items={r.data} empty="Henüz yazı yok" render={(p) => <PostCard key={p.slug} p={p} />} />}</Async>
      </div></section>
      <section className="section"><div className="container">
        <SectionHeading title="Geçmiş etkinlikler" to="/etkinlikler?sekme=gecmis" cta="Tümü" />
        <Async s={past}>{(r) => <Grid items={r.data} empty="Geçmiş etkinlik yok" render={(e) => <EventCard key={e._id} e={e} />} />}</Async>
      </div></section>
      <section className="section section--alt"><div className="container">
        <SectionHeading title="Sayılarla topluluk" />
        <div className="stats">{STATS.map((s, i) => <div className={`stat ${toneOf(i)}`} key={s.label}><strong>{s.value}</strong>{s.label}</div>)}</div>
      </div></section>
      <section className="section"><div className="container">
        <SectionHeading title="Ekibimiz" />
        <Async s={team}>{(r) => r.data.length ? <ul className="grid grid--people">{r.data.map((p, i) => <PersonCard key={`${p.firstName}${p.lastName}${p.title}`} p={p} i={i} />)}</ul> : <EmptyState title="Ekip bilgisi yok" />}</Async>
      </div></section>
      <section className="section section--alt"><div className="container">
        <SectionHeading title="Bize katıl" />
        <p>Duyurular ve sohbet için WhatsApp topluluğumuza katıl.</p>
        <div className="stack"><Button href={LINKS.whatsapp}>WhatsApp topluluğuna katıl</Button><Button ghost href={LINKS.instagram}>Instagram</Button></div>
      </div></section>
    </>
  );
}

export function Events() {
  useSeo({ title: 'Etkinlikler', description: 'Yaklaşan ve geçmiş GDGoC Pamukkale University etkinlikleri.' });
  const [when, setWhen] = useState('upcoming');
  const [page, setPage] = useState(1);
  const s = useAsync(() => getEvents({ when, page, limit: 6 }), [when, page]);
  return (
    <section className="section"><div className="container">
      <h1>Etkinlikler</h1>
      <div className="tabs" role="tablist">
        {[['upcoming', 'Yaklaşan'], ['past', 'Geçmiş']].map(([k, l]) => (
          <button key={k} role="tab" className="tab" aria-selected={when === k} onClick={() => { setWhen(k); setPage(1); }}>{l}</button>))}
      </div>
      <Async s={s}>{(r) => <><Grid items={r.data} empty="Bu listede etkinlik yok" render={(e) => <EventCard key={e._id} e={e} />} /><Pager p={r.pagination} onPage={setPage} /></>}</Async>
    </div></section>
  );
}

export function EventDetail() {
  const { slug } = useParams();
  const s = useAsync(() => getEvent(slug), [slug]);
  const e = s.data?.data;
  useSeo({ title: e?.title, description: e?.descriptionShort, image: e?.bannerUrl });
  return (
    <section className="section"><div className="container">
      <Async s={s}>{({ data: e }) => (
        <>
          <h1>{e.title}</h1><p className="card__meta">{fmtDate(e.startDate)}</p>
          <img className="banner" src={e.bannerUrl} alt="" width="2560" height="640" />
          <SafeHtml html={e.descriptionHtml} />
          <p><Button href={e.bevyUrl}>Bevy'de görüntüle</Button></p>
          {e.recapBody && <><h2>Etkinlik özeti</h2><Markdown text={e.recapBody} /></>}
          {e.gallery?.length > 0 && <><h2>Galeri</h2><Gallery items={e.gallery} /></>}
          {e.links?.length > 0 && <><h2>Bağlantılar</h2><ul>{e.links.map((l) => <li key={l.url}><a href={l.url} rel="noopener noreferrer">{l.label}</a></li>)}</ul></>}
        </>)}</Async>
    </div></section>
  );
}

export function Blog() {
  useSeo({ title: 'Blog', description: 'Topluluktan yazılar ve duyurular.' });
  const [page, setPage] = useState(1);
  const s = useAsync(() => getPosts({ page, limit: 6 }), [page]);
  return (
    <section className="section"><div className="container">
      <h1>Blog</h1>
      <Async s={s}>{(r) => <><Grid items={r.data} empty="Henüz yazı yok" render={(p) => <PostCard key={p.slug} p={p} />} /><Pager p={r.pagination} onPage={setPage} /></>}</Async>
    </div></section>
  );
}

export function BlogPost() {
  const { slug } = useParams();
  const s = useAsync(() => getPost(slug), [slug]);
  const p = s.data?.data;
  useSeo({ title: p?.title, description: p?.summary, image: p?.coverImageUrl });
  return (
    <section className="section"><div className="container">
      <Async s={s}>{({ data: p }) => (<><h1>{p.title}</h1><p className="card__meta">{fmtDate(p.createdAt)}</p><Markdown text={p.body} /></>)}</Async>
    </div></section>
  );
}

export const NotFound = () => (
  <section className="section"><div className="container"><EmptyState title="Sayfa bulunamadı" hint="Adresi kontrol edin ya da ana sayfaya dönün." /><p><Link to="/">Ana sayfa</Link></p></div></section>
);
