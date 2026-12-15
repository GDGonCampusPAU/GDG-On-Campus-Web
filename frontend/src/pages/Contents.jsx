import { useState } from 'react'
import PanelLayout from '../components/layout/PanelLayout.jsx'
import EventsTab from '../components/contents/EventsTab.jsx'
import PostsTab from '../components/contents/PostsTab.jsx'

const TABS = [['events', 'Etkinlikler'], ['posts', 'Yazılar']]

export default function Contents({ session, onLogout, onUnauthorized }) {
  const { token, user } = session
  const [active, setActive] = useState('events')

  return (
    <PanelLayout user={user} onLogout={onLogout} title="İçerikler">
      <div role="tablist" aria-label="İçerik türü" className="toolbar">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={active === key} className={`btn ${active === key ? '' : 'btn--outline'}`} onClick={() => setActive(key)}>
            {label}
          </button>
        ))}
      </div>
      {active === 'events' ? <EventsTab token={token} onUnauthorized={onUnauthorized} /> : <PostsTab token={token} onUnauthorized={onUnauthorized} />}
    </PanelLayout>
  )
}
