function unescapeText(value = "") {
  return value.replace(/\\n/gi, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\").trim();
}
function parseLine(line) {
  const colon = line.indexOf(":");
  if (colon < 0) return null;
  const head = line.slice(0, colon).split(";");
  const name = head.shift().toUpperCase();
  const params = Object.fromEntries(head.map((part) => { const [key, ...rest] = part.split("="); return [key.toUpperCase(), rest.join("=")]; }));
  return { name, params, value: line.slice(colon + 1) };
}
function parseDate(value, params = {}) {
  if (/^\d{8}$/.test(value) || params.VALUE === "DATE") return { allDay: true, date: `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`, time: null };
  const match = String(value).match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?/);
  if (!match) return null;
  if (value.endsWith("Z")) {
    const date = new Date(value.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
    if (Number.isFinite(date.getTime())) return { allDay: false, date: date.toLocaleDateString("en-CA"), time: date.toTimeString().slice(0, 8) };
  }
  return { allDay: false, date: `${match[1]}-${match[2]}-${match[3]}`, time: `${match[4]}:${match[5]}:${match[6] || "00"}` };
}
function dateAfter(dateKey, days) { const date = new Date(`${dateKey}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); }
export function parseIcsAvailability(text = "") {
  const events = String(text).replace(/\r?\n[ \t]/g, "").split(/BEGIN:VEVENT/i).slice(1).map((part) => part.split(/END:VEVENT/i)[0]);
  const blocks = [];
  for (const eventText of events.slice(0, 1000)) {
    const fields = {};
    for (const rawLine of eventText.split(/\r?\n/)) { const parsed = parseLine(rawLine); if (parsed && !fields[parsed.name]) fields[parsed.name] = parsed; }
    const start = fields.DTSTART && parseDate(fields.DTSTART.value, fields.DTSTART.params);
    const end = fields.DTEND && parseDate(fields.DTEND.value, fields.DTEND.params);
    if (!start || !end) continue;
    const label = unescapeText(fields.SUMMARY?.value || "Imported calendar event").slice(0, 160);
    if (start.allDay) { let cursor = start.date; let count = 0; while (cursor < end.date && count < 93) { blocks.push({ date: cursor, all_day: true, start_time: null, end_time: null, label }); cursor = dateAfter(cursor, 1); count += 1; } }
    else if (start.date === end.date && start.time < end.time) blocks.push({ date: start.date, all_day: false, start_time: start.time, end_time: end.time, label });
  }
  return blocks;
}
