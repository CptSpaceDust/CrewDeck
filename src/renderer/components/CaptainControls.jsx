import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { read, captainFunction } from "../lib/captain";
import { CaptainAppeals } from "./ModerationAppeals";
import { Avatar, Modal, Field } from "./ui";
import CaptainMusic from "./CaptainMusic";
import CaptainSalesDashboard from "./CaptainSalesDashboard";
import CaptainMessages from "./CaptainMessages";
import { meetupInstant } from "../lib/time";
import { KeyRound, Megaphone } from "lucide-react";
import PhysicalAccessKey from "./PhysicalAccessKey";

export const restrictionNames = {
  site: "Site access",
  messaging: "Messaging",
  calls: "Voice calling",
  comments: "Comments",
  idea_likes: "Liking ideas",
  ideas: "Posting ideas",
  collabs: "Collab requests",
  meetups: "Meetup requests",
};

export function CaptainSection({
  id,
  icon,
  title,
  description,
  status,
  tone = "green",
  defaultOpen = false,
  hidden = false,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section hidden={hidden} className={`captain-management-section${open ? " open" : ""}`}>
      <button
        type="button"
        className="captain-management-header"
        aria-expanded={open}
        aria-controls={`${id}-content`}
        onClick={() => setOpen(!open)}
      >
        <span className="captain-management-title">
          <span className="captain-management-icon" aria-hidden="true">
            {icon}
          </span>
          <span className="captain-management-heading">
            <h2>{title}</h2>
            <p>{description}</p>
          </span>
        </span>
        {status && (
          <span className="captain-management-status">
            <span className={`captain-status-dot ${tone}`} />
            {status}
          </span>
        )}
        <span className="captain-management-chevron" aria-hidden="true">
          ▼
        </span>
      </button>
      <div
        className="captain-management-content"
        id={`${id}-content`}
        hidden={!open}
      >
        <div className="captain-management-inner">{children}</div>
      </div>
    </section>
  );
}

