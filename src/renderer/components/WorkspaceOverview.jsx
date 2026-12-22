import { CalendarDays, MessageCircle, Phone, Users, Bell, Settings, ShoppingBag, Package, Gauge } from "lucide-react";
export default function WorkspaceOverview({profile, messageUnread=0, unread=0, onSelect, activeCall, web}){
  const items=[
    ["messages","Messages",messageUnread?messageUnread+" unread":"Direct and group conversations",MessageCircle],
    ["calls","Calls",activeCall?"Call in progress":"Choose a conversation or join an active call",Phone],
    ["friends","Friends","Exact username search and trusted connections",Users],
    ["meetups","Meetups","Compare availability and make plans",CalendarDays],
    ["notifications","Notifications",unread?unread+" unread":"Crew updates and invitations",Bell],
    ["settings","Settings","Account, privacy, audio and appearance",Settings]
  ];
  return <main className="page workspace-overview"><header className="page-header"><div><span className="eyebrow">CrewDeck</span><h1>Welcome back, {profile?.username||"crew member"}.</h1><p>Everything you need to catch up with your crew.</p></div></header>
    <div className="workspace-overview-grid">{items.map(([key,title,desc,Icon])=><button type="button" className="workspace-overview-card" key={key} onClick={()=>onSelect(key)}><Icon aria-hidden="true"/><span><strong>{title}</strong><small>{desc}</small></span></button>)}</div>
    {web&&<><div className="workspace-overview-grid"><a className="workspace-overview-card" href="/Orders.html" target="_blank" rel="noopener"><Package aria-hidden="true"/><span><strong>Orders & downloads</strong><small>View purchases, receipts and downloads</small></span></a><a className="workspace-overview-card" href="/Store.html" target="_blank" rel="noopener"><ShoppingBag aria-hidden="true"/><span><strong>Store</strong><small>Browse products and purchases</small></span></a>{profile?.rank?.toLowerCase()==="captain"&&<a className="workspace-overview-card" href="/CaptainPanel.html" target="_blank" rel="noopener"><Gauge aria-hidden="true"/><span><strong>Website administration</strong><small>Manage store catalog, fulfillment and website content</small></span></a>}</div><a className="button secondary" href="/CrewDeckDownload.html">Get the Windows app</a></>}
  </main>
}
