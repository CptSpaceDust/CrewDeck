import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const appRoot = new URL("../src/renderer/", import.meta.url);
const repoRoot = process.env.CREWDECK_WEBSITE_ROOT
  ? pathToFileURL(`${resolve(process.env.CREWDECK_WEBSITE_ROOT)}${sep}`)
  : new URL("../../", import.meta.url);
const app = (path) => readFileSync(new URL(path, appRoot), "utf8");
const repo = (path) => readFileSync(new URL(path, repoRoot), "utf8");

test("friend discovery requires an exact submitted username on app and website", () => {
  const desktop = app("pages/FriendsPage.jsx");
  const website = repo("js/crew.js");
  const migration = repo("supabase/migrations/20261128033258_private_friend_discovery.sql");
  for (const source of [desktop, website]) {
    assert.match(source, /find_profile_by_exact_username/);
    assert.match(source, /request_friendship/);
  }
  assert.match(repo("supabase/migrations/20261212015056_crewdeck_friend_requests_301.sql"), /public\.can_interact_with\(target_user, 'friend'\)/);
  assert.doesNotMatch(website, /\.from\("profiles"\)[\s\S]{0,160}\.order\(/);
  assert.match(migration, /lower\(trim\(profile\.username\)\) = lower\(trim\(search_username\)\)/);
});

test("the public app directory is retired while profile routes remain", () => {
  const sidebar = app("components/Sidebar.jsx");
  const routes = app("App.jsx");
  assert.doesNotMatch(sidebar, /Crew Directory/);
  assert.match(sidebar, /Friends/);
  assert.match(routes, /Profile/);
  assert.match(routes, /case "crew"[\s\S]{0,160}<FriendsPage/);
});

test("Captain-only directories edit identity beside moderation", () => {
  const desktop = app("components/CaptainControls.jsx");
  const website = repo("CaptainPanel.html");
  const webLogic = repo("js/captainModeration.js");
  const migration = repo("supabase/migrations/20261128040100_captain_directory.sql");
  for (const source of [desktop, website]) assert.match(source, /Crew Directory/);
  assert.match(desktop, /Open moderation/);
  assert.match(webLogic, /Open moderation/);
  assert.match(webLogic, /captain_update_crew_identity/);
  assert.match(migration, /Captain access required/);
  assert.match(migration, /profile_title/);
});

test("profile privacy previews exist on desktop and website", () => {
  const desktop = app("pages/CommunityPagesV2.jsx");
  const website = repo("Profile.html");
  const webLogic = repo("js/profile.js");
  for (const source of [desktop, website]) assert.match(source, /PRIVACY PREVIEW/);
  for (const source of [desktop, webLogic]) {
    assert.match(source, /badges_visibility/);
    assert.match(source, /availability_visibility/);
    assert.match(source, /activity_visibility/);
  }
});

test("Captain Panel uses purpose-based views and a previewed website editor", () => {
  const desktop = app("components/CaptainControls.jsx");
  const website = repo("CaptainPanel.html");
  const migration = repo("supabase/migrations/20261128043000_site_content_editor.sql");
  for (const source of [desktop, website]) {
    assert.match(source, /Crew administration/);
    assert.match(source, /Moderation/);
    assert.match(source, /Information Website/);
    assert.match(source, /WEBSITE PREVIEW/);
  }
  assert.match(migration, /captain_save_site_content/);
  assert.match(migration, /get_public_site_content/);
  assert.match(migration, /site_content_captain_insert/);
  assert.match(migration, /site_content_captain_update/);
});

test("Mission Control and role preview stay aggregate and read-only", () => {
  const desktop = app("components/CaptainControls.jsx");
  const page = app("pages/CaptainPage.jsx");
  const website = repo("CaptainPanel.html");
  const webLogic = repo("js/captainMissionControl.js");
  for (const source of [desktop, website]) {
    assert.match(source, /Mission Control/);
    assert.match(source, /Permission preview/);
    assert.match(source, /does not change anyone's rank, role, or permissions/);
  }
  for (const source of [page, webLogic]) {
    assert.match(source, /community_system_state/);
    assert.match(source, /moderation_cases/);
    assert.match(source, /community_announcements/);
    assert.match(source, /member_welfare_requests/);
  }
  assert.doesNotMatch(webLogic, /captain_update_crew_identity|\.from\("profiles"\)\.update/);
});

test("public status and scheduled announcement lifecycle are shared safely", () => {
  const statusPage = repo("Status.html");
  const statusLogic = repo("js/serviceStatus.js");
  const webStatus = repo("js/navbar.js");
  const appStatus = app("components/DesktopEnhancements.jsx");
  const captainApp = app("components/CaptainOperations.jsx");
  const captainWeb = repo("js/captainAdvancedTools.js");
  const migration = repo("supabase/migrations/20261128162113_captain_status_and_announcement_delivery.sql");
  assert.match(statusPage, /Service status/);
  assert.match(statusLogic, /get_public_service_status/);
  assert.match(migration, /service_incidents/);
  assert.match(migration, /public_reads_public_service_incidents/);
  assert.match(migration, /cancelled_at is null/);
  for (const source of [webStatus, appStatus]) assert.match(source, /is\("cancelled_at", null\)/);
  for (const source of [captainApp, captainWeb]) {
    assert.match(source, /announcementLifecycle/);
    assert.match(source, /Service incident published/);
    assert.match(source, /Announcement cancelled/);
  }
});

test("moderation cases track assignment, evidence access, decisions, and history", () => {
  const captainApp = app("components/CaptainOperations.jsx");
  const captainWeb = repo("js/captainAdvancedTools.js");
  const migration = repo("supabase/migrations/20261128163045_moderation_case_management.sql");
  for (const source of [captainApp, captainWeb]) {
    assert.match(source, /evidence_access_user_ids/);
    assert.match(source, /Decision or resolution note|decision note/);
    assert.match(source, /Resolution history/);
    assert.match(source, /moderation_case_events/);
  }
  assert.match(migration, /explicitly_shared_case_evidence/);
  assert.match(migration, /record_moderation_case_timeline/);
  assert.match(migration, /decision_recorded/);
  assert.match(migration, /created_by = \(select auth\.uid\(\)\)/);
});

test("staging previews stay isolated and bulk actions require a server preview", () => {
  const captainApp = app("components/CaptainControls.jsx");
  const captainWeb = repo("js/captainStagingBulk.js");
  const website = repo("CaptainPanel.html");
  const migration = repo("supabase/migrations/20261128163649_captain_staging_and_bulk_previews.sql");
  for (const source of [captainApp, captainWeb, website]) {
    assert.match(source, /Staging preview|staging preview/i);
    assert.match(source, /Bulk restriction preview|bulk action preview/i);
    assert.match(source, /No accounts were changed|No automatic publication/);
  }
  for (const source of [captainApp, captainWeb]) {
    assert.match(source, /captain_prepare_bulk_restriction/);
    assert.match(source, /captain_apply_bulk_restriction/);
    assert.match(source, /target_snapshot/);
  }
  assert.match(migration, /cardinality\(target_ids\) between 1 and 100/);
  assert.match(migration, /prepared\.status <> 'prepared'/);
  assert.match(migration, /expires_at <= now\(\)/);
  assert.match(migration, /perform public\.manage_user_restriction/);
});

test("Captain task inbox aggregates triage sources and keeps manual tasks Captain-only", () => {
  const captainApp = app("components/CaptainControls.jsx");
  const captainPage = app("pages/CaptainPage.jsx");
  const captainWeb = repo("js/captainMissionControl.js");
  const website = repo("CaptainPanel.html");
  const migration = repo("supabase/migrations/20261128212025_captain_task_inbox.sql");
  for (const source of [captainApp, website]) {
    assert.match(source, /Captain task inbox/);
    assert.match(source, /High priority/);
    assert.match(source, /Store/);
  }
  assert.match(captainWeb, /captain-task-list/);
  assert.match(captainWeb, /taskFilter/);
  assert.match(captainApp, /data\.captainTasks/);
  assert.match(captainPage, /captain_task_items/);
  assert.match(captainWeb, /captain_set_task_status/);
  assert.match(migration, /private\.is_captain/);
  assert.match(migration, /category in \('moderation', 'content', 'store'\)/);
  assert.match(migration, /status in \('pending', 'in_progress', 'completed', 'dismissed'\)/);
});

test("unanswered friend requests announce and enforce a 30-day expiration", () => {
  const desktop = app("pages/FriendsPage.jsx");
  const website = repo("js/crew.js");
  const migration = repo("supabase/migrations/20261128212729_friend_request_expiration.sql");
  for (const source of [desktop, website]) {
    assert.match(source, /expire_stale_friend_requests/);
    assert.match(source, /expire after 30 days|expires after 30 days/i);
    assert.match(source, /expires_at/);
  }
  assert.match(migration, /interval '30 days'/);
  assert.match(migration, /status in \('pending', 'accepted', 'declined', 'expired'\)/);
  assert.match(migration, /friendships_prepare_expiry/);
  assert.match(migration, /security definer/);
});

test("optional profile identity fields use owner-only storage and privacy-aware reads", () => {
  const desktopEditor = app("pages/CommunityPagesV2.jsx");
  const desktopProfile = app("pages/EnhancedCommunityPages.jsx");
  const website = repo("Profile.html");
  const webLogic = repo("js/profile.js");
  const migration = repo("supabase/migrations/20261128213115_profile_identity_refinements.sql");
  for (const source of [desktopEditor, website, webLogic]) {
    assert.match(source, /pronunciation/i);
    assert.match(source, /pronouns_visibility|pronouns-visibility/);
    assert.match(source, /secondary_display_name|secondary-name/);
    assert.match(source, /status_emoji|status-emoji/);
    assert.match(source, /social_link_order|social-link-order/);
  }
  assert.match(desktopProfile, /get_profile_identity/);
  assert.match(migration, /profile_identity_owner/);
  assert.match(migration, /friendship\.status = 'accepted'/);
  assert.match(migration, /revoke all on public\.profile_identity_details from public, anon, authenticated/);
});

test("retired Captain automation and board JSON editors are no longer mounted", () => {
  assert.doesNotMatch(app("components/CaptainControls.jsx"), /CaptainAutomationStudio/);
  assert.doesNotMatch(app("components/CommunityBoardWorkspace.jsx"), /Allowed transitions \(JSON\)|Captain workflow editor/);
  assert.doesNotMatch(repo("CaptainPanel.html"), /captainAutomationStudio\.js/);
  assert.doesNotMatch(repo("js/communityBoardWorkspace.js"), /Allowed transitions \(JSON\)|Captain workflow editor/);
});
