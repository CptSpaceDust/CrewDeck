import { useEffect, useMemo, useState } from "react";
import { Heart, Save, Sparkles } from "lucide-react";
import { loadSupporterPreferences, saveSupporterPreferences, supporterDefaults } from "../lib/supporterPreferences";

const groups = [
  ["Profile & identity", [
    ["profile_border", "Profile border", ["aurora","cosmic","starlight"]], ["profile_pattern", "Background pattern", ["stars","orbit","grid"]],
    ["profile_accent", "Accent color", ["cyan","violet","emerald"]], ["status_icon", "Status icon", ["sparkle","comet","headphones"]],
    ["entrance_animation", "Entrance animation", ["fade","rise","none"]],
  ]],
  ["Interface & messaging", [
    ["navigation_style", "Navigation style", ["glass","solid","compact"]], ["loading_animation", "Loading animation", ["orbit","pulse","none"]],
    ["interface_sound", "Interface sounds", ["standard","soft","off"]], ["message_gradient", "Message gradient", ["cyan","violet","sunset"]],
    ["chat_background", "Chat background", ["stars","nebula","solid"]], ["typing_indicator", "Typing indicator", ["dots","comet","wave"]],
    ["message_send_animation", "Send animation", ["pop","trail","none"]], ["timestamp_style", "Timestamp style", ["standard","compact","detailed"]],
    ["date_divider_style", "Date divider", ["line","glow","label"]], ["unread_style", "Unread indicator", ["dot","pill","glow"]],
    ["reaction_style", "Reaction style", ["soft","spark","orbit"]], ["notification_center_theme", "Notification center", ["mission","nebula","minimal"]],
  ]],
  ["Calls, calendar & community", [
    ["ringtone_pack", "Ringtone pack", ["standard","soft","retro"]], ["call_theme", "Call theme", ["mission","nebula","minimal"]],
    ["call_background", "Call background", ["stars","orbit","solid"]], ["calendar_skin", "Calendar skin", ["mission","starlight","minimal"]],
    ["event_card_style", "Event cards", ["glass","ticket","compact"]], ["invitation_style", "Invitation design", ["mission","postcard","minimal"]],
    ["community_entrance", "Community entrance", ["fade","rise","none"]], ["activity_card_style", "Activity cards", ["glass","outlined","compact"]],
  ]],
];

const pretty = value => value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");

export default function SupporterCustomization({ user }) {
  const [active, setActive] = useState(false); const [tier, setTier] = useState("");
  const [values, setValues] = useState(supporterDefaults); const [message, setMessage] = useState("Loading supporter access…"); const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; loadSupporterPreferences(user.id).then(result => { if (!live) return; setActive(result.active); setTier(result.entitlement?.tier || ""); setValues(result.preferences); setMessage(result.active ? "Choices sync with web CrewDeck." : "Saved supporter choices are preserved. Renew support to change or use them."); }).catch(error => live && setMessage(error.message)); return () => { live = false; }; }, [user.id]);
  const previewClass = useMemo(() => `supporter-style-preview border-${values.profile_border} pattern-${values.profile_pattern} accent-${values.profile_accent} ${values.high_contrast ? "high-contrast" : ""}`, [values]);
  async function save(event) { event.preventDefault(); setBusy(true); setMessage("Saving across CrewDeck…"); try { const saved = await saveSupporterPreferences(values, active); setValues({ ...supporterDefaults, ...saved }); setMessage(active ? "Saved across desktop and web CrewDeck." : "Accessibility settings saved. Paid cosmetics remain locked."); } catch (error) { setMessage(error.message); } finally { setBusy(false); } }
  const change = (key, value) => setValues(current => ({ ...current, [key]: value }));
  return <section className={`panel supporter-customization-center ${active ? "" : "is-locked"}`}>
    <header><div className="section-icon"><Sparkles/></div><div><span>SUPPORTER CUSTOMIZATION</span><h2>Make CrewDeck yours</h2><p>Accessibility choices override decorative motion and sound.</p></div><strong><Heart/>{active ? `${pretty(tier)} active` : "Locked"}</strong></header>
    <div className={previewClass}><div className="supporter-preview-avatar">C</div><div><small>✦ ONLINE</small><h3>Live preview</h3><p>Your border, pattern, accent, and message style appear here.</p><span className={`supporter-preview-bubble gradient-${values.message_gradient}`}>CrewDeck, your way.</span></div></div>
    <form onSubmit={save}>
      <fieldset disabled={!active || busy}>{groups.map(([title, fields]) => <section className="supporter-option-group" key={title}><h3>{title}</h3><div>{fields.map(([key,label,options]) => <label key={key}>{label}<select value={values[key]} onChange={event => change(key,event.target.value)}>{options.map(option => <option key={option} value={option}>{pretty(option)}</option>)}</select></label>)}</div></section>)}</fieldset>
      <fieldset disabled={busy}><section className="supporter-option-group"><h3>Accessibility · available to everyone</h3><div className="supporter-accessibility-options">{[["reduced_motion","Reduce motion"],["high_contrast","High contrast"],["mute_sounds","Mute decorative sounds"]].map(([key,label]) => <label className="check-field" key={key}><input type="checkbox" checked={Boolean(values[key])} onChange={event => change(key,event.target.checked)}/><span>{label}</span></label>)}</div></section></fieldset>
      <div className="supporter-save-row"><p className="form-message">{message}</p><button className="button primary" disabled={busy}><Save/>{busy ? "Saving…" : active ? "Save supporter style" : "Save accessibility"}</button></div>
    </form>
  </section>;
}
