const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");

const read = (path) => fs.readFileSync(path, "utf8");

test("availability comparison explains times, people, freshness, and local hours", () => {
  const app = read("src/renderer/components/AvailabilityOverlap.jsx");
  const web = read("../js/meetupCalendar.js");
  for (const source of [app, web]) {
    assert.match(source, /meetup-overlap-scale/);
    assert.match(source, /inconvenient hour/);
    assert.match(source, /Needs refresh/);
    assert.match(source, /Everyone is available/);
  }
  assert.match(app, /preferredCount/);
  assert.match(app, /get_meetup_planning_preferences/);
  assert.match(app, /get_meetup_availability_exceptions/);
  assert.match(app, /get_meetup_recurring_availability/);
});

test("private exceptions and recurring preferences are owner-scoped", () => {
  const migration = read(
    "../supabase/migrations/20261128223000_meetup_planning_reliability.sql",
  );
  assert.match(migration, /create table if not exists public\.meetup_availability_exceptions/);
  assert.match(migration, /private_note text/);
  assert.match(migration, /own_meetup_availability_exceptions/);
  assert.match(migration, /create table if not exists public\.meetup_recurring_availability/);
  assert.match(migration, /own_meetup_recurring_availability/);
  assert.match(migration, /The requesting member must be included/);
});

test("meetup reliability includes flexible reminders, duplicate warnings, rescheduling, and cancellation", () => {
  const migration = read(
    "../supabase/migrations/20261128223000_meetup_planning_reliability.sql",
  );
  const page = read("src/renderer/pages/MeetupsPage.jsx");
  const extras = read("src/renderer/components/MeetupExtras.jsx");
  const web = read("../js/myMeetups.js");
  assert.match(migration, /reminder_minutes between 5 and 10080/);
  assert.match(page, /Possible duplicate plan/);
  assert.match(migration, /propose_meetup_reschedule/);
  assert.match(migration, /respond_to_meetup_reschedule/);
  assert.match(migration, /cancel_confirmed_meetup/);
  assert.match(extras, /Propose a different time/);
  assert.match(web, /New time proposed/);
  assert.match(web, /Meetup cancelled/);
});

test("schedule scanning imports only reviewed rows and exposes real progress stages", () => {
  const scanner = read("src/renderer/components/CalendarAutomation.jsx");
  const server = read("../supabase/functions/schedule-scan/index.ts");
  assert.match(scanner, /Choose photo or image file/);
  assert.match(scanner, /Take a new photo/);
  assert.match(scanner, /Reading image/);
  assert.match(scanner, /Extracting dates and times/);
  assert.match(scanner, /Review required/);
  assert.match(scanner, /Delete scanned row/);
  assert.match(scanner, /Import confirmed rows/);
  assert.match(scanner, /Schedule timezone/);
  assert.match(scanner, /Rotate 90°/);
  assert.match(scanner, /Crop edges/);
  assert.match(scanner, /confirmRecurring/);
  assert.doesNotMatch(scanner, /\d+% complete/);
  assert.match(server, /Array\.isArray\(body\.blocks\)/);
  assert.match(server, /No confirmed schedule rows remain to import/);
  assert.match(server, /recurringSuggestions/);
});

test("calendar integrations expose bounded scanning, correction review, and calendar-file import", () => {
  const calendar = read("src/renderer/components/CalendarAutomation.jsx");
  const parser = read("src/renderer/lib/icsImport.js");
  assert.match(calendar, /Scan ahead/);
  assert.match(calendar, /Automatic rescan/);
  assert.match(calendar, /Review busy-time choices/);
  assert.match(calendar, /set_classification/);
  assert.match(calendar, /Choose \.ics calendar file/);
  assert.match(calendar, /import_calendar_file/);
  assert.match(parser, /parseIcsAvailability/);
});

