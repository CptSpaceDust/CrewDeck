const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("community foundation covers membership, channels, governance, and server enforcement", () => {
  const sql = read("supabase/migrations/20261125010000_true_communities.sql");
  for (const table of [
    "communities",
    "community_members",
    "community_roles",
    "community_member_roles",
    "community_channels",
    "community_channel_permissions",
    "community_channel_messages",
    "community_invites",
    "community_ownership_transfers",
    "community_events",
    "community_event_hosts",
    "community_event_rsvps",
    "community_event_volunteer_roles",
    "community_event_volunteers",
    "community_forum_templates",
    "community_forum_topics",
    "community_forum_replies",
    "community_forum_tags",
    "community_forum_subscriptions",
    "community_polls",
    "community_poll_votes",
    "community_voice_participants",
    "community_stage_speaker_grants",
    "community_member_warnings",
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(sql, /private\.is_community_member/);
  assert.match(sql, /private\.can_manage_community/);
  assert.match(sql, /private\.can_view_community_channel/);
  assert.match(sql, /enforce_community_slow_mode_trigger/);
  assert.match(sql, /enforce_voice_capacity_trigger/);
});

test("official community, invitations, tiers, and ownership transfer are protected", () => {
  const sql = read("supabase/migrations/20261125010000_true_communities.sql");
  const captainJoin = read(
    "supabase/migrations/20261127160811_captain_direct_community_join.sql",
  );
  assert.match(sql, /Official CptSpaceDust Community/);
  assert.match(sql, /prevent_official_community_leave_trigger/);
  assert.match(sql, /Anyone-can-join communities require the Crewmate or Officer supporter tier/);
  assert.match(sql, /accept_community_invite/);
  assert.match(sql, /join_open_community/);
  assert.match(sql, /respond_to_community_ownership_transfer/);
  assert.match(sql, /status in \('pending', 'accepted', 'declined', 'cancelled', 'expired'\)/);
  assert.match(captainJoin, /private\.is_captain/);
  assert.match(captainJoin, /join_community_as_captain/);
  assert.match(captainJoin, /lower\(coalesce\(profile\.rank, ''\)\) = 'captain'/);
  assert.match(captainJoin, /membership_role[\s\S]*'member'/);
  assert.match(captainJoin, /revoke all on function public\.join_community_as_captain\(uuid\) from public, anon/);
  assert.match(captainJoin, /or private\.is_captain\(\(select auth\.uid\(\)\)\)/);
});

test("community events, forums, polls, and voice stages use shared records", () => {
  const sql = read("supabase/migrations/20261125010000_true_communities.sql");
  const safety = read(
    "supabase/migrations/20261128031649_community_safety_event_notes.sql",
  );
  assert.match(sql, /response in \('going', 'maybe', 'cant_attend'\)/);
  assert.match(safety, /create table if not exists public\.community_event_host_notes/);
  assert.match(safety, /alter table public\.community_events drop column if exists host_notes/);
  assert.match(safety, /private\.can_manage_community_event/);
  assert.match(sql, /duplicate_of uuid references public\.community_forum_topics/);
  assert.match(sql, /find_similar_community_topics/);
  assert.match(sql, /participation_role.*speaker.*audience/);
  assert.match(sql, /voice_capacity integer/);
  assert.match(sql, /community_channel_id uuid unique references public\.community_channels/);
  assert.match(sql, /active_voice_calls_single_context_check/);
  assert.match(sql, /active_voice_calls_create_participants/);
  assert.match(sql, /stage_speaker_grants_managed/);
  assert.match(sql, /voice_participants_join/);
  assert.match(sql, /participation_role = 'audience'/);
  assert.match(sql, /community_id uuid references public\.communities.*community_board_posts/si);
  assert.match(sql, /source_board_post_id uuid unique/);
  assert.match(sql, /source_board_comment_id uuid unique/);
  assert.match(sql, /'ideas'.*'collaborations'.*'help-requests'.*'bug-reports'/s);
});

test("desktop and integrated web expose the shared community workspace", () => {
  const desktop = read("app/src/renderer/pages/CommunitiesHubPage.jsx");
  const data = read("app/src/renderer/lib/communities.js");
  const app = read("app/src/renderer/App.jsx");
  const sidebar = read("app/src/renderer/components/Sidebar.jsx");
  const web = read("Communities.html");
  const webJs = read("js/communities.js");
  const shell = read("CrewDeck.html");
  const token = read("supabase/functions/livekit-voice-token/index.ts");
  const webCall = read("js/voiceCallWindow.js");
  assert.match(desktop, /Community rules acknowledged/);
  assert.match(desktop, /community_channel_messages/);
  assert.match(desktop, /Going/);
  assert.match(desktop, /Community polls/);
  assert.match(desktop, /Channel permissions wizard/);
  assert.match(desktop, /Effective access preview/);
  assert.match(desktop, /Community calendar/);
  assert.match(desktop, /Volunteer roles/);
  assert.match(desktop, /Similar discussions/);
  assert.match(desktop, /replyToForumTopic/);
  assert.match(desktop, /Nickname in this community/);
  assert.match(desktop, /Transfer ownership/);
  assert.match(desktop, /Role icons/);
  assert.match(desktop, /Assign community roles/);
  assert.match(desktop, /Manage event co-hosts/);
  assert.match(desktop, /joinSelectedCommunity/);
  assert.match(desktop, /joinCommunityRoom/);
  assert.match(desktop, /community_voice_participants/);
  assert.match(desktop, /setStageSpeaker/);
  assert.match(desktop, /community_stage_speaker_grants/);
  assert.match(desktop, /channel_key: forumChannel\.id/);
  assert.match(desktop, /createForumTemplate/);
  assert.match(desktop, /createForumTag/);
  assert.match(desktop, /createCommunityPoll/);
  assert.match(desktop, /Compare attendee availability/);
  assert.match(desktop, /draggable=\{canManage\}/);
  assert.match(desktop, /community_forum_topic_tags/);
  assert.match(data, /subscribeToCommunity/);
  assert.match(data, /join_open_community/);
  assert.match(data, /join_community_as_captain/);
  assert.match(data, /community_member_roles/);
  assert.match(data, /acknowledge_community_warning/);
  assert.match(data, /community_event_host_notes/);
  assert.match(app, /CommunitiesHubPage/);
  assert.match(sidebar, /\["communities", "Communities"/);
  assert.match(web, /data-community-app/);
  assert.match(webJs, /community_event_rsvps/);
  assert.match(webJs, /community_channel_messages/);
  assert.match(webJs, /Invitation links/);
  assert.match(webJs, /respond_to_community_ownership_transfer/);
  assert.match(webJs, /data-volunteer-role/);
  assert.match(webJs, /data-event-cohost/);
  assert.match(webJs, /data-member-role/);
  assert.match(webJs, /data-join-community/);
  assert.match(webJs, /join_community_as_captain/);
  assert.match(webJs, /openVoiceCallWindow/);
  assert.match(webJs, /data-stage-speaker/);
  assert.match(webJs, /community_stage_speaker_grants/);
  assert.match(webJs, /find_similar_community_topics/);
  assert.match(webJs, /data-topic-reply/);
  assert.match(webJs, /data-forum-template-form/);
  assert.match(webJs, /data-forum-tag-form/);
  assert.match(webJs, /data-poll-composer/);
  assert.match(webJs, /data-compare-event/);
  assert.match(webJs, /draggable="true"/);
  assert.match(desktop, /Request warning acknowledgment/);
  assert.match(desktop, /Private organizer notes/);
  assert.match(webJs, /data-ack-warning/);
  assert.match(webJs, /data-event-host-notes/);
  assert.match(token, /communityChannelId/);
  assert.match(token, /canPublish/);
  assert.match(token, /hasStageSpeakerGrant/);
  assert.match(token, /community_stage_speaker_grants/);
  assert.match(webCall, /community_channel_id/);
  assert.match(webCall, /Speaker access granted/);
  assert.match(shell,/data-crewdeck-surface="web"/);
  assert.match(shell,/id="root"/);
  assert.doesNotMatch(shell,/<iframe\b/i);
  assert.match(shell,/\/crewdeck-app\/assets\//);
  assert.match(app,/case "communities":[\s\S]*?<CommunitiesHubPage/);
  assert.match(read("app/scripts/build-web.cjs"),/CrewDeck\.html/);
});

test("duplicate reports stay separate while staff can group their review", () => {
  const safety = read(
    "supabase/migrations/20261128031649_community_safety_event_notes.sql",
  );
  const desktop = read("app/src/renderer/components/CaptainOperations.jsx");
  const web = read("js/captainAdvancedTools.js");
  assert.match(safety, /create table if not exists public\.moderation_report_groups/);
  assert.match(safety, /add column if not exists report_group_id/);
  assert.match(safety, /private\.is_captain/);
  assert.match(safety, /revoke update on public\.community_member_warnings/);
  assert.match(safety, /acknowledge_community_warning/);
  assert.match(desktop, /Group duplicate reports/);
  assert.match(desktop, /without merging their original records/);
  assert.match(web, /Group duplicate reports/);
  assert.match(web, /without merging their original records/);
});
