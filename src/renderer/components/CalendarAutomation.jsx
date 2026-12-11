import { useEffect, useRef, useState } from "react";
import { CalendarSync, QrCode, ScanLine, Unplug } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "../lib/supabase";
import { localTimeZoneName } from "../lib/time";
import { parseIcsAvailability } from "../lib/icsImport";

async function invoke(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = data?.error || "";
    if (!message && error.context instanceof Response) {
      try {
        const payload = await error.context.clone().json();
        message = payload?.error || "";
      } catch {}
    }
    throw new Error(message || error.message || "Calendar request failed.");
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
function readFile(file) {
  if (!file?.type?.startsWith("image/")) throw new Error("Choose a schedule image.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Schedule images can be up to 10 MB.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("That image could not be read."));
    reader.readAsDataURL(file);
  });
}
function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("That image could not be prepared."));
    image.src = source;
  });
}
async function adjustedImageData(file, rotation = 0, cropPercent = 0) {
  const source = await readFile(file);
  const image = await loadImage(source);
  const crop = Math.max(0, Math.min(30, Number(cropPercent) || 0)) / 100;
  const sx = image.naturalWidth * crop;
  const sy = image.naturalHeight * crop;
  const sw = image.naturalWidth - sx * 2;
  const sh = image.naturalHeight - sy * 2;
  if (sw < 80 || sh < 80) throw new Error("That crop leaves too little of the schedule visible.");
  const turns = ((Number(rotation) || 0) % 360 + 360) % 360;
  const sideways = turns === 90 || turns === 270;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sideways ? sh : sw);
  canvas.height = Math.round(sideways ? sw : sh);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(turns * Math.PI / 180);
  context.drawImage(image, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
  return canvas.toDataURL("image/jpeg", .92);
}
function AvailabilityPreview({ rows = [] }) {
  const now = new Date();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(now));
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const dayCount = new Date(year, monthIndex + 1, 0).getDate();
  const selectedItems = rows.filter((row) => row.indefinite || row.block_date === selectedDate);
  return (
    <div className="calendar-private-preview">
      <header className="private-calendar-header">
        <button type="button" className="button ghost private-calendar-nav" aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>‹</button>
        <strong>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
        <button type="button" className="button ghost private-calendar-nav" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>›</button>
      </header>
      <div className="private-calendar-weekdays" aria-hidden="true">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="private-calendar-grid">
        {Array.from({ length: 42 }, (_, cell) => {
          const day = cell - firstWeekday + 1;
          if (day < 1 || day > dayCount) return <span className="private-calendar-day empty" key={`empty-${cell}`} />;
          const key = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const items = rows.filter((row) => row.indefinite || row.block_date === key);
          const allDay = items.some((item) => item.all_day || item.indefinite);
          const classes = ["private-calendar-day", allDay ? "offline" : items.length ? "partial" : "", selectedDate === key ? "selected" : ""].filter(Boolean).join(" ");
          return <button type="button" className={classes} key={key} aria-pressed={selectedDate === key} aria-label={`${new Date(`${key}T12:00:00`).toLocaleDateString()}${items.length ? ", unavailable" : ", available"}`} onClick={() => setSelectedDate(key)}><strong>{day}</strong><span>{allDay ? "Off all day" : items.length ? "Some hours off" : "Open"}</span></button>;
        })}
      </div>
      <section className="private-calendar-details">
        <strong>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</strong>
        {!selectedItems.length && <p>No off time saved for this day.</p>}
        {selectedItems.map((item) => <div key={item.id}><span>{item.indefinite ? "Offline for a long time" : item.all_day ? "Offline all day" : `${String(item.start_time).slice(0, 5)}–${String(item.end_time).slice(0, 5)}`}</span></div>)}
      </section>
    </div>
  );
}
function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function CalendarAutomation({ onChanged }) {
  const [calendar, setCalendar] = useState({ connected: false });
  const [preview, setPreview] = useState([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [scan, setScan] = useState(null);
  const [scanStage, setScanStage] = useState("");
  const [scanFileSource, setScanFileSource] = useState(null);
  const [scanPreview, setScanPreview] = useState("");
  const [scanRotation, setScanRotation] = useState(0);
  const [scanCrop, setScanCrop] = useState(0);
  const [scanTimeZone, setScanTimeZone] = useState(() => localTimeZoneName());
  const [confirmRecurring, setConfirmRecurring] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState("");
  const [handoff, setHandoff] = useState(null);
  const [classificationRows, setClassificationRows] = useState([]);
  const [calendarFileRows, setCalendarFileRows] = useState([]);
  const pollRef = useRef(null);
  async function loadPreview() {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth?.user) return;
    const today = localDateKey();
    const { data, error } = await supabase.from("meetup_availability_blocks")
      .select("id,block_date,all_day,start_time,end_time,time_zone,source,source_label,indefinite")
      .eq("user_id", auth.user.id)
      .or(`indefinite.eq.true,block_date.gte.${today}`)
      .order("block_date")
      .order("start_time")
      .limit(500);
    if (error) throw error;
    setPreview(data || []);
  }
  async function load(silent = false) {
    try { setCalendar(await invoke("calendar-integration", { action: "status" })); }
    catch (error) { if (!silent) setNotice(error.message); }
    try { await loadPreview(); } catch (error) { if (!silent) setNotice(error.message); }
  }
  useEffect(() => { load(true); return () => clearInterval(pollRef.current); }, []);
  async function connect() {
    setBusy(true); setNotice("Opening Google Calendar authorization…");
    try {
      const data = await invoke("calendar-integration", { action: "authorize", returnTo: "https://www.cptspacedust.com/MeetupCalendar.html" });
      window.desktop.openExternal(data.url);
      clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try { const value = await invoke("calendar-integration", { action: "status" }); if (value.connected) { clearInterval(pollRef.current); setCalendar(value); setNotice("Google Calendar connected. Configure it and sync when ready."); setBusy(false); } } catch {}
      }, 3000);
    } catch (error) { setNotice(error.message); setBusy(false); }
  }
  async function save(sync) {
    setBusy(true); setNotice(sync ? "Scanning the next three months…" : "Saving calendar choices…");
    try {
      await invoke("calendar-integration", { action: "save_settings", settings: { ...calendar.settings, timeZone: localTimeZoneName() } });
      const result = sync ? await invoke("calendar-integration", { action: "sync" }) : null;
      if (sync) setClassificationRows(result.classifications || []);
      setNotice(sync ? `Calendar synced. ${result.imported || 0} unavailable periods imported and ${result.exported || 0} meetups added.` : "Calendar choices saved.");
      await load(true); await onChanged?.();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  async function disconnect() {
    setBusy(true);
    try { await invoke("calendar-integration", { action: "disconnect" }); setCalendar({ connected: false }); setNotice("Google Calendar disconnected and its imported off time was removed."); await onChanged?.(); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  const updateSetting = (key, value) => setCalendar((current) => ({ ...current, settings: { ...current.settings, [key]: value } }));
  async function setClassification(eventKey, busy) {
    try {
      await invoke("calendar-integration", { action: "set_classification", eventKey, busy });
      setClassificationRows((rows) => rows.map((item) => item.eventKey === eventKey ? { ...item, busy, reason: "Your saved correction" } : item));
      setNotice("Calendar classification saved. Run sync again to apply it to availability.");
    } catch (error) { setNotice(error.message); }
  }
  async function chooseScanFile(file) {
    try {
      const source = await readFile(file);
      setScanFileSource(file);
      setScanPreview(source);
      setScanRotation(0);
      setScanCrop(0);
      setScanStage("Image ready");
      setNotice("Image ready. Rotate or crop it if needed, then start the scan.");
    } catch (error) { setScanStage("Needs attention"); setNotice(error.message); }
  }
  async function scanFile() {
    if (!scanFileSource) return;
    setBusy(true); setScanStage("Reading image"); setNotice("Reading the schedule image…");
    try { const imageData = await adjustedImageData(scanFileSource, scanRotation, scanCrop); setScanStage("Extracting dates and times"); setNotice("Extracting dates and times…"); const result = await invoke("schedule-scan", { action: "scan", imageData, mimeType: "image/jpeg", timeZone: scanTimeZone || localTimeZoneName() }); if (result.status === "failed" || !result.result?.people?.length) throw new Error(result.error || "No usable schedule rows were found."); setScan(result); setSelectedPerson(result.selectedPerson || result.result.people[0]?.name || ""); setScanStage("Review required"); setNotice("Schedule ready for review. Nothing has been imported yet."); }
    catch (error) { setScanStage("Needs attention"); setNotice(error.message); }
    finally { setBusy(false); }
  }
  async function applyScan() {
    if (!scan) return;
    const person = scan.result?.people?.find((item) => item.name === selectedPerson) || scan.result?.people?.[0];
    if (!person?.blocks?.length) return setNotice("Keep at least one confirmed schedule row before importing.");
    setBusy(true); setScanStage("Importing confirmed rows");
    try { const result = await invoke("schedule-scan", { action: "apply", id: scan.id, personName: selectedPerson, blocks: person.blocks, confirmRecurring }); setScan(null); setConfirmRecurring(false); setScanStage("Complete"); setNotice(`${result.applied} confirmed unavailable periods imported for ${result.personName}.${result.recurringApplied ? ` ${result.recurringApplied} repeating pattern${result.recurringApplied === 1 ? "" : "s"} saved.` : ""}`); await onChanged?.(); await load(true); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  function updateScanBlock(index, changes) {
    setScan((current) => ({ ...current, result: { ...current.result, people: current.result.people.map((person) => person.name !== selectedPerson ? person : { ...person, blocks: person.blocks.map((block, blockIndex) => blockIndex === index ? { ...block, ...changes } : block) }) } }));
  }
  function removeScanBlock(index) {
    setScan((current) => ({ ...current, result: { ...current.result, people: current.result.people.map((person) => person.name !== selectedPerson ? person : { ...person, blocks: person.blocks.filter((_, blockIndex) => blockIndex !== index) }) } }));
  }
  function recurringPatternCount(blocks = []) {
    const groups = new Map();
    blocks.forEach((block) => {
      const date = new Date(`${block.date}T12:00:00Z`);
      if (Number.isNaN(date.getTime())) return;
      const start = block.all_day ? "00:00" : String(block.start_time || "").slice(0, 5);
      const end = block.all_day ? "23:59" : String(block.end_time || "").slice(0, 5);
      const key = `${date.getUTCDay()}|${start}|${end}`;
      groups.set(key, (groups.get(key) || 0) + 1);
    });
    return [...groups.values()].filter((count) => count >= 2).length;
  }
  async function createHandoff() {
    setBusy(true);
    try {
      const result = await invoke("schedule-scan", { action: "create_handoff", timeZone: scanTimeZone || localTimeZoneName() });
      result.qr = await QRCode.toDataURL(result.uploadUrl, { width: 240, margin: 1, color: { dark: "#071225", light: "#d9f3ff" } });
      setHandoff(result); setNotice("Scan the code with your phone. This screen will update automatically.");
      clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try { const value = await invoke("schedule-scan", { action: "poll", id: result.id }); if (value.status === "ready") { clearInterval(pollRef.current); setScan({ id: value.id, result: value.result }); setSelectedPerson(value.selectedPerson || value.result?.people?.[0]?.name || ""); setHandoff(null); setNotice("Phone upload ready for review."); } if (value.status === "failed") { clearInterval(pollRef.current); setNotice(value.error || "Schedule scan failed."); } } catch {}
      }, 2500);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  async function chooseCalendarFile(file) {
    try {
      if (!file || (!file.name.toLowerCase().endsWith(".ics") && file.type !== "text/calendar")) throw new Error("Choose a standard .ics calendar file.");
      if (file.size > 5 * 1024 * 1024) throw new Error("Calendar files can be up to 5 MB.");
      const rows = parseIcsAvailability(await file.text());
      if (!rows.length) throw new Error("No supported future calendar events were found in that file.");
      setCalendarFileRows(rows); setNotice("Calendar file ready for review. Nothing has been imported yet.");
    } catch (error) { setNotice(error.message); }
  }
  function updateCalendarFileRow(index, changes) { setCalendarFileRows((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row)); }
  async function importCalendarFile() {
    if (!calendarFileRows.length) return setNotice("Keep at least one confirmed calendar row before importing.");
    setBusy(true);
    try {
      const result = await invoke("calendar-integration", { action: "import_calendar_file", blocks: calendarFileRows, timeZone: localTimeZoneName() });
      setCalendarFileRows([]); setNotice(`${result.imported} new busy period${result.imported === 1 ? "" : "s"} imported from the calendar file.`); await loadPreview(); await onChanged?.();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  const settings = calendar.settings || {};
  const lastSyncAt = settings.lastSyncedAt
    ? new Date(settings.lastSyncedAt)
    : null;
  const syncIsStale =
    lastSyncAt && Date.now() - lastSyncAt.getTime() > 36 * 60 * 60 * 1000;
  return (
    <section className="calendar-automation-app">
      <header><div><span className="eyebrow">Automatic availability</span><h3>Connect or scan your schedule</h3><p>Only unavailable times are shared. Event titles remain private.</p></div><button type="button" className="button ghost" onClick={() => setShowPreview((value) => !value)}>Preview my calendar</button></header>
      {notice && <p className="form-message">{notice}</p>}
      <div className="calendar-automation-cards">
        <article className="calendar-automation-card">
          <CalendarSync />
          <h4>Google Calendar</h4>
          <p>Sync no more than three months ahead. CrewDeck automatically rescans after about two and a half months.</p>
          {!calendar.connected ? <button type="button" className="button primary" disabled={busy} onClick={connect}>Connect Google Calendar</button> : <>
            <strong>{calendar.account || "Google Calendar connected"}</strong>
            <p className={`calendar-sync-health ${syncIsStale ? "stale" : "healthy"}`}>{lastSyncAt ? `${syncIsStale ? "Sync may be stale. " : "Calendar is current. "}Last successful sync ${lastSyncAt.toLocaleString()}. Next automatic scan ${new Date(settings.nextSyncAt).toLocaleDateString()}.` : "No successful sync yet. Use Save & sync now to check permissions and import availability."}</p>
            <fieldset><legend>Calendars to scan</legend><div className="calendar-app-choice-list">{(calendar.calendars || []).map((item) => <label className="check-field" key={item.id}><input type="checkbox" checked={(settings.selectedCalendarIds || []).includes(item.id)} onChange={(event) => updateSetting("selectedCalendarIds", event.target.checked ? [...new Set([...(settings.selectedCalendarIds || []), item.id])] : (settings.selectedCalendarIds || []).filter((id) => id !== item.id))}/><span>{item.summary}{item.primary ? " · Primary" : ""}</span></label>)}</div></fieldset>
            <fieldset><legend>What counts as unavailable</legend>
              {[ ["includeTimedEvents", "Timed events"], ["includeAllDayEvents", "All-day events"], ["includeDeclinedEvents", "Declined events"], ["includeFreeEvents", "Events marked free"] ].map(([key, label]) => <label className="check-field" key={key}><input type="checkbox" checked={Boolean(settings[key])} onChange={(event) => updateSetting(key, event.target.checked)}/><span>{label}</span></label>)}
            </fieldset>
            <div className="calendar-scan-preferences"><label className="field"><span>Scan ahead</span><select value={settings.scanHorizonDays || 75} onChange={(event) => updateSetting("scanHorizonDays", Number(event.target.value))}><option value="14">2 weeks</option><option value="30">1 month</option><option value="60">2 months</option><option value="75">About 2½ months</option><option value="93">3 months</option></select></label><label className="field"><span>Automatic rescan</span><select value={settings.rescanIntervalDays || 14} onChange={(event) => updateSetting("rescanIntervalDays", Number(event.target.value))}><option value="1">Daily</option><option value="3">Every 3 days</option><option value="7">Weekly</option><option value="14">Every 2 weeks</option><option value="30">Monthly</option><option value="60">Every 2 months</option><option value="90">Every 3 months</option></select></label></div>
            <label className="field"><span>Only titles containing · Optional</span><input value={settings.titleFilter || ""} onChange={(event) => updateSetting("titleFilter", event.target.value)} placeholder="work, class, appointment"/><small>Comma separated. Titles never appear to other members.</small></label>
            <label className="check-field"><input type="checkbox" checked={Boolean(settings.autoCreateMeetupEvents)} onChange={(event) => updateSetting("autoCreateMeetupEvents", event.target.checked)}/><span>Add accepted CrewDeck meetups to Google Calendar</span></label>
            <label className="field"><span>Calendar for accepted meetups</span><select value={settings.meetupCalendarId || "primary"} onChange={(event) => updateSetting("meetupCalendarId", event.target.value)}>{(calendar.calendars || []).map((item) => <option key={item.id} value={item.id}>{item.summary}</option>)}</select></label>
            <div className="button-row"><button type="button" className="button secondary" disabled={busy} onClick={() => save(false)}>Save choices</button><button type="button" className="button primary" disabled={busy} onClick={() => save(true)}>Save & sync</button><button type="button" className="button danger" disabled={busy} onClick={disconnect}><Unplug /> Disconnect</button></div>
            {classificationRows.length > 0 && <section className="calendar-classification-review"><h5>Review busy-time choices</h5><p>Birthdays, holidays, reminders, renewals, and other informational entries are excluded by default. Correct a choice and CrewDeck will remember it.</p>{classificationRows.map((item) => <article key={item.eventKey}><div><strong>{item.title}</strong><small>{item.reason}</small></div><label className="check-field"><input type="checkbox" checked={Boolean(item.busy)} onChange={(event) => setClassification(item.eventKey, event.target.checked)}/><span>Count as unavailable</span></label></article>)}</section>}
          </>}
        </article>
        <article className="calendar-automation-card">
          <ScanLine />
          <h4>Scan a schedule</h4>
          <p>Photograph a work, school, or event schedule. If multiple names appear, choose yours once and CrewDeck remembers it. The image is sent securely for scanning and is not kept afterward.</p>
          {scanStage && <p className="schedule-scan-stage" role="status"><strong>{scanStage}</strong><span>{busy ? "In progress…" : scanStage === "Review required" ? "Check every row below before importing." : ""}</span></p>}
          <label className="field"><span>Schedule timezone</span><input list="app-schedule-timezones" value={scanTimeZone} onChange={(event) => setScanTimeZone(event.target.value)} disabled={busy}/><small>Dates and times from the image are interpreted in this timezone.</small></label>
          <datalist id="app-schedule-timezones">{(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC", "America/Denver", "America/Los_Angeles", "America/Chicago", "America/New_York", "Europe/London", "Asia/Tokyo", "Australia/Sydney"]).map((zone) => <option key={zone} value={zone}/>)}</datalist>
          <div className="schedule-source-actions">
            <label className="schedule-app-upload"><input type="file" accept="image/*" disabled={busy} onChange={(event) => event.target.files?.[0] && chooseScanFile(event.target.files[0])}/><span>Choose photo or image file</span></label>
            <label className="schedule-app-upload"><input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(event) => event.target.files?.[0] && chooseScanFile(event.target.files[0])}/><span>Take a new photo</span></label>
          </div>
          {scanPreview && <div className="schedule-image-editor"><img src={scanPreview} alt="Schedule image preview" style={{ transform: `rotate(${scanRotation}deg)`, clipPath: `inset(${scanCrop}%)` }}/><div className="schedule-image-controls"><button type="button" className="button secondary" disabled={busy} onClick={() => setScanRotation((value) => (value + 90) % 360)}>Rotate 90°</button><label className="field"><span>Crop edges</span><input type="range" min="0" max="30" step="1" value={scanCrop} disabled={busy} onChange={(event) => setScanCrop(Number(event.target.value) || 0)}/><small>{scanCrop}% from every edge</small></label></div><button type="button" className="button primary" disabled={busy} onClick={scanFile}>Scan this image</button></div>}
          <button type="button" className="button secondary" disabled={busy} onClick={createHandoff}><QrCode /> Continue on a phone with QR</button>
          {handoff && <div className="calendar-handoff"><strong>Scan with your phone</strong><img src={handoff.qr} alt="Schedule upload QR code"/><small>Expires after 20 minutes.</small></div>}
          {scan && <div className="calendar-scan-review"><strong>Review scan</strong><p>{scan.result.people.length > 1 ? `This schedule contains ${scan.result.people.length} people. Choose which one is you.` : `${scan.result.people[0]?.blocks?.length || 0} unavailable periods found.`}</p>{scan.result.people.length > 1 && <label className="field"><span>Which person are you?</span><select value={selectedPerson} onChange={(event) => setSelectedPerson(event.target.value)}>{scan.result.people.map((person) => <option key={person.name} value={person.name}>{person.name} · {person.blocks.length} periods</option>)}</select></label>}
            <div className="schedule-scan-block-list">{(scan.result.people.find((person) => person.name === selectedPerson) || scan.result.people[0])?.blocks?.map((block, index) => <article key={`${block.date}-${index}`}><input aria-label="Date" type="date" value={block.date} onChange={(event) => updateScanBlock(index, { date: event.target.value })}/><label><input type="checkbox" checked={Boolean(block.all_day)} onChange={(event) => updateScanBlock(index, { all_day: event.target.checked, start_time: event.target.checked ? null : block.start_time || "09:00", end_time: event.target.checked ? null : block.end_time || "17:00" })}/>All day</label>{!block.all_day && <><input aria-label="Start time" type="time" value={String(block.start_time || "09:00").slice(0,5)} onChange={(event) => updateScanBlock(index, { start_time: event.target.value })}/><input aria-label="End time" type="time" value={String(block.end_time || "17:00").slice(0,5)} onChange={(event) => updateScanBlock(index, { end_time: event.target.value })}/></>}<button type="button" className="icon-button danger" aria-label="Delete scanned row" onClick={() => removeScanBlock(index)}>×</button></article>)}</div>
            {(() => { const count = recurringPatternCount((scan.result.people.find((person) => person.name === selectedPerson) || scan.result.people[0])?.blocks || []); return count > 0 ? <label className="check-field schedule-recurring-suggestion"><input type="checkbox" checked={confirmRecurring} onChange={(event) => setConfirmRecurring(event.target.checked)}/><span>{count} weekly pattern{count === 1 ? "" : "s"} appear at least twice. After reviewing the rows, optionally save {count === 1 ? "it" : "them"} as repeating unavailable time.</span></label> : null; })()}
            <button type="button" className="button primary" disabled={busy} onClick={applyScan}>Import confirmed rows</button></div>}
        </article>
        <article className="calendar-automation-card">
          <CalendarSync />
          <h4>Import a calendar file</h4>
          <p>Choose an Apple Calendar export or another standard .ics file. CrewDeck reads it on this device and imports only the rows you confirm. This is a file import, not an automatic iCloud connection.</p>
          <label className="schedule-app-upload"><input type="file" accept=".ics,text/calendar" disabled={busy} onChange={(event) => event.target.files?.[0] && chooseCalendarFile(event.target.files[0])}/><span>Choose .ics calendar file</span></label>
          {calendarFileRows.length > 0 && <div className="calendar-scan-review"><strong>Review calendar events</strong><p>{calendarFileRows.length} future busy period{calendarFileRows.length === 1 ? "" : "s"} found.</p><div className="schedule-scan-block-list">{calendarFileRows.map((block, index) => <article key={`${block.date}-${index}`}><input aria-label="Date" type="date" value={block.date} onChange={(event) => updateCalendarFileRow(index, { date: event.target.value })}/><label><input type="checkbox" checked={Boolean(block.all_day)} onChange={(event) => updateCalendarFileRow(index, { all_day: event.target.checked, start_time: event.target.checked ? null : block.start_time || "09:00", end_time: event.target.checked ? null : block.end_time || "17:00" })}/>All day</label>{!block.all_day && <><input aria-label="Start time" type="time" value={String(block.start_time || "09:00").slice(0,5)} onChange={(event) => updateCalendarFileRow(index, { start_time: event.target.value })}/><input aria-label="End time" type="time" value={String(block.end_time || "17:00").slice(0,5)} onChange={(event) => updateCalendarFileRow(index, { end_time: event.target.value })}/></>}<button type="button" className="icon-button danger" aria-label="Delete imported row" onClick={() => setCalendarFileRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>×</button></article>)}</div><button type="button" className="button primary" disabled={busy} onClick={importCalendarFile}>Import confirmed events</button></div>}
        </article>
      </div>
      {showPreview && <div className="calendar-preview-panel"><h4>Your private availability calendar</h4><p className="micro-copy">Only you can see this calendar. Select a date to check the off time saved for it.</p><AvailabilityPreview rows={preview}/></div>}
    </section>
  );
}
