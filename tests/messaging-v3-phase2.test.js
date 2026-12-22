const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("synced drafts and private conversation organization are owner-scoped", () => {
  const migration = read(
    "supabase/migrations/20261124223000_messaging_organization_and_privacy.sql",
  );
  assert.match(migration, /create table if not exists public\.message_drafts/i);
  assert.match(migration, /alter table public\.message_drafts enable row level security/i);
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)/i);
  assert.match(migration, /private\.can_access_conversation/i);
  assert.match(migration, /custom_label text/i);
  assert.match(migration, /custom_icon text/i);
  assert.match(migration, /personal_description text/i);
  assert.match(migration, /read_receipts_enabled boolean/i);
  assert.match(migration, /typing_indicators_enabled boolean/i);
  assert.match(migration, /recently_viewed_at timestamptz/i);
  assert.match(migration, /create table if not exists public\.meetup_planning_drafts/i);
  assert.match(migration, /meetup_planning_drafts_owner_access/i);
  const desktopMeetups = read("app/src/renderer/pages/MeetupsPage.jsx");
  const webMeetups = read("js/meetupCalendar.js");
  assert.match(desktopMeetups, /meetup_planning_drafts/);
  assert.match(webMeetups, /restoreMeetupDraft/);
  assert.match(webMeetups, /meetup_planning_drafts/);
});

test("attachment limits are tier-aware on the client, database, and upload function", () => {
  const migration = read(
    "supabase/migrations/20261209043000_supporter_attachment_limits.sql",
  );
  const messagingFoundation = read(
    "supabase/migrations/20261124223000_messaging_organization_and_privacy.sql",
  );
  const edge = read("supabase/functions/message-file-access/index.ts");
  const composer = read("app/src/renderer/components/MessageComposer.jsx");
  const web = read("js/advancedMessaging.js");
  for (const bytes of [10485760, 36700160, 78643200, 120586240]) {
    assert.match(migration, new RegExp(String(bytes)));
  }
  assert.match(edge, /free:\s*10/);
  assert.match(edge, /cadet:\s*35/);
  assert.match(edge, /crewmate:\s*75/);
  assert.match(edge, /officer:\s*115/);
  assert.match(edge, /app\.cptspacedust\.local/);
  assert.match(composer, /current_attachment_limit_bytes/);
  assert.match(web, /current_attachment_limit_bytes/);
  assert.match(messagingFoundation, /enforce_attachment_limit_trigger/);
});

test("desktop and web messaging expose the phase-two composer improvements", () => {
  const composer = read("app/src/renderer/components/MessageComposer.jsx");
  const features = read("app/src/renderer/components/ConversationFeatures.jsx");
  const webDrafts = read("js/advancedMessaging.js");
  const webFeatures = read("js/conversationFeatures.js");
  const desktopTranscription = read(
    "app/src/renderer/lib/offlineTranscription.js",
  );
  const desktopWorker = read(
    "app/src/renderer/workers/offlineTranscription.worker.js",
  );
  const webTranscription = read("js/offlineTranscription.js");
  const webWorker = read("js/offlineTranscription.worker.js");

  assert.match(composer, /message_drafts/);
  assert.match(composer, /Paste as plain text/);
  assert.match(composer, /Preview message formatting/);
  assert.match(composer, /aria-pressed=\{formattingPreview\}/);
  assert.match(composer, /pending-attachment-order/);
  assert.match(composer, /Spelling language/);
  assert.match(composer, /Share when I.m typing/);
  assert.match(composer, /Notify the whole conversation/);
  assert.match(composer, /words ·/);
  assert.match(composer, /Undo send/);
  assert.match(composer, /deliverQueuedMessage/);
  assert.match(composer, /Message ready to send/);
  assert.match(composer, /Hide as spoiler until opened/);
  assert.match(composer, /VoiceAttachmentEditor/);
  assert.match(composer, /audioBufferToWav/);
  assert.match(composer, /ImageAnnotationEditor/);
  assert.match(composer, /Use annotated image/);
  assert.match(composer, /OnDemandTranslation/);
  assert.match(features, /Your conversation organization/);
  assert.match(features, /conversation-media-filters/);
  assert.match(features, /Share read receipts in this conversation/);
  assert.match(features, /\[0\.75, 1, 1\.25, 1\.5, 2\]/);
  assert.match(features, /Download selected/);
  assert.match(features, /Temporary mute/);
  assert.match(features, /First mention only/);
  assert.match(features, /Reveal spoiler image/);
  assert.match(features, /OfflineVoiceTranscript/);
  assert.match(features, /never sent to a\s+transcription service/);
  assert.match(webDrafts, /message_drafts/);
  assert.match(webDrafts, /queueMessageForDelivery/);
  assert.match(webDrafts, /isSpoiler/);
  assert.match(webDrafts, /appendVoiceEditor/);
  assert.match(webDrafts, /openImageAnnotationEditor/);
  assert.match(webFeatures, /translateMessageOnDevice/);
  assert.match(webFeatures, /\[0\.75, 1, 1\.25, 1\.5, 2\]/);
  assert.match(webFeatures, /playbackRate/);
  assert.match(webFeatures, /createOfflineTranscriptControl/);
  for (const source of [desktopTranscription, webTranscription]) {
    assert.match(source, /TARGET_SAMPLE_RATE = 16000/);
    assert.match(source, /decodeAudio/);
    assert.match(source, /postMessage\(\{ requestId, audio: audio\.buffer \}/);
  }
  for (const worker of [desktopWorker, webWorker]) {
    assert.match(worker, /onnx-community\/whisper-tiny\.en/);
    assert.match(worker, /automatic-speech-recognition/);
    assert.match(worker, /device: "wasm"/);
    assert.doesNotMatch(worker, /supabase|message-file-access|upload/i);
  }
});

test("message timelines expose sender identity and safe multi-select actions", () => {
  const page = read("app/src/renderer/pages/MessagesPageV2.jsx");
  const styles = read("app/src/renderer/styles.css");
  const website = read("js/conversation.js");
  assert.match(page, /MessageSenderLine/);
  assert.match(page, /Select messages/);
  assert.match(page, /Delete mine/);
  assert.match(styles, /message-sender-avatar/);
  assert.match(website, /direct-sender/);
});

test("message privacy preferences are enforced before read receipts are stored", () => {
  const migration = read(
    "supabase/migrations/20261124223000_messaging_organization_and_privacy.sql",
  );
  assert.match(migration, /enforce_read_receipt_preference/);
  assert.match(migration, /return null/);
  assert.match(migration, /before insert or update on public\.message_read_receipts/);
  assert.match(migration, /first_mention_only boolean/);
  assert.match(migration, /interval '5 minutes'/);
});

test("recently viewed conversations are synchronized and visible on desktop and web", () => {
  const desktop = read("app/src/renderer/pages/MessagesPageV2.jsx");
  const data = read("app/src/renderer/lib/crewFeatures.js");
  const webList = read("js/messages.js");
  const webGroups = read("js/groupMessages.js");
  const direct = read("js/conversation.js");
  const group = read("js/groupConversation.js");
  assert.match(data, /getRecentConversationIds/);
  assert.match(data, /recently_viewed_at/);
  assert.match(desktop, /recent-conversations-ribbon/);
  assert.match(desktop, /Recently viewed group conversations/);
  assert.match(webList, /renderRecentConversations/);
  assert.match(webGroups, /recent-group-conversations-ribbon/);
  assert.match(direct, /conversation_kind: "dm"/);
  assert.match(group, /conversation_kind: "group"/);
});
