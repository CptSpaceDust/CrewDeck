import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  availabilityInstantRange,
  localDateKey,
  localTimeZoneName,
  meetupInstant,
  zonedDateTime,
} from "../lib/time";

const overlaps = (a, b, c, d) => a < d && b > c;
const formatSlot = (minutes) =>
  new Date(
    2000,
    0,
    1,
    Math.floor(minutes / 60),
    minutes % 60,
  ).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const personNameFor = (profiles, id) =>
  profiles.find((person) => person.id === id)?.username || "Crew member";

export function AvailabilityOverlap({
  participantIds,
  profiles,
  availability,
  meetups,
  duration,
  minimumAttendance,
  selectedDate,
  onUseTime,
  userId,
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(selectedDate || localDateKey(new Date()));
  const [viewZone, setViewZone] = useState(localTimeZoneName());
  const [planningPreferences, setPlanningPreferences] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [recurringPatterns, setRecurringPatterns] = useState([]);
  const participantKey = [...participantIds].sort().join("|");
  const people = participantIds
    .map((id) => profiles.find((profile) => profile.id === id))
    .filter(Boolean);
  const zoneFor = (id) =>
    availability.find((item) => item.user_id === id)?.time_zone ||
    (id === userId ? localTimeZoneName() : "");
  const preferenceFor = (id) =>
    planningPreferences.find((item) => item.user_id === id);
  const minutesInZone = (instant, zone) => {
    if (!zone) return null;
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(instant);
      const values = Object.fromEntries(
        parts.map((part) => [part.type, part.value]),
      );
      return Number(values.hour) * 60 + Number(values.minute);
    } catch {
      return null;
    }
  };
  const preferenceMinutes = (value) => {
    if (!value) return null;
    const [hours, minutes] = String(value).split(":").map(Number);
    return hours * 60 + minutes;
  };
  useEffect(() => {
    let cancelled = false;
    if (!userId || participantIds.length < 2) {
      setPlanningPreferences([]);
      setExceptions([]);
      setRecurringPatterns([]);
      return () => {
        cancelled = true;
      };
    }
    Promise.all([
      supabase.rpc("get_meetup_planning_preferences", {
        participant_ids: participantIds,
      }),
      supabase.rpc("get_meetup_availability_exceptions", {
        participant_ids: participantIds,
        window_start: date,
        window_end: date,
      }),
      supabase.rpc("get_meetup_recurring_availability", {
        participant_ids: participantIds,
      }),
    ]).then(([preferencesResult, exceptionsResult, recurringResult]) => {
      if (cancelled) return;
      if (!preferencesResult.error)
        setPlanningPreferences(preferencesResult.data || []);
      if (!exceptionsResult.error) setExceptions(exceptionsResult.data || []);
      if (!recurringResult.error)
        setRecurringPatterns(recurringResult.data || []);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, participantKey, date]);
  const suggestions = useMemo(() => {
    if (participantIds.length < 2) return [];
    const minimum = Math.max(
      2,
      Math.min(
        participantIds.length,
        Number(minimumAttendance) || participantIds.length,
      ),
    );
    const values = [];
    for (let total = 8 * 60; total + duration * 60 <= 1440; total += 30) {
      const start = zonedDateTime(
        date,
        `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`,
        localTimeZoneName(),
      );
      const end = new Date(start.getTime() + duration * 3600000);
      const availableIds = participantIds.filter((id) => {
        const matchingExceptions = exceptions.filter((item) => {
          if (item.user_id !== id || item.exception_date !== date) return false;
          if (!item.start_time || !item.end_time) return true;
          const exceptionStart = zonedDateTime(
            item.exception_date,
            String(item.start_time).slice(0, 5),
            item.time_zone || localTimeZoneName(),
          );
          const exceptionEnd = zonedDateTime(
            item.exception_date,
            String(item.end_time).slice(0, 5),
            item.time_zone || localTimeZoneName(),
          );
          return overlaps(start, end, exceptionStart, exceptionEnd);
        });
        const explicitlyAvailable = matchingExceptions.some(
          (item) => item.availability === "available",
        );
        const explicitlyUnavailable = matchingExceptions.some(
          (item) => item.availability === "unavailable",
        );
        const zone = zoneFor(id);
        const localMinutes = minutesInZone(start, zone);
        let weekday = new Date(`${date}T12:00:00`).getDay();
        if (zone) {
          try {
            const short = new Intl.DateTimeFormat("en-US", {
              timeZone: zone,
              weekday: "short",
            }).format(start);
            weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(short);
          } catch {}
        }
        const matchingPatterns = recurringPatterns.filter((item) => {
          if (item.user_id !== id || item.weekday !== weekday) return false;
          const patternStart = preferenceMinutes(item.start_time);
          const patternEnd = preferenceMinutes(item.end_time);
          return localMinutes != null && localMinutes < patternEnd && localMinutes + duration * 60 > patternStart;
        });
        const recurringAvailable = matchingPatterns.some(
          (item) => item.availability === "available",
        );
        const recurringUnavailable = matchingPatterns.some(
          (item) => item.availability === "unavailable",
        );
        const blocked =
          explicitlyUnavailable ||
          (!explicitlyAvailable && recurringUnavailable) ||
          (!explicitlyAvailable && !recurringAvailable &&
            availability.some((item) => {
            if (item.user_id !== id) return false;
            const [blockStart, blockEnd] = availabilityInstantRange(item);
            return overlaps(start, end, blockStart, blockEnd);
            }));
        const planned = meetups.some((item) => {
            if (
              item.status !== "approved" ||
              (item.user_id !== id && item.with_user_id !== id)
            )
              return false;
            const meetupStart = meetupInstant(item);
            return overlaps(
              start,
              end,
              meetupStart,
              new Date(
                meetupStart.getTime() + Number(item.duration || 1) * 3600000,
              ),
            );
          });
        return !blocked && !planned;
      });
      const available = availableIds.length;
      if (available >= minimum) {
        const preferredCount = availableIds.filter((id) => {
          const preference = preferenceFor(id);
          if (!preference?.preferred_start || !preference?.preferred_end)
            return true;
          const localMinutes = minutesInZone(start, zoneFor(id));
          const preferredStart = preferenceMinutes(preference.preferred_start);
          const preferredEnd = preferenceMinutes(preference.preferred_end);
          if (localMinutes == null) return true;
          return preferredStart < preferredEnd
            ? localMinutes >= preferredStart && localMinutes < preferredEnd
            : localMinutes >= preferredStart || localMinutes < preferredEnd;
        }).length;
        values.push({
          total,
          available,
          availableIds,
          unavailableIds: participantIds.filter(
            (id) => !availableIds.includes(id),
          ),
          preferredCount,
        });
      }
    }
    return values
      .sort(
        (a, b) =>
          b.available - a.available ||
          b.preferredCount - a.preferredCount ||
          Math.abs(a.total - 1080) - Math.abs(b.total - 1080),
      )
      .slice(0, 4);
  }, [
    participantIds,
    availability,
    meetups,
    duration,
    minimumAttendance,
    date,
    planningPreferences,
    exceptions,
    recurringPatterns,
  ]);
  useEffect(() => {
    if (!userId || participantIds.length < 2 || !suggestions.length) return;
    const cacheKey = `availability:${[...participantIds].sort().join(":")}:${date}:${duration}`;
    const row = {
      cache_key: cacheKey,
      owner_id: userId,
      participant_ids: participantIds,
      result: { date, duration, suggestions },
      expires_at: new Date(Date.now() + 15 * 60000).toISOString(),
    };
    supabase
      .from("availability_overlap_cache")
      .upsert(row)
      .then(() => {});
    localStorage.setItem("crewdeck.quick-gather-overlap", JSON.stringify(row));
  }, [userId, participantIds.join("|"), date, duration, suggestions]);
  if (participantIds.length < 2) return null;
  const best = suggestions[0];
  const slotLabel = (minutes) => {
    const value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    try {
      return new Intl.DateTimeFormat([], {
        timeZone: viewZone,
        hour: "numeric",
        minute: "2-digit",
      }).format(zonedDateTime(date, value, localTimeZoneName()));
    } catch {
      return formatSlot(minutes);
    }
  };
  const attendeeLocalTime = (id, minutes) => {
    const value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const instant = zonedDateTime(date, value, localTimeZoneName());
    const zone = zoneFor(id);
    if (!zone) return { label: "Time zone private", inconvenient: false };
    try {
      const localMinutes = minutesInZone(instant, zone);
      return {
        label: new Intl.DateTimeFormat([], {
          timeZone: zone,
          hour: "numeric",
          minute: "2-digit",
        }).format(instant),
        inconvenient: localMinutes < 7 * 60 || localMinutes >= 23 * 60,
      };
    } catch {
      return { label: "Local time unavailable", inconvenient: false };
    }
  };
  const freshnessFor = (id) => {
    const rows = availability.filter((item) => item.user_id === id);
    if (!rows.length) return { label: "No blocked time reported", stale: false };
    const newest = rows.reduce((latest, item) => {
      const value = new Date(item.updated_at || 0).getTime();
      return Math.max(latest, Number.isFinite(value) ? value : 0);
    }, 0);
    const hasAutomaticSource = rows.some((item) =>
      ["google_calendar", "outlook_calendar", "schedule_scan"].includes(
        item.source,
      ),
    );
    if (!newest)
      return {
        label: hasAutomaticSource ? "Sync time unavailable" : "Manual availability",
        stale: hasAutomaticSource,
      };
    const age = Date.now() - newest;
    return {
      label: `${hasAutomaticSource ? "Synced" : "Updated"} ${new Date(newest).toLocaleString()}`,
      stale: hasAutomaticSource && age > 36 * 60 * 60 * 1000,
    };
  };
  const shiftDate = (amount) => {
    const next = new Date(`${date}T12:00:00`);
    next.setDate(next.getDate() + amount);
    setDate(localDateKey(next));
  };
  const statusAt = (id, hour) => {
    const start = zonedDateTime(
      date,
      `${String(hour).padStart(2, "0")}:00`,
      localTimeZoneName(),
    );
    const end = new Date(start.getTime() + 3600000);
    if (
      availability.some((item) => {
        if (item.user_id !== id) return false;
        const [blockStart, blockEnd] = availabilityInstantRange(item);
        return overlaps(start, end, blockStart, blockEnd);
      })
    )
      return "unavailable";
    if (
      meetups.some((item) => {
        if (
          item.status !== "approved" ||
          (item.user_id !== id && item.with_user_id !== id)
        )
          return false;
        const meetupStart = meetupInstant(item);
        return overlaps(
          start,
          end,
          meetupStart,
          new Date(
            meetupStart.getTime() + Number(item.duration || 1) * 3600000,
          ),
        );
      })
    )
      return "partial";
    return "available";
  };
  return (
    <section className="panel meetup-overlap-view">
      <button
        type="button"
        className="meetup-overlap-summary"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="meetup-overlap-summary-copy">
          <span className="meetup-overlap-kicker">Availability planner</span>
          <strong>Compare schedules</strong>
          <small>
            {best
              ? `${best.available} of ${participantIds.length} available around ${slotLabel(best.total)}.`
              : "No shared opening meets the current attendance target."}
          </small>
        </span>
        <span className="meetup-overlap-open-label">
          {open ? "Hide comparison" : "Open comparison"}
          <b aria-hidden="true">{open ? "−" : "+"}</b>
        </span>
      </button>
      {open && (
        <div className="meetup-overlap-body">
          <div className="meetup-overlap-controls">
            <div className="meetup-overlap-toolbar">
              <button
                type="button"
                onClick={() => shiftDate(-1)}
                aria-label="Previous day"
              >
                ‹
              </button>
              <label>
                Date
                <input
                  type="date"
                  min={localDateKey(new Date())}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <button
                type="button"
                onClick={() => shiftDate(1)}
                aria-label="Next day"
              >
                ›
              </button>
            </div>
            <div
              className="meetup-overlap-legend"
              aria-label="Availability key"
            >
              <span className="available">Available</span>
              <span className="partial">Already planned</span>
              <span className="unavailable">Unavailable</span>
              <span className="unknown">Unknown</span>
            </div>
          </div>
          <div className="meetup-overlap-people">
            {people.map((person) => {
              const zone = zoneFor(person.id);
              const freshness = freshnessFor(person.id);
              let local = "Time zone not configured";
              try {
                if (zone)
                  local = `${new Intl.DateTimeFormat([], { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date())} · ${zone}`;
              } catch {
                local = zone;
              }
              return (
                <div className="meetup-overlap-row" key={person.id}>
                  <div className="meetup-overlap-identity">
                    <div className="meetup-overlap-person">
                      {person.avatar ? (
                        <img src={person.avatar} alt="" />
                      ) : (
                        <span className="meetup-overlap-avatar">
                          {person.username?.[0]}
                        </span>
                      )}
                      <span>
                        <strong>{person.username}</strong>
                        <small>{local}</small>
                        <small className={freshness.stale ? "stale" : "fresh"}>
                          {freshness.stale ? "Needs refresh · " : ""}
                          {freshness.label}
                        </small>
                      </span>
                    </div>
                    {zone && (
                      <button
                        type="button"
                        className="meetup-view-time"
                        onClick={() => setViewZone(zone)}
                      >
                        {viewZone === zone
                          ? "Viewing their time"
                          : "View as their time"}
                      </button>
                    )}
                  </div>
                  <div className="meetup-overlap-timeline-wrap">
                    <div className="meetup-overlap-scale" aria-hidden="true">
                      <span>8 AM</span><span>12 PM</span><span>4 PM</span><span>8 PM</span><span>11 PM</span>
                    </div>
                    <div className="meetup-overlap-timeline">
                      {Array.from({ length: 16 }, (_, index) => index + 8).map(
                        (hour) => {
                          const status = statusAt(person.id, hour);
                          return (
                            <span
                              key={hour}
                              className={status}
                              title={`${formatSlot(hour * 60)} · ${status}`}
                              aria-label={`${formatSlot(hour * 60)} · ${status}`}
                            />
                          );
                        },
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <section className="meetup-overlap-suggestions">
            <h3>Best shared times</h3>
            <div>
              {suggestions.map((slot) => (
                <div className="meetup-overlap-suggestion" key={slot.total}>
                  <span className="meetup-suggestion-copy">
                    <strong>{slotLabel(slot.total)} · {slot.available}/{participantIds.length} available</strong>
                    <small>
                      {slot.availableIds.map((id) => personNameFor(profiles, id)).join(", ")} can attend
                      {slot.unavailableIds.length
                        ? `; ${slot.unavailableIds.map((id) => personNameFor(profiles, id)).join(", ")} cannot.`
                        : ". Everyone is available."}
                    </small>
                    <span className="meetup-local-time-list">
                      {participantIds.map((id) => {
                        const local = attendeeLocalTime(id, slot.total);
                        return <span key={id} className={local.inconvenient ? "inconvenient" : ""}>{personNameFor(profiles, id)} · {local.label}{local.inconvenient ? " · inconvenient hour" : ""}</span>;
                      })}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      onUseTime(
                        date,
                        `${String(Math.floor(slot.total / 60)).padStart(2, "0")}:${String(slot.total % 60).padStart(2, "0")}`,
                      )
                    }
                  >
                    Use this time
                  </button>
                </div>
              ))}
            </div>
            {!suggestions.length && (
              <p className="micro-copy">
                No shared times match the current minimum attendance.
              </p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