function CaptainReports({ reports = [], user, name, run, setTarget }) {
  return (
    <div className="captain-moderation-action-list captain-reports-list">
      {!reports.length && <p>No member reports have been submitted.</p>}
      {reports.map((report) => (
        <article
          className="captain-moderation-action-card captain-report-card"
          key={report.id}
        >
          <div>
            <strong>{name(report.reported_user_id)}</strong>
            <span className="captain-moderation-action-name">
              Reported by {name(report.reporter_id)} · {report.status}
            </span>
            <p>{report.reason}</p>
            {report.context && <small>{report.context}</small>}
            <small>{new Date(report.created_at).toLocaleString()}</small>
          </div>
          <div className="captain-actions">
            <button onClick={() => setTarget(report.reported_user_id)}>
              Select for moderation
            </button>
            {report.status === "open" && (
              <button
                onClick={() =>
                  run(
                    () =>
                      read(
                        supabase
                          .from("user_reports")
                          .update({
                            status: "reviewed",
                            reviewed_at: new Date().toISOString(),
                            reviewed_by: user.id,
                          })
                          .eq("id", report.id)
                          .select("id")
                          .single(),
                      ),
                    "Report marked reviewed.",
                  )
                }
              >
                Mark reviewed
              </button>
            )}
            {report.status !== "resolved" && (
              <button
                className="approve"
                onClick={() =>
                  run(
                    () =>
                      read(
                        supabase
                          .from("user_reports")
                          .update({
                            status: "resolved",
                            reviewed_at: new Date().toISOString(),
                            reviewed_by: user.id,
                          })
                          .eq("id", report.id)
                          .select("id")
                          .single(),
                      ),
                    "Report resolved.",
                  )
                }
              >
                Resolve
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

function CaptainCrewDirectory({ crew = [], run, setTarget }) {
  const [drafts, setDrafts] = useState({});
  const badgeText = (value) => {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value !== "string") return "";
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.join(", ") : value;
    } catch {
      return value;
    }
  };
  const draftFor = (person) =>
    drafts[person.id] || {
      rank: person.rank || "Crew Member",
      title: person.profile_title || "",
      badges: badgeText(person.badges),
    };
  const change = (person, key, value) =>
    setDrafts((current) => ({
      ...current,
      [person.id]: { ...draftFor(person), ...current[person.id], [key]: value },
    }));
  const save = (person) => {
    const draft = draftFor(person);
    return run(
      () =>
        read(
          supabase.rpc("captain_update_crew_identity", {
            target_user: person.id,
            rank_value: draft.rank,
            title_value: draft.title,
            badge_values: draft.badges
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
          }),
        ),
      `${person.username}'s profile details were updated.`,
    );
  };

  return (
    <div className="captain-crew-directory">
      {crew.map((person) => {
        const draft = draftFor(person);
        return (
          <article className="captain-crew-card" key={person.id}>
            <Avatar profile={person} size={56} />
            <div className="captain-crew-card-heading">
              <h3>{person.username}</h3>
              <span>{person.profile_title || person.rank || "Crew member"}</span>
            </div>
            <label>
              Rank
              <input
                value={draft.rank}
                maxLength="40"
                onChange={(event) => change(person, "rank", event.target.value)}
              />
            </label>
            <label>
              Profile title
              <input
                value={draft.title}
                maxLength="80"
                onChange={(event) => change(person, "title", event.target.value)}
              />
            </label>
            <label className="captain-crew-badges">
              Badges (comma separated)
              <input
                value={draft.badges}
                onChange={(event) => change(person, "badges", event.target.value)}
              />
            </label>
            <div className="captain-actions">
              <button type="button" onClick={() => save(person)}>Save identity</button>
              <button type="button" className="button secondary" onClick={() => setTarget(person.id)}>
                Open moderation
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function CaptainSiteContent({ content, run }) {
  const [draft, setDraft] = useState(content?.draft_text || content?.published_text || "");
  useEffect(() => {
    setDraft(content?.draft_text || content?.published_text || "");
  }, [content?.draft_text, content?.published_text]);
  const save = (publishNow) => run(
    () => read(supabase.rpc("captain_save_site_content", {
      requested_key: "captain_bio",
      next_text: draft,
      publish_now: publishNow,
    })),
    publishNow ? "Captain bio published." : "Captain bio draft saved.",
  );
  return (
    <div className="captain-site-content-editor">
      <div className="captain-site-content-form">
        <label>
          Captain bio
          <textarea rows="10" maxLength="12000" value={draft} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <div className="captain-actions">
          <button type="button" onClick={() => save(false)}>Save draft</button>
          <button type="button" className="button primary" onClick={() => save(true)}>Publish bio</button>
        </div>
        <small>Saving a draft does not change the public website. Review the preview before publishing.</small>
      </div>
      <article className="captain-site-content-preview">
        <span>WEBSITE PREVIEW</span>
        <h3>About Me</h3>
        <p>{draft || "The preview will appear here."}</p>
      </article>
    </div>
  );
}

const captainRoleCapabilities = {
  Captain: [
    "All Captain Panel views and system settings",
    "Crew identity, restrictions, reports, and appeals",
    "Announcements, public information, and maintenance publishing",
    "Security controls and audit history",
  ],
  Officer: [
    "Assigned community moderation tools",
    "Approved community and event management actions",
    "Member-facing pages allowed by their account permissions",
  ],
  Moderator: [
    "Assigned reports and moderation cases",
    "Evidence explicitly shared with their moderation role",
    "Member-facing pages allowed by their account permissions",
  ],
  "Crew member": [
    "Their own profile, friends, messages, and meetups",
    "Communities and channels they have joined",
    "No Captain Panel or private staff information",
  ],
};

function CaptainPermissionPreview() {
  const [role, setRole] = useState("Crew member");
  return (
    <section className="captain-permission-preview" aria-labelledby="captain-permission-preview-title">
      <div>
        <span>READ-ONLY ACCESS CHECK</span>
        <h3 id="captain-permission-preview-title">Permission preview</h3>
        <p>Review a role's normal access without granting it or signing in as another member.</p>
      </div>
      <label>
        Role to preview
        <select value={role} onChange={(event) => setRole(event.target.value)}>
          {Object.keys(captainRoleCapabilities).map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <ul>
        {captainRoleCapabilities[role].map((capability) => <li key={capability}>{capability}</li>)}
      </ul>
      <small>This is a preview only. It does not change anyone's rank, role, or permissions.</small>
    </section>
  );
}

function CaptainTaskInbox({ data, user, run, onOpenView }) {
  const [filter, setFilter] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const now = Date.now();
  const generated = [
    ...(data.reports || []).filter((item) => !["resolved", "dismissed"].includes(item.status)).map((item) => ({ id: `report-${item.id}`, category: "moderation", priority: "high", title: "Member report needs review", details: item.reason || "Open the moderation view to review this report.", destination_view: "moderation", created_at: item.created_at })),
    ...(data.cases || []).filter((item) => !["resolved", "dismissed"].includes(item.status)).map((item) => ({ id: `case-${item.id}`, category: "moderation", priority: item.priority === "urgent" ? "urgent" : "high", title: "Moderation case is open", details: `${item.priority || "normal"} priority · ${item.status || "open"}`, destination_view: "moderation", created_at: item.updated_at })),
    ...(data.flags || []).filter((item) => !["reviewed", "dismissed"].includes(item.status)).slice(0, 25).map((item) => ({ id: `flag-${item.id}`, category: "moderation", priority: "urgent", title: "Safety flag needs review", details: (item.categories || []).join(", ") || "Automated safety review", destination_view: "moderation", created_at: item.detected_at })),
    ...(data.stagingPreviews || []).filter((item) => item.status === "in_review").map((item) => ({ id: `staging-${item.id}`, category: "content", priority: "normal", title: `Review staging preview: ${item.title}`, details: item.summary || "A staging preview is ready for a decision.", destination_view: "staging", created_at: item.updated_at })),
    ...(data.announcements || []).filter((item) => !item.cancelled_at && new Date(item.publish_at).getTime() > now).map((item) => ({ id: `announcement-${item.id}`, category: "content", priority: "normal", title: "Scheduled announcement", details: `Delivery is scheduled for ${new Date(item.publish_at).toLocaleString()}.`, destination_view: "announcements", created_at: item.publish_at })),
  ];
  if (data.siteContent?.draft_text && data.siteContent.draft_text !== data.siteContent.published_text) {
    generated.push({ id: "site-content-draft", category: "content", priority: "normal", title: "Information website draft", details: "A saved draft differs from the published Captain bio.", destination_view: "content", created_at: data.siteContent.updated_at });
  }
  const manual = (data.captainTasks || []).filter((item) => !["completed", "dismissed"].includes(item.status)).map((item) => ({ ...item, manual: true }));
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 };
  const tasks = [...manual, ...generated]
    .filter((item) => filter === "all" || item.category === filter || (filter === "priority" && ["urgent", "high"].includes(item.priority)))
    .sort((left, right) => (rank[left.priority] ?? 9) - (rank[right.priority] ?? 9) || new Date(right.created_at || 0) - new Date(left.created_at || 0));
  const createTask = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const destination = values.category === "moderation" ? "moderation" : "content";
    run(
      () => read(supabase.from("captain_task_items").insert({ category: values.category, title: values.title.trim(), details: values.details.trim(), priority: values.priority, destination_view: destination, created_by: user.id }).select("id").single()),
      "Task added to the Captain inbox.",
    ).then((saved) => { if (saved) { form.reset(); setShowAdd(false); } });
  };
  const updateTask = (task, status) => run(
    () => read(supabase.rpc("captain_set_task_status", { task_id: task.id, next_status: status })),
    status === "completed" ? "Task completed." : "Task is now in progress.",
  );
  return (
    <section className="captain-task-inbox" aria-labelledby="captain-task-inbox-title">
      <header><div><span>TRIAGE QUEUE</span><h3 id="captain-task-inbox-title">Captain task inbox</h3><p>One place for pending moderation, content, staging, and store work.</p></div><strong>{tasks.length} shown</strong></header>
      <div className="captain-task-toolbar">
        <div role="group" aria-label="Filter Captain tasks">{[["all", "All"], ["priority", "High priority"], ["moderation", "Moderation"], ["content", "Content"], ["store", "Store"]].map(([value, label]) => <button type="button" className={filter === value ? "active" : ""} onClick={() => setFilter(value)} key={value}>{label}</button>)}</div>
        <button type="button" onClick={() => setShowAdd((value) => !value)}>{showAdd ? "Close form" : "+ Add task"}</button>
      </div>
      {showAdd && <form className="captain-task-form" onSubmit={createTask}><div className="form-grid"><label>Category<select name="category" defaultValue="store"><option value="store">Store</option><option value="content">Content</option><option value="moderation">Moderation</option></select></label><label>Priority<select name="priority" defaultValue="normal"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div><label>Task title<input name="title" minLength="3" maxLength="160" required /></label><label>Notes<textarea name="details" rows="3" maxLength="2000" /></label><button type="submit">Add to inbox</button></form>}
      <div className="captain-task-list">
        {tasks.slice(0, 60).map((task) => <article className={`priority-${task.priority || "normal"}`} key={task.id}><div><span>{task.category}</span><strong>{task.title}</strong><p>{task.details || "No additional notes."}</p><small>{task.manual ? `${task.status.replace("_", " ")} · ` : ""}{task.created_at ? new Date(task.created_at).toLocaleString() : "Current task"}</small></div><div className="captain-actions"><button type="button" onClick={() => onOpenView(task.destination_view || "dashboard")}>Open view</button>{task.manual && task.status === "pending" && <button type="button" onClick={() => updateTask(task, "in_progress")}>Start</button>}{task.manual && <button type="button" className="approve" onClick={() => updateTask(task, "completed")}>Complete</button>}</div></article>)}
        {!tasks.length && <p className="captain-task-empty">No pending tasks match this filter.</p>}
      </div>
    </section>
  );
}

function CaptainMissionControl({ data, user, run, onOpenView }) {
  const now = Date.now();
  const count = (items, predicate) => (items || []).filter(predicate).length;
  const metrics = [
    {
      label: "Member reports",
      value: count(data.reports, (item) => !["resolved", "dismissed"].includes(item.status)),
      detail: "Waiting for review or resolution",
      view: "moderation",
      tone: "warning",
    },
    {
      label: "Moderation cases",
      value: count(data.cases, (item) => !["resolved", "dismissed"].includes(item.status)),
      detail: "Open cases across all priorities",
      view: "moderation",
      tone: "warning",
    },
    {
      label: "Safety flags",
      value: count(data.flags, (item) => !["reviewed", "dismissed"].includes(item.status)),
      detail: "Automated detections needing human review",
      view: "moderation",
      tone: "danger",
    },
    {
      label: "Meetup approvals",
      value: count(data.meetups, (item) => item.status === "pending"),
      detail: "Pending meetup decisions",
      view: "meetups",
      tone: "info",
    },
    {
      label: "Service incidents",
      value: count(data.incidents, (item) => item.status !== "resolved"),
      detail: "Active public or internal service updates",
      view: "announcements",
      tone: "danger",
    },
    {
      label: "Scheduled broadcasts",
      value: count(data.announcements, (item) => !item.cancelled_at && new Date(item.publish_at).getTime() > now),
      detail: "Official notices waiting to publish",
      view: "announcements",
      tone: "ready",
    },
  ];
  const maintenance = data.systemState;
  return (
    <div className="captain-mission-control">
      <section className={`captain-service-health${maintenance?.maintenance_enabled ? " is-maintenance" : ""}`}>
        <div>
          <span>SERVICE HEALTH</span>
          <h3>{maintenance?.maintenance_enabled ? "Maintenance restrictions active" : "CrewDeck services available"}</h3>
          <p>{maintenance?.maintenance_status_message || "No active service notice. Live systems are reporting their normal state."}</p>
        </div>
        <strong>{maintenance?.maintenance_enabled ? `${maintenance.maintenance_progress ?? 0}%` : "ONLINE"}</strong>
      </section>
      <div className="captain-mission-grid">
        {metrics.map((metric) => (
          <button type="button" key={metric.label} className={`captain-mission-card ${metric.tone}`} onClick={() => onOpenView(metric.view)}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
            <small>{metric.detail}</small>
            <em>Open view →</em>
          </button>
        ))}
      </div>
      <CaptainTaskInbox data={data} user={user} run={run} onOpenView={onOpenView} />
      <CaptainPermissionPreview />
    </div>
  );
}

function CaptainStagingAndBulk({ data, user, run }) {
  const [bulkPreview, setBulkPreview] = useState(null);
  const [targets, setTargets] = useState([]);
  const toggleTarget = (id) => setTargets((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const createStaging = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const manifest = String(form.get("manifest") || "").split("\n").map((item) => item.trim()).filter(Boolean);
    return run(async () => {
      await read(supabase.from("captain_staging_previews").insert({
        title: form.get("title"),
        summary: form.get("summary"),
        change_manifest: manifest,
        status: "draft",
        created_by: user.id,
      }));
      event.currentTarget.reset();
    }, "Isolated staging preview created.");
  };
  const setStagingStatus = (item, status) => run(
    () => read(supabase.from("captain_staging_previews").update({
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", item.id)),
    `Staging preview marked ${status.replace("_", " ")}.`,
  );
  const prepareBulk = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!targets.length) return;
    const until = new Date(Date.now() + Number(form.get("days")) * 86400000).toISOString();
    return run(async () => {
      const preview = await read(supabase.rpc("captain_prepare_bulk_restriction", {
        target_users: targets,
        restricted_action: form.get("action"),
        until_at: until,
      }));
      setBulkPreview(preview);
    }, "Bulk action preview prepared. No accounts were changed.");
  };
  const applyBulk = () => bulkPreview && run(async () => {
    const applied = await read(supabase.rpc("captain_apply_bulk_restriction", { preview_id: bulkPreview.id }));
    setBulkPreview(applied);
    setTargets([]);
  }, "Bulk restrictions applied from the confirmed preview.");
  const cancelBulk = () => bulkPreview && run(async () => {
    await read(supabase.from("captain_bulk_action_previews").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", bulkPreview.id));
    setBulkPreview(null);
  }, "Bulk action preview cancelled. No accounts were changed.");
  return (
    <div className="captain-staging-workspace">
      <section className="captain-staging-panel">
        <div><span>ISOLATED REVIEW</span><h3>Staging preview</h3><p>Document and review larger changes without touching production data or publishing anything.</p></div>
        <form onSubmit={createStaging} className="stack-form">
          <label>Preview title<input name="title" minLength="3" maxLength="160" required /></label>
          <label>Review summary<textarea name="summary" rows="3" maxLength="3000" /></label>
          <label>Change manifest · one item per line<textarea name="manifest" rows="6" required placeholder="New Captain dashboard\nUpdated public status page" /></label>
          <button type="submit">Create isolated preview</button>
        </form>
        <div className="captain-staging-list">
          {(data.stagingPreviews || []).map((item) => (
            <article key={item.id}><div><strong>{item.title}</strong><small>{item.status.replace("_", " ")} · updated {new Date(item.updated_at).toLocaleString()}</small><p>{item.summary || "No review summary."}</p><ul>{(item.change_manifest || []).map((change) => <li key={change}>{change}</li>)}</ul></div><div className="captain-actions">{item.status === "draft" && <button onClick={() => setStagingStatus(item, "in_review")}>Send to review</button>}{item.status === "in_review" && <><button onClick={() => setStagingStatus(item, "approved")}>Approve</button><button onClick={() => setStagingStatus(item, "rejected")}>Reject</button></>}</div></article>
          ))}
          {!data.stagingPreviews?.length && <p>No staging previews yet.</p>}
        </div>
      </section>
      <section className="captain-bulk-panel">
        <div><span>CONFIRMATION REQUIRED</span><h3>Bulk restriction preview</h3><p>Preview every affected account and the exact proposed change before anything is applied.</p></div>
        <form onSubmit={prepareBulk} className="stack-form">
          <fieldset><legend>Accounts</legend><div className="captain-bulk-targets">{(data.crew || []).filter((person) => person.id !== user.id).map((person) => <label key={person.id}><input type="checkbox" checked={targets.includes(person.id)} onChange={() => toggleTarget(person.id)} /> <span><strong>{person.username}</strong><small>{person.rank || "Crew member"}</small></span></label>)}</div></fieldset>
          <div className="form-grid"><label>Restriction<select name="action">{Object.entries(restrictionNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Duration<select name="days"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></label></div>
          <button type="submit" disabled={!targets.length}>Prepare confirmation preview</button>
        </form>
        {bulkPreview?.status === "prepared" && <article className="captain-bulk-confirmation"><span>EXACT CHANGE PREVIEW</span><h4>{bulkPreview.target_snapshot?.length || 0} account{bulkPreview.target_snapshot?.length === 1 ? "" : "s"}</h4><ul>{(bulkPreview.target_snapshot || []).map((person) => <li key={person.id}><strong>{person.username}</strong><small>{person.rank || "Crew member"}</small></li>)}</ul><p>Apply <strong>{restrictionNames[bulkPreview.proposed_changes?.action]}</strong> until {new Date(bulkPreview.proposed_changes?.expires_at).toLocaleString()}.</p><small>Preview expires {new Date(bulkPreview.expires_at).toLocaleTimeString()}. Applying creates a durable audit record.</small><div className="captain-actions"><button type="button" onClick={applyBulk}>Confirm and apply</button><button type="button" onClick={cancelBulk}>Cancel</button></div></article>}
        <div className="captain-bulk-history"><h4>Recent bulk previews</h4>{(data.bulkPreviews || []).slice(0, 8).map((item) => <p key={item.id}><strong>{item.status}</strong><span>{item.target_snapshot?.length || 0} accounts · {restrictionNames[item.proposed_changes?.action] || item.action_type}</span><small>{new Date(item.created_at).toLocaleString()}</small></p>)}</div>
      </section>
    </div>
  );
}

export default function CaptainControls({
  data,
  user,
  run,
  busy,
  onNotice,
  notice,
  onRefresh,
  refreshing = false,
  refreshVersion = 0,
  communityOperations,
}) {
  const [question, setQuestion] = useState(null);
  const resolver = useRef(null);
  const [target, setTarget] = useState("");
  const [action, setAction] = useState("site");
  const [days, setDays] = useState("1");
  const [bans, setBans] = useState([]);
  const [banError, setBanError] = useState("");
  const [activeView, setActiveView] = useState("dashboard");
  const viewNavRef = useRef(null);
  useEffect(() => {
    const nav = viewNavRef.current;
    if (!nav) return;
    const wheel = (event) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const maxScroll = nav.scrollWidth - nav.clientWidth;
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? nav.clientWidth : 1;
      const next = Math.max(0, Math.min(maxScroll, nav.scrollLeft + event.deltaY * multiplier));
      // Let the page continue scrolling once the strip reaches either end.
      if (Math.abs(next - nav.scrollLeft) < 1) return;
      event.preventDefault();
      nav.scrollLeft = next;
    };
    nav.addEventListener("wheel", wheel, { passive: false });
    return () => nav.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const nav = viewNavRef.current;
    const current = nav?.querySelector("[aria-current=page]");
    if (!current) return;
    const bounds = nav.getBoundingClientRect();
    const button = current.getBoundingClientRect();
    if (button.right > bounds.right) nav.scrollLeft += button.right - bounds.right + 10;
    if (button.left < bounds.left) nav.scrollLeft -= bounds.left - button.left + 10;
  }, [activeView]);
  const person = (id) => data.crew?.find((item) => item.id === id);
  const name = (id) => person(id)?.username || "Former member";
  const pending =
    data.meetups?.filter(
      (item) =>
        item.status === "pending" &&
        (!item.with_user_id ||
          person(item.with_user_id)?.rank?.toLowerCase() === "captain"),
    ) || [];
  const requiresCaptainApproval = (item) =>
    !item.with_user_id ||
    person(item.with_user_id)?.rank?.toLowerCase() === "captain";
  const selectedRestrictions =
    data.restrictions?.filter((item) => item.user_id === target) || [];
  function ask(text, input = true) {
    return new Promise((resolve) => {
      resolver.current = resolve;
      setQuestion({ text, input });
    });
  }
  function answer(value) {
    resolver.current?.(value);
    resolver.current = null;
    setQuestion(null);
  }
  useEffect(() => () => resolver.current?.(null), []);
  async function loadBans() {
    try {
      setBans(
        (await captainFunction("manage-permanent-ban", { action: "list" }))
          .bans || [],
      );
      setBanError("");
    } catch (error) {
      setBanError(error.message);
    }
  }
  useEffect(() => {
    loadBans();
  }, [refreshVersion]);
  async function removeAccount(mode) {
    if (!target || target === user.id) return;
    const username = name(target);
    const warning =
      mode === "delete"
        ? `Delete ${username}'s account and data, including shared direct conversations? This does not block them from signing up again. Type their username to confirm:`
        : `Permanently ban ${username} and delete their account and data, including shared direct conversations? Their email and username will be blocked. Type their username to confirm:`;
    if ((await ask(warning)) !== username) return;
    await run(
      async () => {
        await captainFunction("manage-permanent-ban", {
          action: mode,
          userId: target,
        });
        setTarget("");
        await loadBans();
      },
      mode === "delete"
        ? "Account deleted. This person may sign up again."
        : "Account deleted and identity permanently blocked.",
    );
  }
  async function decideMeetup(item, status) {
    const reason =
      status === "denied"
        ? (await ask("Why are you denying this meetup request?"))?.trim()
        : null;
    if (status === "denied" && !reason) return;
    let emailError;
    await run(
      async () => {
        await read(
          supabase
            .from("meetup_requests")
            .update({ status, ...(reason ? { admin_reason: reason } : {}) })
            .eq("id", item.id)
            .select("id")
            .single(),
        );
        try {
          await captainFunction("send-meetup-email", {
            meetupId: item.id,
            status,
            reason,
          });
        } catch (error) {
          emailError = error.message;
        }
      },
      status === "approved"
        ? "Meetup approved. The user has been notified."
        : "Meetup denied. The user has been notified.",
    );
    if (emailError) onNotice(`Meetup updated, but email failed: ${emailError}`);
  }
  async function changeFriend(task) {
    await run(async () => {
      await task();
      await read(
        supabase
          .from("site_settings")
          .update({ trusted_friends_last_updated: new Date().toISOString() })
          .eq("id", 1)
          .select("id")
          .single(),
      );
    });
  }
  async function addFriend(category) {
    const value = (await ask("Enter your friend's name:"))?.trim();
    if (!value) return;
    await changeFriend(() =>
      read(
        supabase.from("trusted_friends").insert({
          name: value,
          category,
          position:
            Math.max(
              0,
              ...(data.friends || []).map((item) => item.position || 0),
            ) + 1,
        }),
      ),
    );
  }
  async function moveFriend(friend, direction) {
    const siblings = data.friends.filter(
      (item) => item.category === friend.category,
    );
    const neighbor =
      siblings[siblings.findIndex((item) => item.id === friend.id) + direction];
    if (!neighbor) return;
    await changeFriend(async () => {
      await read(
        supabase
          .from("trusted_friends")
          .update({ position: neighbor.position })
          .eq("id", friend.id)
          .select("id")
          .single(),
      );
      await read(
        supabase
          .from("trusted_friends")
          .update({ position: friend.position })
          .eq("id", neighbor.id)
          .select("id")
          .single(),
      );
    });
  }
  async function changeRestriction(remove) {
    if (!target) return;
    await run(
      () =>
        read(
          supabase.rpc("manage_user_restriction", {
            target_user: target,
            restricted_action: action,
            until_at: remove
              ? null
              : new Date(Date.now() + Number(days) * 86400000).toISOString(),
          }),
        ),
      remove ? "Restriction removed." : "Restriction applied.",
    );
  }
  return (
    <div className="captain-page">
      <section className="calendar-container">
        <h1 className="calendar-title">Captain Control Center</h1>
        <p>Manage meetups, community settings, music, and security systems.</p>
        <div className="captain-status" role="status">
          {notice || "Captain access confirmed. Welcome to the control center."}
        </div>
        <button
          type="button"
          className="captain-refresh"
          onClick={onRefresh}
          disabled={busy || refreshing}
          aria-busy={refreshing}
        >
          {refreshing ? "↻ Refreshing…" : "↻ Refresh panel"}
        </button>
      </section>
      <nav ref={viewNavRef} className="captain-view-nav" aria-label="Captain Panel views" tabIndex={0}>
        {[
          ["dashboard", "Mission Control"],
          ["announcements", "Announcements"],
          ["crew", "Crew administration"],
          ["meetups", "Meetups"],
          ["content", "Content"],
          ["staging", "Staging & bulk"],
          ["moderation", "Moderation"],
          ["sales", "Sales"],
          ["security", "Security"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={activeView === value ? "active" : ""}
            aria-current={activeView === value ? "page" : undefined}
            onClick={() => setActiveView(value)}
          >
            {label}
          </button>
        ))}
      </nav>
      <fieldset className="captain-controls" disabled={busy}>
        {activeView === "sales" && <CaptainSalesDashboard />}
        <CaptainSection
          id="mission-control"
          icon="⌁"
          title="Mission Control"
          description="A privacy-safe summary of service health and the work that needs attention."
          status="Live overview"
          tone="blue"
          defaultOpen
          hidden={activeView !== "dashboard"}
        >
          <CaptainMissionControl data={data} user={user} run={run} onOpenView={setActiveView} />
        </CaptainSection>
        <CaptainSection
          id="staging-bulk"
          icon="◫"
          title="Staging & bulk changes"
          description="Review isolated change plans and confirmation-first account actions."
          status="No automatic publication"
          tone="blue"
          defaultOpen
          hidden={activeView !== "staging"}
        >
          <CaptainStagingAndBulk data={data} user={user} run={run} />
        </CaptainSection>
        <CaptainSection
          id="community-operations"
          icon={<Megaphone />}
          title="Community Operations"
          description="Publish announcements, review reports, inspect audit history, and manage maintenance."
          status="Community tools"
          tone="blue"
          hidden={activeView !== "announcements"}
        >
          {communityOperations}
        </CaptainSection>
        <CaptainSection
          id="crew-directory"
          icon="👥"
          title="Crew Directory"
          description="Captain-only member directory, identity details, and nearby moderation actions."
          status={`${data.crew?.length || 0} members`}
          tone="blue"
          hidden={activeView !== "crew"}
        >
          <CaptainCrewDirectory crew={data.crew || []} run={run} setTarget={setTarget} />
        </CaptainSection>
        <CaptainSection
          id="physical-access-key"
          icon={<KeyRound />}
          title="Physical App Access Key"
          description="Use one removable USB drive or SD card to unlock CrewDeck and show a privacy cover when it is removed."
          status="Local device security"
          tone="blue"
          hidden={activeView !== "security"}
        >
          <PhysicalAccessKey />
        </CaptainSection>
        <CaptainSection
          id="meetup-management"
          icon="📅"
          title="Meetup Management"
          description="Manage incoming requests and scheduled events."
          status={
            pending.length ? `${pending.length} Pending` : "No Pending Requests"
          }
          tone={pending.length ? "yellow" : "green"}
          defaultOpen
          hidden={activeView !== "meetups"}
        >
          {["pending", "approved"].map((status) => (
            <div className="captain-section" key={status}>
              <h2>
                {status === "pending"
                  ? "Pending Meetup Requests"
                  : "Scheduled Meetups"}
              </h2>
              <p>
                {status === "pending"
                  ? "Requests waiting for approval:"
                  : "Approved upcoming meetups:"}
              </p>
              <div className="captain-meetup-grid">
                {!data.meetups?.some((item) => item.status === status) && (
                  <p>
                    {status === "pending"
                      ? "No pending meetup requests 🚀"
                      : "No scheduled meetups yet 🚀"}
                  </p>
                )}
                {data.meetups
                  ?.filter((item) => item.status === status)
                  .map((item) => (
                    <article className="meetup-request-card" key={item.id}>
                      <h3>{name(item.user_id)}</h3>
                      <p>
                        👥 With{" "}
                        {item.with_user_id
                          ? name(item.with_user_id)
                          : "the Captain"}
                      </p>
                      {item.with_user_id && (
                        <p>✉️ Invitation {item.invitee_status || "pending"}</p>
                      )}
                      <p>
                        📅{" "}
                        {meetupInstant(item).toLocaleDateString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </p>
                      <p>
                        ⏰{" "}
                        {meetupInstant(item).toLocaleTimeString(undefined, {
                          hour: "numeric",
                          minute: "2-digit",
                          timeZoneName: "short",
                        })}
                      </p>
                      <p>⌛ {item.duration} hour(s)</p>
                      <p>💬 {item.message || "No message"}</p>
                      {status === "pending" &&
                        requiresCaptainApproval(item) && (
                          <div className="captain-actions">
                            <button
                              className="approve"
                              disabled={
                                Boolean(item.with_user_id) &&
                                item.invitee_status !== "accepted"
                              }
                              title={
                                item.with_user_id &&
                                item.invitee_status !== "accepted"
                                  ? "Waiting for the invited member to accept"
                                  : "Approve meetup"
                              }
                              onClick={() => decideMeetup(item, "approved")}
                            >
                              ✅ Approve
                            </button>
                            <button
                              className="deny"
                              onClick={() => decideMeetup(item, "denied")}
                            >
                              ❌ Deny
                            </button>
                          </div>
                        )}
                      {status === "pending" &&
                        !requiresCaptainApproval(item) && (
                          <p className="micro-copy">
                            Waiting for the invited crew member. This meetup
                            will confirm automatically when they accept.
                          </p>
                        )}
                    </article>
                  ))}
              </div>
            </div>
          ))}
        </CaptainSection>
        <CaptainSection
          id="community-management"
          icon="👥"
          title="Community Management"
          description="Manage trusted friends and community sections."
          status="Community System"
          hidden={activeView !== "crew"}
        >
          <div className="captain-section">
            <h2>Trusted Friends Manager</h2>
            <p>Manage who appears on the Trust In Friends page.</p>
            {[
              ["fully", "Fully Trusted Friends", "Fully Trusted"],
              ["semi", "Semi Trusted Friends", "Semi Trusted"],
              ["irl", "IRL Friends", "IRL Friend"],
            ].map(([category, label, short]) => (
              <div className="trust-editor-category" key={category}>
                <h3>{label}</h3>
                {data.friends
                  ?.filter((item) => item.category === category)
                  .map((friend, index, list) => (
                    <div className="trusted-edit-card" key={friend.id}>
                      <span>
                        #{index + 1} {friend.name}
                      </span>
                      <div className="captain-actions">
                        <button
                          disabled={index === 0}
                          onClick={() => moveFriend(friend, -1)}
                          aria-label={`Move ${friend.name} up`}
                        >
                          ⬆
                        </button>
                        <button
                          disabled={index === list.length - 1}
                          onClick={() => moveFriend(friend, 1)}
                          aria-label={`Move ${friend.name} down`}
                        >
                          ⬇
                        </button>
                        <button
                          aria-label={`Remove ${friend.name}`}
                          onClick={async () => {
                            if (
                              await ask(
                                `Remove ${friend.name} from trusted friends?`,
                                false,
                              )
                            )
                              changeFriend(() =>
                                read(
                                  supabase
                                    .from("trusted_friends")
                                    .delete()
                                    .eq("id", friend.id),
                                ),
                              );
                          }}
                        >
                          ❌
                        </button>
                      </div>
                    </div>
                  ))}
                <button
                  className="captain-button"
                  onClick={() => addFriend(category)}
                >
                  Add {short}
                </button>
              </div>
            ))}
          </div>
        </CaptainSection>
        <CaptainSection
          id="music-management"
          icon="🎵"
          title="Music Management"
          description="Manage artists, songs, and genres shown on the Music page."
          status={`${data.artists?.length || 0} Artists · ${data.songs?.length || 0} Songs · ${data.genres?.length || 0} Genres`}
          hidden={activeView !== "content"}
        >
          <CaptainMusic data={data} run={run} ask={ask} onNotice={onNotice} />
        </CaptainSection>
        <CaptainSection
          id="website-content"
          icon="✎"
          title="Information Website"
          description="Edit and preview public information without changing site code."
          status={data.siteContent?.published_at ? "Published content" : "Draft only"}
          tone="blue"
          hidden={activeView !== "content"}
        >
          <CaptainSiteContent content={data.siteContent} run={run} />
        </CaptainSection>
        <CaptainSection
          id="message-management"
          icon="💬"
          title="Message Management"
          description="Review a conversation when a crew member opens a Discord ticket."
          hidden={activeView !== "moderation"}
        >
          <CaptainMessages
            refreshVersion={refreshVersion}
            data={data}
            user={user}
            run={run}
            onNotice={onNotice}
          />
        </CaptainSection>
        <CaptainSection
          id="reports-management"
          icon="🚩"
          title="Member Reports"
          description="Review private reports and open the reported member’s moderation controls."
          status={`${data.reports?.filter((item) => item.status === "open").length || 0} Open`}
          tone={
            data.reports?.some((item) => item.status === "open")
              ? "yellow"
              : "green"
          }
          hidden={activeView !== "moderation"}
        >
          <CaptainReports
            reports={data.reports}
            user={user}
            name={name}
            run={run}
            setTarget={setTarget}
          />
        </CaptainSection>
        <CaptainSection
          id="moderation-management"
          icon="⚖️"
          title="User Moderation"
          description="Review active actions and manage crew access."
          hidden={activeView !== "moderation"}
        >
          <div className="captain-section">
            <h2>Moderation appeals</h2>
            <p>
              Review the restriction, member explanation, and decision history
              together.
            </p>
            <CaptainAppeals
              appeals={data.appeals || []}
              user={user}
              name={name}
              run={run}
              setTarget={setTarget}
            />
          </div>
          <div className="captain-moderation-form">
            <label>
              User
              <select
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              >
                <option value="">Choose a user</option>
                {data.crew?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.username}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Action
              <select
                value={action}
                onChange={(event) => setAction(event.target.value)}
              >
                {Object.entries(restrictionNames).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Duration
              <select
                value={days}
                onChange={(event) => setDays(event.target.value)}
              >
                {[
                  [1, "1 day"],
                  [7, "7 days"],
                  [30, "30 days"],
                  [90, "90 days"],
                  [365, "1 year"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={!target} onClick={() => changeRestriction(false)}>
              Apply restriction
            </button>
            <button disabled={!target} onClick={() => changeRestriction(true)}>
              Remove restriction
            </button>
            <button
              disabled={!target || target === user.id}
              className="captain-moderation-danger"
              onClick={() => removeAccount("delete")}
            >
              Delete account only
            </button>
            <button
              disabled={!target || target === user.id}
              className="captain-moderation-danger"
              onClick={() => removeAccount("ban")}
            >
              Permanently ban and delete account
            </button>
            <p className="captain-moderation-selected">
              {!target
                ? "Choose a user to review their restrictions."
                : selectedRestrictions.length
                  ? `Selected user: ${selectedRestrictions.map((item) => `${restrictionNames[item.action]} until ${new Date(item.expires_at).toLocaleString()}`).join(" · ")}`
                  : "Selected user has no active restrictions."}
            </p>
          </div>
          <div className="captain-moderation-overview">
            <div className="captain-moderation-overview-heading">
              <h3>
                Active moderation actions{" "}
                <span>({data.restrictions?.length || 0})</span>
              </h3>
              <p>
                Current restrictions across the crew. Expired actions are
                hidden.
              </p>
            </div>
            <div className="captain-moderation-action-list">
              {!data.restrictions?.length && (
                <p>No active restrictions across the crew.</p>
              )}
              {data.restrictions?.map((item) => (
                <article
                  className="captain-moderation-action-card"
                  key={`${item.user_id}:${item.action}`}
                >
                  <div>
                    <strong>{name(item.user_id)}</strong>
                    <span className="captain-moderation-action-name">
                      {restrictionNames[item.action]}
                    </span>
                    <small>
                      Expires {new Date(item.expires_at).toLocaleString()}
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      setTarget(item.user_id);
                      setAction(item.action);
                    }}
                  >
                    Manage
                  </button>
                </article>
              ))}
            </div>
            <div className="captain-moderation-overview-heading captain-moderation-permanent-heading">
              <h3>Permanent bans</h3>
              <p>
                Blocked identities remain here after their accounts are deleted.
              </p>
            </div>
            <div className="captain-moderation-action-list">
              {banError && <p role="alert">{banError}</p>}
              {!banError && !bans.length && <p>No permanent bans.</p>}
              {bans.map((ban) => (
                <article
                  className="captain-moderation-action-card"
                  key={ban.id}
                >
                  <div>
                    <strong>{ban.username}</strong>
                    <small>{ban.email}</small>
                  </div>
                  <button
                    onClick={() =>
                      run(async () => {
                        await captainFunction("manage-permanent-ban", {
                          action: "unban",
                          banId: ban.id,
                        });
                        await loadBans();
                      }, "Identity unblocked. They can create a new account.")
                    }
                  >
                    Unban
                  </button>
                </article>
              ))}
            </div>
          </div>
        </CaptainSection>
        <CaptainSection
          id="security-management"
          icon="🛡️"
          title="Security Protocol"
          description="Manage safety controls and restricted systems."
          status={`Safe Mode ${data.settings?.safe_mode ? "ACTIVE" : "OFF"}`}
          tone={data.settings?.safe_mode ? "red" : "green"}
          hidden={activeView !== "security"}
        >
          <div
            className={`safe-mode-control${data.settings?.safe_mode ? " safe-mode-active" : ""}`}
          >
            <h3>Security Protocol</h3>
            <button
              className={`safe-toggle${data.settings?.safe_mode ? " active" : ""}`}
              disabled={!data.settings}
              aria-pressed={Boolean(data.settings?.safe_mode)}
              onClick={() =>
                run(() =>
                  read(
                    supabase
                      .from("site_settings")
                      .update({
                        safe_mode: !data.settings.safe_mode,
                        updated_at: new Date().toISOString(),
                      })
                      .eq("id", 1)
                      .select("id")
                      .single(),
                  ),
                )
              }
            >
              🛡️ SAFE_MODE: {data.settings?.safe_mode ? "ACTIVE" : "OFF"}
            </button>
            <p>
              {data.settings?.safe_mode
                ? "Restricted systems locked."
                : "All restricted systems available."}
            </p>
          </div>
        </CaptainSection>
      </fieldset>
      {question && (
        <Modal title="Captain confirmation" onClose={() => answer(null)}>
          <form
            className="captain-confirm-form"
            onSubmit={(event) => {
              event.preventDefault();
              answer(
                question.input
                  ? event.currentTarget.elements.answer.value
                  : true,
              );
            }}
          >
            <Field label={question.text}>
              {question.input && (
                <input
                  name="answer"
                  autoFocus
                  required
                  autoComplete="off"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") answer(null);
                  }}
                />
              )}
            </Field>
            <div className="captain-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => answer(null)}
              >
                Cancel
              </button>
              <button autoFocus={!question.input} className="button primary">
                Confirm
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
