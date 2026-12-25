import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronRight,
  Crown,
  Hash,
  LockKeyhole,
  MessageSquareText,
  Mic2,
  Plus,
  Radio,
  Send,
  Settings2,
  ShieldCheck,
  Tags,
  TicketCheck,
  Users,
} from "lucide-react";
import {
  Avatar,
  Empty,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
} from "../components/ui";
import { supabase } from "../lib/supabase";
import {
  acknowledgeCommunityWarning,
  acknowledgeCommunityRules,
  createCommunity,
  createCommunityInvite,
  followCommunityTopic,
  getCommunityWorkspace,
  joinCommunityAsCaptain,
  joinOpenCommunity,
  listCommunities,
  respondToCommunityEvent,
  saveCommunityEventHostNotes,
  subscribeToCommunity,
  voteInCommunityPoll,
} from "../lib/communities";

const tabs = [
  ["channels", "Channels", Hash],
  ["events", "Events", CalendarDays],
  ["forums", "Forums", MessageSquareText],
  ["members", "Members", Users],
];

function ChannelIcon({ kind }) {
  if (kind === "voice") return <Mic2 />;
  if (kind === "stage") return <Radio />;
  if (kind === "forum") return <MessageSquareText />;
  return <Hash />;
}

function memberFor(community, userId) {
  return community?.community_members?.find(
    (member) => member.user_id === userId,
  );
}

export default function CommunitiesHubPage({ user, profile, onNavigate, initialSection, initialCommunity }) {
  const [communities, setCommunities] = useState([]);
  const [selectedId, setSelectedId] = useState(initialCommunity||"");
  useEffect(()=>{
    if(initialCommunity&&communities.some(item=>item.id===initialCommunity))setSelectedId(initialCommunity);
  },[initialCommunity,communities]);
  const [workspace, setWorkspace] = useState(null);
  const [activeTab, setActiveTab] = useState(()=>tabs.some(([name])=>name===initialSection)?initialSection:"channels");
  useEffect(()=>{
    if(tabs.some(([name])=>name===initialSection))setActiveTab(initialSection);
  },[initialSection]);
  const [activeChannel, setActiveChannel] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageDraft, setMessageDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [topicDraft, setTopicDraft] = useState({
    title: "",
    body: "",
    templateId: "",
    channelId: "",
    tagIds: [],
  });
  const [topicSuggestions, setTopicSuggestions] = useState([]);
  const [draggedChannelId, setDraggedChannelId] = useState("");

  const loadCommunities = useCallback(async () => {
    try {
      setError("");
      const rows = await listCommunities();
      setCommunities(rows);
      setSelectedId((current) =>
        rows.some((item) => item.id === current) ? current : rows[0]?.id || "",
      );
    } catch (nextError) {
      setError(nextError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!selectedId) return setWorkspace(null);
    try {
      setWorkspace(await getCommunityWorkspace(selectedId));
    } catch (nextError) {
      setError(nextError.message);
    }
  }, [selectedId]);

  useEffect(() => {
    loadCommunities();
  }, [loadCommunities]);
  useEffect(() => {
    loadWorkspace();
    if (!selectedId) return undefined;
    return subscribeToCommunity(selectedId, loadWorkspace);
  }, [selectedId, loadWorkspace]);

  const selected = communities.find((item) => item.id === selectedId);
  const membership = memberFor(selected, user.id);
  const canManage = ["owner", "admin", "moderator"].includes(
    membership?.membership_role,
  );
  const supporterCanCreate =
    profile?.rank?.toLowerCase() === "captain" ||
    Boolean(profile?.support_active);
  const isCaptain = profile?.rank?.toLowerCase() === "captain";

  useEffect(() => {
    setActiveChannel(null);
    setMessages([]);
  }, [selectedId]);

  useEffect(() => {
    if (
      !activeChannel ||
      activeChannel.channel_kind !== "text"
    ) {
      setMessages([]);
      return undefined;
    }
    let cancelled = false;
    const loadMessages = async () => {
      const { data, error: messageError } = await supabase
        .from("community_channel_messages")
        .select(
          "id,channel_id,author_id,content,created_at,updated_at,profiles:author_id(username,avatar)",
        )
        .eq("channel_id", activeChannel.id)
        .order("created_at")
        .limit(200);
      if (!cancelled && !messageError) setMessages(data || []);
    };
    loadMessages();
    const channel = supabase
      .channel(`community-channel-${activeChannel.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "community_channel_messages",
          filter: `channel_id=eq.${activeChannel.id}`,
        },
        loadMessages,
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [activeChannel]);

  async function sendChannelMessage(event) {
    event.preventDefault();
    const content = messageDraft.trim();
    if (!content || !activeChannel) return;
    const { error: sendError } = await supabase
      .from("community_channel_messages")
      .insert({
        channel_id: activeChannel.id,
        author_id: user.id,
        content,
      });
    if (sendError) return setNotice(sendError.message);
    setMessageDraft("");
  }

  async function createNewCommunity(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const created = await createCommunity(user.id, {
        name: form.get("name"),
        description: form.get("description"),
        visibility: form.get("visibility"),
        welcomeTitle: form.get("welcome_title"),
        welcomeMessage: form.get("welcome_message"),
        rules: form.get("rules"),
        introductionsPrompt: form.get("introductions_prompt"),
        requireRules: form.get("require_rules") === "on",
      });
      setCreateOpen(false);
      await loadCommunities();
      setSelectedId(created.id);
      setNotice("Community created.");
    } catch (nextError) {
      setNotice(nextError.message);
    }
  }

  async function createInvite(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      setInviteResult(
        await createCommunityInvite(selectedId, user.id, {
          hours: form.get("hours"),
          maxUses: form.get("max_uses"),
        }),
      );
    } catch (nextError) {
      setNotice(nextError.message);
    }
  }

  async function saveCommunityChannel(event) {
    event.preventDefault();
    if (!activeChannel || !canManage) return;
    const form = new FormData(event.currentTarget);
    const staffOnly = form.get("audience") === "staff";
    const archived = form.get("archived") === "on";
    const { error: channelError } = await supabase
      .from("community_channels")
      .update({
        description: String(form.get("description") || "").trim(),
        slow_mode_seconds: Math.max(
          0,
          Math.min(21600, Number(form.get("slow_mode_seconds") || 0)),
        ),
        voice_capacity: ["voice", "stage"].includes(activeChannel.channel_kind)
          ? Math.max(2, Math.min(200, Number(form.get("voice_capacity") || 25)))
          : null,
        is_staff_only: staffOnly,
        is_archived: archived,
      })
      .eq("id", activeChannel.id)
      .eq("community_id", selectedId);
    if (channelError) return setNotice(channelError.message);
    const everyoneRole = workspace.roles.find((role) => role.name === "Everyone");
    if (everyoneRole) {
      const { error: permissionError } = await supabase
        .from("community_channel_permissions")
        .upsert(
          {
            channel_id: activeChannel.id,
            role_id: everyoneRole.id,
            can_view: !staffOnly,
            can_post: !staffOnly && form.get("can_post") === "on",
            can_join_voice:
              !staffOnly && form.get("can_join_voice") === "on",
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "channel_id,role_id" },
        );
      if (permissionError) return setNotice(permissionError.message);
    }
    await loadWorkspace();
    setActiveChannel((current) =>
      current
        ? {
            ...current,
            description: String(form.get("description") || "").trim(),
            is_staff_only: staffOnly,
            is_archived: archived,
          }
        : current,
    );
    setNotice("Channel settings saved.");
  }

  async function createChannel(event) {
    event.preventDefault();
    if (!canManage) return;
    const form = new FormData(event.currentTarget);
    const kind = String(form.get("channel_kind") || "text");
    const nextPosition =
      Math.max(0, ...workspace.channels.map((channel) => channel.position || 0)) +
      10;
    const { data, error: channelError } = await supabase
      .from("community_channels")
      .insert({
        community_id: selectedId,
        name: String(form.get("name") || "new-channel")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 80),
        description: String(form.get("description") || "").trim(),
        channel_kind: kind,
        voice_capacity: ["voice", "stage"].includes(kind) ? 25 : null,
        position: nextPosition,
        created_by: user.id,
      })
      .select()
      .single();
    if (channelError) return setNotice(channelError.message);
    event.currentTarget.reset();
    await loadWorkspace();
    setActiveChannel(data);
    setNotice("Channel created.");
  }

  async function moveActiveChannel(direction) {
    if (!activeChannel || !canManage) return;
    const ordered = [...workspace.channels].sort(
      (a, b) => (a.position || 0) - (b.position || 0),
    );
    const index = ordered.findIndex((item) => item.id === activeChannel.id);
    const target = ordered[index + direction];
    if (!target) return;
    const currentPosition = activeChannel.position || index * 10;
    const targetPosition = target.position || (index + direction) * 10;
    const [{ error: firstError }, { error: secondError }] = await Promise.all([
      supabase
        .from("community_channels")
        .update({ position: targetPosition })
        .eq("id", activeChannel.id),
      supabase
        .from("community_channels")
        .update({ position: currentPosition })
        .eq("id", target.id),
    ]);
    if (firstError || secondError)
      return setNotice((firstError || secondError).message);
    await loadWorkspace();
  }

  async function reorderChannel(channelId, targetId) {
    if (!canManage || !channelId || !targetId || channelId === targetId) return;
    const ordered = [...workspace.channels].sort(
      (a, b) => (a.position || 0) - (b.position || 0),
    );
    const from = ordered.findIndex((item) => item.id === channelId);
    const to = ordered.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    const updates = await Promise.all(
      ordered.map((channel, index) =>
        supabase
          .from("community_channels")
          .update({ position: (index + 1) * 10 })
          .eq("id", channel.id)
          .eq("community_id", selectedId),
      ),
    );
    const failed = updates.find((result) => result.error);
    if (failed) return setNotice(failed.error.message);
    setDraggedChannelId("");
    await loadWorkspace();
    setNotice("Channel order saved.");
  }

  function compareEventAvailability(event) {
    const participantIds = [
      ...new Set(
        (event.community_event_rsvps || [])
          .filter((item) => ["going", "maybe"].includes(item.response))
          .map((item) => item.user_id)
          .filter((id) => id && id !== user.id),
      ),
    ];
    localStorage.setItem(
      "crewdeck.meetup.prefill",
      JSON.stringify({
        kind: "event",
        compare: true,
        participantIds,
        date: String(event.starts_at || "").slice(0, 10),
        eventId: event.id,
        title: event.title,
      }),
    );
    onNavigate?.("MeetupCalendar.html?compare=1&kind=event");
  }

  async function createForumTemplate(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const { error: templateError } = await supabase
      .from("community_forum_templates")
      .insert({
        community_id: selectedId,
        name: String(values.get("name") || "").trim(),
        title_prompt: String(values.get("title_prompt") || "").trim(),
        body_template: String(values.get("body_template") || "").trim(),
        created_by: user.id,
      });
    if (templateError) return setNotice(templateError.message);
    event.currentTarget.reset();
    await loadWorkspace();
    setNotice("Forum template created.");
  }

  async function createForumTag(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const { error: tagError } = await supabase
      .from("community_forum_tags")
      .insert({
        community_id: selectedId,
        name: String(values.get("name") || "").trim(),
        color: String(values.get("color") || "#69c9ff"),
        created_by: user.id,
      });
    if (tagError) return setNotice(tagError.message);
    event.currentTarget.reset();
    await loadWorkspace();
    setNotice("Forum tag created.");
  }

  async function createCommunityPoll(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const options = String(values.get("options") || "")
      .split("\n")
      .map((option) => option.trim())
      .filter(Boolean)
      .slice(0, 12);
    if (options.length < 2)
      return setNotice("Add at least two poll choices, one per line.");
    const closes = String(values.get("closes_at") || "").trim();
    const { error: pollError } = await supabase.from("community_polls").insert({
      community_id: selectedId,
      channel_id: values.get("channel_id") || null,
      created_by: user.id,
      question: String(values.get("question") || "").trim(),
      options,
      closes_at: closes ? new Date(closes).toISOString() : null,
    });
    if (pollError) return setNotice(pollError.message);
    form.reset();
    await loadWorkspace();
    setNotice("Community poll created.");
  }

  async function saveNickname(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { error: nicknameError } = await supabase
      .from("community_members")
      .update({ nickname: String(form.get("nickname") || "").trim() || null })
      .eq("community_id", selectedId)
      .eq("user_id", user.id);
    if (nicknameError) return setNotice(nicknameError.message);
    await Promise.all([loadWorkspace(), loadCommunities()]);
    setNotice("Community nickname saved.");
  }

  async function requestOwnershipTransfer(event) {
    event.preventDefault();
    if (membership?.membership_role !== "owner") return;
    const toUserId = new FormData(event.currentTarget).get("to_user_id");
    const { error: transferError } = await supabase
      .from("community_ownership_transfers")
      .insert({
        community_id: selectedId,
        from_user_id: user.id,
        to_user_id: toUserId,
      });
    if (transferError) return setNotice(transferError.message);
    event.currentTarget.reset();
    await loadWorkspace();
    setNotice("Ownership transfer requested. The other member must accept it.");
  }

  async function saveRoleAppearance(event) {
    event.preventDefault();
    if (!canManage) return;
    const values = new FormData(event.currentTarget);
    const results = await Promise.all(
      workspace.roles.map((role) =>
        supabase
          .from("community_roles")
          .update({
            icon: String(values.get(`icon_${role.id}`) || "").trim() || null,
            color: values.get(`color_${role.id}`) || null,
          })
          .eq("id", role.id),
      ),
    );
    const failed = results.find((result) => result.error);
    if (failed) return setNotice(failed.error.message);
    await loadWorkspace();
    setNotice("Community role appearance saved.");
  }

  async function respondToOwnershipTransfer(transferId, response) {
    const { error: transferError } = await supabase.rpc(
      "respond_to_community_ownership_transfer",
      { transfer_key: transferId, response },
    );
    if (transferError) return setNotice(transferError.message);
    await Promise.all([loadCommunities(), loadWorkspace()]);
    setNotice(
      response === "accepted"
        ? "You now own this community."
        : "Ownership transfer declined.",
    );
  }

  async function toggleVolunteer(role) {
    const joined = role.community_event_volunteers?.some(
      (entry) => entry.user_id === user.id,
    );
    const query = supabase.from("community_event_volunteers");
    const result = joined
      ? await query.delete().eq("role_id", role.id).eq("user_id", user.id)
      : await query.insert({ role_id: role.id, user_id: user.id });
    if (result.error) return setNotice(result.error.message);
    await loadWorkspace();
    setNotice(joined ? "Volunteer role released." : "Volunteer role joined.");
  }

  async function joinSelectedCommunity() {
    try {
      if (isCaptain) await joinCommunityAsCaptain(selectedId);
      else await joinOpenCommunity(selectedId);
      await Promise.all([loadCommunities(), loadWorkspace()]);
      setNotice("Community joined. Welcome aboard.");
    } catch (nextError) {
      setNotice(nextError.message);
    }
  }

  async function setMemberRole(userId, roleId, assigned) {
    if (!canManage) return;
    const query = supabase.from("community_member_roles");
    const result = assigned
      ? await query.upsert(
          {
            community_id: selectedId,
            user_id: userId,
            role_id: roleId,
            assigned_by: user.id,
          },
          { onConflict: "community_id,user_id,role_id" },
        )
      : await query
          .delete()
          .eq("community_id", selectedId)
          .eq("user_id", userId)
          .eq("role_id", roleId);
    if (result.error) return setNotice(result.error.message);
    await loadWorkspace();
    setNotice(assigned ? "Community role assigned." : "Community role removed.");
  }

  async function setEventCohost(eventId, userId, assigned) {
    const event = workspace?.events?.find((item) => item.id === eventId);
    if (!canManage && event?.owner_id !== user.id) return;
    const query = supabase.from("community_event_hosts");
    const result = assigned
      ? await query.upsert(
          { event_id: eventId, user_id: userId, granted_by: user.id },
          { onConflict: "event_id,user_id" },
        )
      : await query.delete().eq("event_id", eventId).eq("user_id", userId);
    if (result.error) return setNotice(result.error.message);
    await loadWorkspace();
    setNotice(assigned ? "Event co-host added." : "Event co-host removed.");
  }

  async function saveEventHostNotes(event, eventId) {
    event.preventDefault();
    const notes = new FormData(event.currentTarget).get("notes");
    try {
      await saveCommunityEventHostNotes(eventId, user.id, notes);
      await loadWorkspace();
      setNotice(
        String(notes || "").trim()
          ? "Private organizer notes saved."
          : "Private organizer notes cleared.",
      );
    } catch (nextError) {
      setNotice(nextError.message);
    }
  }

  async function issueMemberWarning(event) {
    event.preventDefault();
    if (!canManage) return;
    const form = new FormData(event.currentTarget);
    const { error: warningError } = await supabase
      .from("community_member_warnings")
      .insert({
        community_id: selectedId,
        user_id: form.get("user_id"),
        issued_by: user.id,
        reason: String(form.get("reason") || "").trim(),
      });
    if (warningError) return setNotice(warningError.message);
    event.currentTarget.reset();
    await loadWorkspace();
    setNotice("The warning was sent for member acknowledgment.");
  }

  async function setStageSpeaker(channelId, memberId, allowed) {
    if (!canManage) return;
    const grants = supabase.from("community_stage_speaker_grants");
    const result = allowed
      ? await grants.upsert(
          {
            channel_id: channelId,
            user_id: memberId,
            granted_by: user.id,
          },
          { onConflict: "channel_id,user_id" },
        )
      : await grants
          .delete()
          .eq("channel_id", channelId)
          .eq("user_id", memberId);
    if (result.error) return setNotice(result.error.message);
    await supabase
      .from("community_voice_participants")
      .update({
        participation_role: allowed ? "speaker" : "audience",
        requested_to_speak_at: null,
      })
      .eq("channel_id", channelId)
      .eq("user_id", memberId);
    await loadWorkspace();
    setNotice(
      allowed
        ? "Speaker access granted. The member can rejoin the stage to speak."
        : "Speaker access removed.",
    );
  }

  async function joinCommunityRoom(channel) {
    const speakerGranted =
      canManage ||
      workspace.stageSpeakerGrants.some(
        (grant) =>
          grant.channel_id === channel.id && grant.user_id === user.id,
      );
    const participationRole =
      channel.channel_kind === "stage" && !speakerGranted
        ? "audience"
        : "speaker";
    const { error: presenceError } = await supabase
      .from("community_voice_participants")
      .upsert(
        {
          channel_id: channel.id,
          user_id: user.id,
          participation_role: participationRole,
          requested_to_speak_at: null,
          joined_at: new Date().toISOString(),
        },
        { onConflict: "channel_id,user_id" },
      );
    if (presenceError) return setNotice(presenceError.message);
    window.dispatchEvent(
      new CustomEvent("crewdeck-open-call", {
        detail: {
          conversation: {
            id: channel.id,
            type: "community",
            channelKind: channel.channel_kind,
            name: `${selected.name} · ${channel.name}`,
            canPublish: participationRole === "speaker",
            meName: profile?.username || "Crew member",
            meAvatar: profile?.avatar || "",
          },
        },
      }),
    );
  }

  async function checkSimilarTopics(title = topicDraft.title) {
    if (!selectedId || title.trim().length < 3) {
      setTopicSuggestions([]);
      return [];
    }
    const forumChannel =
      workspace?.channels.find((channel) => channel.channel_kind === "forum") ||
      workspace?.channels.find((channel) => channel.channel_kind === "text");
    if (!forumChannel) return [];
    const { data, error: suggestionError } = await supabase.rpc(
      "find_similar_community_topics",
      {
        channel_key: forumChannel.id,
        proposed_title: title.trim(),
      },
    );
    if (suggestionError) {
      setNotice(suggestionError.message);
      return [];
    }
    setTopicSuggestions(data || []);
    return data || [];
  }

  async function createForumTopic(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = topicDraft.title.trim();
    const body = topicDraft.body.trim();
    const similar = await checkSimilarTopics(title);
    if (similar.length && form.get("post_anyway") !== "on") {
      setNotice("Review the similar discussions, then confirm if this is different.");
      return;
    }
    const forumChannel =
      workspace.channels.find(
        (channel) =>
          channel.channel_kind === "forum" &&
          channel.id === topicDraft.channelId,
      ) ||
      workspace.channels.find((channel) => channel.channel_kind === "forum") ||
      workspace.channels.find((channel) => channel.channel_kind === "text");
    if (!forumChannel) return setNotice("This community needs a forum channel first.");
    const { data, error: topicError } = await supabase
      .from("community_forum_topics")
      .insert({
        community_id: selectedId,
        channel_id: forumChannel.id,
        author_id: user.id,
        title,
        body,
      })
      .select("id")
      .single();
    if (topicError) return setNotice(topicError.message);
    if (topicDraft.tagIds.length) {
      const { error: tagError } = await supabase
        .from("community_forum_topic_tags")
        .insert(
          topicDraft.tagIds.map((tagId) => ({ topic_id: data.id, tag_id: tagId })),
        );
      if (tagError) return setNotice(tagError.message);
    }
    await followCommunityTopic(data.id, user.id, true);
    setTopicDraft({
      title: "",
      body: "",
      templateId: "",
      channelId: topicDraft.channelId,
      tagIds: [],
    });
    setTopicSuggestions([]);
    event.currentTarget.reset();
    await loadWorkspace();
    setNotice("Forum topic posted.");
  }

  async function replyToForumTopic(event, topicId) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get("body") || "").trim();
    if (!body) return;
    const { error: replyError } = await supabase
      .from("community_forum_replies")
      .insert({ topic_id: topicId, author_id: user.id, body });
    if (replyError) return setNotice(replyError.message);
    form.reset();
    await loadWorkspace();
    setNotice("Reply posted.");
  }

  if (loading) return <Loading label="Loading communities…" />;
  if (error && !communities.length)
    return <ErrorState message={error} retry={loadCommunities} />;

  const activeVoiceParticipants = (workspace?.voiceParticipants || []).filter(
    (participant) => participant.channel_id === activeChannel?.id,
  );
  const activeStageGrants = new Set(
    (workspace?.stageSpeakerGrants || [])
      .filter((grant) => grant.channel_id === activeChannel?.id)
      .map((grant) => grant.user_id),
  );

  return (
    <div className="page communities-hub-page">
      <PageHeader
        eyebrow="Crew communities"
        title="Communities"
        description="Channels, forums, events, voice rooms, and community members share one organized workspace."
        action={
          supporterCanCreate && (
            <button
              className="button primary"
              type="button"
              onClick={() => setCreateOpen(true)}
            >
              <Plus /> Create community
            </button>
          )
        }
      />
      {notice && (
        <div className="community-inline-notice" role="status">
          {notice}
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss notice"
          >
            ×
          </button>
        </div>
      )}
      <div className="communities-workspace">
        <aside className="communities-rail" aria-label="Your communities">
          <header>
            <span>Your communities</span>
            <strong>{communities.length}</strong>
          </header>
          {communities.map((community) => (
            <button
              type="button"
              key={community.id}
              className={community.id === selectedId ? "active" : ""}
              onClick={() => setSelectedId(community.id)}
            >
              <span className="community-rail-icon">
                {community.is_official ? (
                  <Crown />
                ) : (
                  community.name.slice(0, 2).toUpperCase()
                )}
              </span>
              <span>
                <strong>{community.name}</strong>
                <small>
                  {community.is_official
                    ? "Official community"
                    : memberFor(community, user.id)?.membership_role ||
                      (community.visibility === "anyone_can_join"
                        ? "Open to join"
                        : "Invitation required")}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </aside>

        <section className="community-workspace-main">
          {!selected ? (
            <Empty
              title="No communities yet"
              body="Join with an invitation or create your own community."
            />
          ) : (
            <>
              <header className="community-workspace-hero">
                <div className="community-workspace-symbol">
                  {selected.is_official ? (
                    <Crown />
                  ) : (
                    selected.name.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div>
                  <span>
                    {selected.is_official
                      ? "OFFICIAL COMMUNITY"
                      : selected.visibility.replaceAll("_", " ")}
                  </span>
                  <h2>{selected.name}</h2>
                  <p>{selected.description}</p>
                </div>
                <div className="button-row">
                  {membership ? (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setManageOpen(true)}
                    >
                      <Settings2 /> {canManage ? "Manage" : "My settings"}
                    </button>
                  ) : selected.visibility === "anyone_can_join" || isCaptain ? (
                    <button
                      type="button"
                      className="button primary"
                      onClick={joinSelectedCommunity}
                    >
                      <Users /> Join community
                    </button>
                  ) : null}
                  {canManage && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setInviteResult(null);
                        setInviteOpen(true);
                      }}
                    >
                      <TicketCheck /> Invite
                    </button>
                  )}
                </div>
              </header>

              {workspace?.transfers
                ?.filter((transfer) => transfer.to_user_id === user.id)
                .map((transfer) => (
                  <section className="community-transfer-banner" key={transfer.id}>
                    <Crown />
                    <div>
                      <strong>Ownership transfer request</strong>
                      <span>
                        The current owner invited you to take ownership of this
                        community.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        respondToOwnershipTransfer(transfer.id, "declined")
                      }
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      className="button primary"
                      onClick={() =>
                        respondToOwnershipTransfer(transfer.id, "accepted")
                      }
                    >
                      Accept ownership
                    </button>
                  </section>
                ))}

              {selected.require_rule_acknowledgment &&
                !membership?.rules_acknowledged_at && (
                  <section className="community-rules-gate">
                    <ShieldCheck />
                    <div>
                      <strong>
                        {selected.welcome_title || "Review the community rules"}
                      </strong>
                      <p>{selected.welcome_message}</p>
                      <pre>{selected.rules}</pre>
                    </div>
                    <button
                      type="button"
                      className="button primary"
                      onClick={async () => {
                        await acknowledgeCommunityRules(selected.id, user.id);
                        await loadCommunities();
                        setNotice("Community rules acknowledged.");
                      }}
                    >
                      <Check /> I agree
                    </button>
                  </section>
                )}

              {workspace?.warnings
                ?.filter(
                  (warning) =>
                    warning.user_id === user.id && !warning.acknowledged_at,
                )
                .map((warning) => (
                  <section className="community-warning-ack" key={warning.id}>
                    <ShieldCheck />
                    <div>
                      <span>COMMUNITY WARNING</span>
                      <strong>Acknowledgment requested</strong>
                      <p>{warning.reason}</p>
                      <small>
                        Issued by {warning.issuer?.username || "community staff"}
                        {" · "}
                        {new Date(warning.created_at).toLocaleString()}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="button primary"
                      onClick={async () => {
                        try {
                          await acknowledgeCommunityWarning(warning.id);
                          await loadWorkspace();
                          setNotice("Warning acknowledged.");
                        } catch (nextError) {
                          setNotice(nextError.message);
                        }
                      }}
                    >
                      <Check /> I acknowledge this warning
                    </button>
                  </section>
                ))}

              <nav
                className="community-workspace-tabs"
                aria-label="Community sections"
              >
                {tabs.map(([id, label, Icon]) => (
                  <button
                    type="button"
                    key={id}
                    className={activeTab === id ? "active" : ""}
                    aria-current={activeTab === id ? "page" : undefined}
                    onClick={() => setActiveTab(id)}
                  >
                    <Icon /> {label}
                  </button>
                ))}
              </nav>

              {!workspace ? (
                <Loading label="Opening community…" />
              ) : activeTab === "channels" ? (
                <div className="community-channel-layout">
                  <div className="community-channel-list">
                    {workspace.channels.map((channel) => (
                      <button
                        type="button"
                        key={channel.id}
                        draggable={canManage}
                        aria-label={`${channel.name}${canManage ? ", drag to reorder" : ""}`}
                        className={
                          `${activeChannel?.id === channel.id ? "active" : ""} ${draggedChannelId === channel.id ? "dragging" : ""}`
                        }
                        onDragStart={(event) => {
                          if (!canManage) return;
                          setDraggedChannelId(channel.id);
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", channel.id);
                        }}
                        onDragOver={(event) => {
                          if (canManage) event.preventDefault();
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          reorderChannel(
                            event.dataTransfer.getData("text/plain") ||
                              draggedChannelId,
                            channel.id,
                          );
                        }}
                        onDragEnd={() => setDraggedChannelId("")}
                        onClick={() => setActiveChannel(channel)}
                      >
                        <ChannelIcon kind={channel.channel_kind} />
                        <span>
                          <strong>{channel.name}</strong>
                          <small>
                            {channel.description || channel.channel_kind}
                          </small>
                        </span>
                        {channel.is_staff_only && (
                          <LockKeyhole aria-label="Staff only" />
                        )}
                        {channel.is_archived && (
                          <span className="community-channel-state">
                            Archived
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                  <section className="community-channel-content">
                    {!activeChannel ? (
                      <Empty
                        title="Choose a channel"
                        body="Open a discussion, forum, voice room, or stage from the channel list."
                      />
                    ) : activeChannel.channel_kind === "text" ? (
                      <>
                        <header>
                          <ChannelIcon kind={activeChannel.channel_kind} />
                          <div>
                            <strong>{activeChannel.name}</strong>
                            <small>{activeChannel.description}</small>
                          </div>
                        </header>
                        <div className="community-message-stream">
                          {messages.length ? (
                            messages.map((message) => (
                              <article key={message.id}>
                                <Avatar profile={message.profiles} size={36} />
                                <div>
                                  <header>
                                    <strong>
                                      {message.profiles?.username ||
                                        "Crew member"}
                                    </strong>
                                    <time dateTime={message.created_at}>
                                      {new Date(
                                        message.created_at,
                                      ).toLocaleString()}
                                    </time>
                                  </header>
                                  <p>{message.content}</p>
                                </div>
                              </article>
                            ))
                          ) : (
                            <Empty
                              title="Start the conversation"
                              body="No messages have been posted in this channel yet."
                            />
                          )}
                        </div>
                        {!activeChannel.is_archived && (
                          <form
                            className="community-message-composer"
                            onSubmit={sendChannelMessage}
                          >
                            <textarea
                              rows="2"
                              maxLength="4000"
                              value={messageDraft}
                              onChange={(event) =>
                                setMessageDraft(event.target.value)
                              }
                              placeholder={`Message #${activeChannel.name}`}
                            />
                            <button
                              className="button primary"
                              aria-label="Send channel message"
                            >
                              <Send />
                            </button>
                          </form>
                        )}
                      </>
                    ) : (
                      <div className="community-room-summary">
                        <ChannelIcon kind={activeChannel.channel_kind} />
                        <h3>{activeChannel.name}</h3>
                        <p>{activeChannel.description}</p>
                        {activeChannel.voice_capacity && (
                          <span>
                            {activeVoiceParticipants.length}/
                            {activeChannel.voice_capacity} in room
                          </span>
                        )}
                        {activeVoiceParticipants.length > 0 && (
                          <div
                            className="community-room-participants"
                            aria-label="People in this room"
                          >
                            {activeVoiceParticipants.map((participant) => {
                              const granted =
                                participant.participation_role === "speaker" ||
                                activeStageGrants.has(participant.user_id);
                              return (
                                <article key={participant.user_id}>
                                  <Avatar
                                    profile={participant.profiles}
                                    size={34}
                                  />
                                  <span>
                                    <strong>
                                      {participant.profiles?.username ||
                                        "Crew member"}
                                    </strong>
                                    <small>
                                      {activeChannel.channel_kind === "stage"
                                        ? granted
                                          ? "Speaker"
                                          : participant.requested_to_speak_at
                                            ? "Asked to speak"
                                            : "Audience"
                                        : "Connected"}
                                    </small>
                                  </span>
                                  {activeChannel.channel_kind === "stage" &&
                                    canManage &&
                                    participant.user_id !== user.id && (
                                      <button
                                        type="button"
                                        className="button secondary small"
                                        onClick={() =>
                                          setStageSpeaker(
                                            activeChannel.id,
                                            participant.user_id,
                                            !granted,
                                          )
                                        }
                                      >
                                        {granted
                                          ? "Move to audience"
                                          : "Invite to speak"}
                                      </button>
                                    )}
                                </article>
                              );
                            })}
                          </div>
                        )}
                        <button
                          className="button primary"
                          type="button"
                          onClick={() => joinCommunityRoom(activeChannel)}
                        >
                          {activeChannel.channel_kind === "stage" &&
                          !canManage &&
                          !activeStageGrants.has(user.id)
                            ? "Join stage audience"
                            : activeChannel.channel_kind === "stage"
                              ? "Join stage as speaker"
                              : "Join voice room"}
                        </button>
                      </div>
                    )}
                  </section>
                </div>
              ) : activeTab === "events" ? (
                <div className="community-event-grid">
                  {workspace.events.length > 0 && (
                    <section
                      className="community-calendar-view"
                      aria-label="Community event calendar"
                    >
                      <header>
                        <CalendarDays />
                        <div>
                          <strong>Community calendar</strong>
                          <small>
                            Upcoming events use the same live RSVP schedule.
                          </small>
                        </div>
                      </header>
                      <div>
                        {Object.entries(
                          workspace.events.reduce((groups, event) => {
                            const key = new Date(
                              event.starts_at,
                            ).toLocaleDateString([], {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            });
                            (groups[key] ||= []).push(event);
                            return groups;
                          }, {}),
                        ).map(([date, events]) => (
                          <article key={date}>
                            <strong>{date}</strong>
                            {events.map((event) => (
                              <span key={event.id}>
                                {new Date(event.starts_at).toLocaleTimeString(
                                  [],
                                  { hour: "numeric", minute: "2-digit" },
                                )}{" "}
                                · {event.title}
                              </span>
                            ))}
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                  {workspace.events.length ? (
                    workspace.events.map((event) => {
                      const mine = event.community_event_rsvps?.find(
                        (item) => item.user_id === user.id,
                      )?.response;
                      const counts = Object.fromEntries(
                        ["going", "maybe", "cant_attend"].map((response) => [
                          response,
                          event.community_event_rsvps?.filter(
                            (item) => item.response === response,
                          ).length || 0,
                        ]),
                      );
                      return (
                        <article
                          className="community-event-card"
                          key={event.id}
                        >
                          <time dateTime={event.starts_at}>
                            <strong>
                              {new Date(event.starts_at).toLocaleDateString(
                                undefined,
                                { month: "short", day: "numeric" },
                              )}
                            </strong>
                            <span>
                              {new Date(event.starts_at).toLocaleTimeString(
                                undefined,
                                { hour: "numeric", minute: "2-digit" },
                              )}
                            </span>
                          </time>
                          <div>
                            <span className="eyebrow">COMMUNITY EVENT</span>
                            <h3>{event.title}</h3>
                            <p>{event.description}</p>
                            <small>{event.location || "Online"}</small>
                            {event.community_event_hosts?.length > 1 && (
                              <small>
                                {event.community_event_hosts.length} co-hosts
                              </small>
                            )}
                          </div>
                          <div className="community-rsvp-actions">
                            {[
                              ["going", "Going"],
                              ["maybe", "Maybe"],
                              ["cant_attend", "Can't attend"],
                            ].map(([value, label]) => (
                              <button
                                type="button"
                                className={mine === value ? "active" : ""}
                                key={value}
                                onClick={async () => {
                                  await respondToCommunityEvent(
                                    event.id,
                                    user.id,
                                    value,
                                  );
                                  await loadWorkspace();
                                }}
                              >
                                {label} <span>{counts[value]}</span>
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            className="button secondary community-compare-attendees"
                            onClick={() => compareEventAvailability(event)}
                          >
                            <CalendarDays /> Compare attendee availability
                          </button>
                          {(canManage || event.owner_id === user.id) && (
                            <details className="community-event-cohosts">
                              <summary>Manage event co-hosts</summary>
                              <p>
                                Co-hosts can edit this event and help coordinate
                                volunteers and attendance.
                              </p>
                              {workspace.members
                                .filter(
                                  (member) => member.user_id !== event.owner_id,
                                )
                                .map((member) => {
                                  const assigned =
                                    event.community_event_hosts?.some(
                                      (host) =>
                                        host.user_id === member.user_id,
                                    );
                                  return (
                                    <label
                                      className="community-cohost-option"
                                      key={`${event.id}-${member.user_id}`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={assigned}
                                        onChange={(change) =>
                                          setEventCohost(
                                            event.id,
                                            member.user_id,
                                            change.target.checked,
                                          )
                                        }
                                      />
                                      <Avatar
                                        profile={member.profiles}
                                        size={30}
                                      />
                                      <span>
                                        {member.nickname ||
                                          member.profiles?.username ||
                                          "Crew member"}
                                      </span>
                                    </label>
                                  );
                                })}
                            </details>
                          )}
                          {(canManage ||
                            event.owner_id === user.id ||
                            event.community_event_hosts?.some(
                              (host) => host.user_id === user.id,
                            )) && (
                            <details className="community-event-host-notes">
                              <summary>Private organizer notes</summary>
                              <p>
                                Only the event owner, co-hosts, and authorized
                                community staff can read these notes.
                              </p>
                              <form
                                onSubmit={(formEvent) =>
                                  saveEventHostNotes(formEvent, event.id)
                                }
                              >
                                <textarea
                                  key={
                                    workspace.eventHostNotes.find(
                                      (note) => note.event_id === event.id,
                                    )?.updated_at || `empty-${event.id}`
                                  }
                                  name="notes"
                                  rows="4"
                                  maxLength="5000"
                                  defaultValue={
                                    workspace.eventHostNotes.find(
                                      (note) => note.event_id === event.id,
                                    )?.notes || ""
                                  }
                                  placeholder="Run-of-show, setup reminders, private host checklist…"
                                />
                                <button className="button secondary" type="submit">
                                  Save private notes
                                </button>
                              </form>
                            </details>
                          )}
                          {event.community_event_volunteer_roles?.length > 0 && (
                            <section className="community-volunteer-roles">
                              <strong>Volunteer roles</strong>
                              {event.community_event_volunteer_roles.map(
                                (role) => {
                                  const count =
                                    role.community_event_volunteers?.length || 0;
                                  const joined =
                                    role.community_event_volunteers?.some(
                                      (entry) => entry.user_id === user.id,
                                    );
                                  return (
                                    <button
                                      type="button"
                                      className={joined ? "active" : ""}
                                      disabled={!joined && count >= role.capacity}
                                      key={role.id}
                                      onClick={() => toggleVolunteer(role)}
                                    >
                                      <span>
                                        <strong>{role.title}</strong>
                                        <small>{role.description}</small>
                                      </span>
                                      {joined ? (
                                        "Leave role"
                                      ) : (
                                        <>
                                          {count}/{role.capacity}
                                        </>
                                      )}
                                    </button>
                                  );
                                },
                              )}
                            </section>
                          )}
                        </article>
                      );
                    })
                  ) : (
                    <Empty
                      title="No upcoming events"
                      body="Community organizers have not scheduled an event yet."
                    />
                  )}
                </div>
              ) : activeTab === "forums" ? (
                <div className="community-forum-layout">
                  <section>
                    <header>
                      <Tags />
                      <div>
                        <strong>Forum topics</strong>
                        <small>
                          Follow discussions and see answered or resolved
                          status.
                        </small>
                      </div>
                    </header>
                    <form
                      className="community-topic-composer"
                      onSubmit={createForumTopic}
                    >
                      <strong>Start a discussion</strong>
                      {workspace.channels.filter(
                        (channel) =>
                          channel.channel_kind === "forum" &&
                          !channel.is_archived,
                      ).length > 1 && (
                        <Field label="Forum channel">
                          <select
                            value={topicDraft.channelId}
                            onChange={(event) =>
                              setTopicDraft((current) => ({
                                ...current,
                                channelId: event.target.value,
                              }))
                            }
                          >
                            <option value="">Choose automatically</option>
                            {workspace.channels
                              .filter(
                                (channel) =>
                                  channel.channel_kind === "forum" &&
                                  !channel.is_archived,
                              )
                              .map((channel) => (
                                <option key={channel.id} value={channel.id}>
                                  {channel.name}
                                </option>
                              ))}
                          </select>
                        </Field>
                      )}
                      {workspace.templates.length > 0 && (
                        <Field label="Post template">
                          <select
                            value={topicDraft.templateId}
                            onChange={(event) => {
                              const template = workspace.templates.find(
                                (item) => item.id === event.target.value,
                              );
                              setTopicDraft((current) => ({
                                ...current,
                                templateId: event.target.value,
                                title: template?.title_prompt || current.title,
                                body: template?.body_template || current.body,
                              }));
                            }}
                          >
                            <option value="">No template</option>
                            {workspace.templates.map((template) => (
                              <option key={template.id} value={template.id}>
                                {template.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {workspace.tags.length > 0 && (
                        <fieldset className="community-topic-tag-picker">
                          <legend>Topic tags</legend>
                          {workspace.tags.map((tag) => (
                            <label
                              key={tag.id}
                              style={{ "--community-tag-color": tag.color || "#69c9ff" }}
                            >
                              <input
                                type="checkbox"
                                checked={topicDraft.tagIds.includes(tag.id)}
                                onChange={(event) =>
                                  setTopicDraft((current) => ({
                                    ...current,
                                    tagIds: event.target.checked
                                      ? [...current.tagIds, tag.id]
                                      : current.tagIds.filter((id) => id !== tag.id),
                                  }))
                                }
                              />
                              <span>{tag.name}</span>
                            </label>
                          ))}
                        </fieldset>
                      )}
                      <Field label="Topic title">
                        <input
                          required
                          minLength="2"
                          maxLength="160"
                          value={topicDraft.title}
                          onChange={(event) =>
                            setTopicDraft((current) => ({
                              ...current,
                              title: event.target.value,
                            }))
                          }
                          onBlur={(event) => checkSimilarTopics(event.target.value)}
                        />
                      </Field>
                      <Field label="Details">
                        <textarea
                          required
                          rows="4"
                          maxLength="12000"
                          value={topicDraft.body}
                          onChange={(event) =>
                            setTopicDraft((current) => ({
                              ...current,
                              body: event.target.value,
                            }))
                          }
                        />
                      </Field>
                      {topicSuggestions.length > 0 && (
                        <aside className="community-similar-topics">
                          <strong>Similar discussions</strong>
                          <p>Open an existing topic if it already covers this idea.</p>
                          {topicSuggestions.map((topic) => (
                            <button
                              type="button"
                              key={topic.id}
                              onClick={() =>
                                document
                                  .querySelector(
                                    '[data-community-topic="' + topic.id + '"]',
                                  )
                                  ?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "center",
                                  })
                              }
                            >
                              {topic.title}
                            </button>
                          ))}
                          <label className="check-field">
                            <input type="checkbox" name="post_anyway" />
                            <span>My topic is different; post it anyway</span>
                          </label>
                        </aside>
                      )}
                      <button className="button primary">
                        <MessageSquareText /> Post topic
                      </button>
                    </form>
                    {workspace.topics.length ? (
                      workspace.topics.map((topic) => (
                        <article
                          className="community-topic-card"
                          key={topic.id}
                          data-community-topic={topic.id}
                        >
                          <Avatar profile={topic.profiles} size={38} />
                          <div>
                            <span
                              className={`community-topic-status ${topic.status}`}
                            >
                              {topic.status}
                            </span>
                            <h3>{topic.title}</h3>
                            {topic.community_forum_topic_tags?.length > 0 && (
                              <div className="community-topic-tags">
                                {topic.community_forum_topic_tags.map((entry) => {
                                  const tag = entry.community_forum_tags;
                                  return tag ? (
                                    <span
                                      key={tag.id}
                                      style={{ "--community-tag-color": tag.color || "#69c9ff" }}
                                    >
                                      {tag.name}
                                    </span>
                                  ) : null;
                                })}
                              </div>
                            )}
                            <p>{topic.body}</p>
                            <small>
                              Updated{" "}
                              {new Date(topic.updated_at).toLocaleString()}
                            </small>
                            <div className="community-topic-replies">
                              {(topic.community_forum_replies || []).map(
                                (reply) => (
                                  <article key={reply.id}>
                                    <Avatar
                                      profile={reply.profiles}
                                      size={28}
                                    />
                                    <span>
                                      <strong>
                                        {reply.profiles?.username ||
                                          "Crew member"}
                                      </strong>
                                      <p>{reply.body}</p>
                                    </span>
                                    <time dateTime={reply.created_at}>
                                      {new Date(
                                        reply.created_at,
                                      ).toLocaleString()}
                                    </time>
                                  </article>
                                ),
                              )}
                              {!['locked', 'resolved'].includes(topic.status) && (
                                <form
                                  onSubmit={(event) =>
                                    replyToForumTopic(event, topic.id)
                                  }
                                >
                                  <input
                                    name="body"
                                    maxLength="12000"
                                    required
                                    placeholder="Reply to this discussion"
                                  />
                                  <button type="submit">Reply</button>
                                </form>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const following =
                                topic.community_forum_subscriptions?.some(
                                  (item) => item.user_id === user.id,
                                );
                              await followCommunityTopic(
                                topic.id,
                                user.id,
                                !following,
                              );
                              await loadWorkspace();
                              setNotice(
                                following
                                  ? "Topic unfollowed."
                                  : "Topic followed.",
                              );
                            }}
                          >
                            {topic.community_forum_subscriptions?.some(
                              (item) => item.user_id === user.id,
                            )
                              ? "Following"
                              : "Follow"}
                          </button>
                        </article>
                      ))
                    ) : (
                      <Empty
                        title="No forum topics"
                        body="This community has not started a forum discussion yet."
                      />
                    )}
                  </section>
                  <aside>
                    <header>
                      <strong>Community polls</strong>
                      <small>One vote per member.</small>
                    </header>
                    <form
                      className="community-poll-composer"
                      onSubmit={createCommunityPoll}
                    >
                      <strong>Start a poll</strong>
                      <Field label="Question">
                        <input name="question" required minLength="2" maxLength="240" />
                      </Field>
                      <Field label="Choices" hint="One choice per line, 2–12 choices.">
                        <textarea name="options" required rows="4" maxLength="1200" />
                      </Field>
                      <Field label="Forum channel">
                        <select name="channel_id" defaultValue="">
                          <option value="">Community-wide</option>
                          {workspace.channels
                            .filter((channel) => channel.channel_kind === "forum")
                            .map((channel) => (
                              <option key={channel.id} value={channel.id}>
                                {channel.name}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label="Close voting (optional)">
                        <input name="closes_at" type="datetime-local" />
                      </Field>
                      <button className="button primary" type="submit">
                        Create poll
                      </button>
                    </form>
                    {workspace.polls.map((poll) => {
                      const options = Array.isArray(poll.options)
                        ? poll.options
                        : [];
                      const mine = poll.community_poll_votes?.find(
                        (vote) => vote.user_id === user.id,
                      )?.option_index;
                      return (
                        <article className="community-poll-card" key={poll.id}>
                          <h3>{poll.question}</h3>
                          {options.map((option, index) => (
                            <button
                              type="button"
                              className={mine === index ? "active" : ""}
                              disabled={
                                Boolean(poll.closes_at) &&
                                new Date(poll.closes_at).getTime() <= Date.now()
                              }
                              key={`${poll.id}-${index}`}
                              onClick={async () => {
                                await voteInCommunityPoll(
                                  poll.id,
                                  user.id,
                                  index,
                                );
                                await loadWorkspace();
                              }}
                            >
                              {String(option)}{" "}
                              <span>
                                {poll.community_poll_votes?.filter(
                                  (vote) => vote.option_index === index,
                                ).length || 0}
                              </span>
                            </button>
                          ))}
                        </article>
                      );
                    })}
                  </aside>
                </div>
              ) : (
                <div className="community-members-layout">
                  {canManage && (
                    <form
                      className="community-warning-composer"
                      onSubmit={issueMemberWarning}
                    >
                      <span className="eyebrow">COMMUNITY SAFETY</span>
                      <strong>Request warning acknowledgment</strong>
                      <p>
                        The member sees the exact message and must acknowledge
                        it. The warning remains available to authorized staff.
                      </p>
                      <Field label="Member">
                        <select name="user_id" required defaultValue="">
                          <option value="" disabled>
                            Choose a member
                          </option>
                          {workspace.members
                            .filter((member) => member.user_id !== user.id)
                            .map((member) => (
                              <option key={member.user_id} value={member.user_id}>
                                {member.nickname ||
                                  member.profiles?.username ||
                                  "Crew member"}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label="Warning">
                        <textarea
                          name="reason"
                          required
                          minLength="2"
                          maxLength="2000"
                          rows="4"
                          placeholder="State the rule or expectation clearly and calmly."
                        />
                      </Field>
                      <button className="button secondary" type="submit">
                        Send warning
                      </button>
                    </form>
                  )}
                  <div className="community-member-grid">
                    {workspace.members.map((member) => {
                      const warningCount = workspace.warnings.filter(
                        (warning) => warning.user_id === member.user_id,
                      ).length;
                      const pendingCount = workspace.warnings.filter(
                        (warning) =>
                          warning.user_id === member.user_id &&
                          !warning.acknowledged_at,
                      ).length;
                      return (
                        <article key={member.user_id}>
                          <Avatar profile={member.profiles} size={52} />
                          <div>
                            <strong>
                              {member.nickname ||
                                member.profiles?.username ||
                                "Crew member"}
                            </strong>
                            <small>{member.membership_role}</small>
                            {canManage && warningCount > 0 && (
                              <small className="community-warning-count">
                                {warningCount} warning{warningCount === 1 ? "" : "s"}
                                {pendingCount > 0
                                  ? ` · ${pendingCount} awaiting acknowledgment`
                                  : " · acknowledged"}
                              </small>
                            )}
                          </div>
                          {member.membership_role === "owner" ? (
                            <Crown />
                          ) : member.membership_role !== "member" ? (
                            <ShieldCheck />
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {createOpen && (
        <Modal
          title="Create a community"
          onClose={() => setCreateOpen(false)}
          className="community-create-modal"
        >
          <form onSubmit={createNewCommunity}>
            <Field label="Community name">
              <input name="name" required minLength="2" maxLength="80" />
            </Field>
            <Field label="Description">
              <textarea name="description" rows="3" maxLength="1000" required />
            </Field>
            <Field label="Membership">
              <select name="visibility">
                <option value="invite_only">Invitation only</option>
                <option value="anyone_can_join">
                  Anyone can join (eligible tiers)
                </option>
              </select>
            </Field>
            <Field label="Welcome title">
              <input name="welcome_title" maxLength="100" />
            </Field>
            <Field label="Welcome message">
              <textarea name="welcome_message" rows="2" maxLength="1000" />
            </Field>
            <Field label="Community rules">
              <textarea name="rules" rows="5" maxLength="5000" />
            </Field>
            <Field label="Introductions prompt">
              <input name="introductions_prompt" maxLength="300" />
            </Field>
            <label className="check-field">
              <input type="checkbox" name="require_rules" />
              <span>
                Require new members to acknowledge the rules before posting
              </span>
            </label>
            <div className="button-row">
              <button
                type="button"
                className="button secondary"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </button>
              <button className="button primary">
                <Plus /> Create community
              </button>
            </div>
          </form>
        </Modal>
      )}

      {inviteOpen && (
        <Modal
          title={`Invite to ${selected?.name || "community"}`}
          onClose={() => setInviteOpen(false)}
          className="community-invite-modal"
        >
          {inviteResult ? (
            <div className="community-invite-result">
              <TicketCheck />
              <strong>Invitation ready</strong>
              <code>{inviteResult.token}</code>
              <button
                className="button primary"
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(inviteResult.token)
                }
              >
                Copy invite code
              </button>
              <small>
                {inviteResult.expires_at
                  ? `Expires ${new Date(inviteResult.expires_at).toLocaleString()}`
                  : "No expiration"}
              </small>
            </div>
          ) : (
            <form onSubmit={createInvite}>
              <Field label="Expires after">
                <select name="hours" defaultValue="24">
                  <option value="1">1 hour</option>
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                  <option value="720">30 days</option>
                  <option value="">Never</option>
                </select>
              </Field>
              <Field label="Maximum uses" hint="Leave blank for no use limit.">
                <input type="number" min="1" max="10000" name="max_uses" />
              </Field>
              <div className="button-row">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setInviteOpen(false)}
                >
                  Cancel
                </button>
                <button className="button primary">
                  <TicketCheck /> Create invitation
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {manageOpen && workspace && (
        <Modal
          title={`Manage ${selected?.name || "community"}`}
          onClose={() => setManageOpen(false)}
          className="community-manage-modal"
        >
          <div className="community-management-grid">
            <form onSubmit={saveNickname}>
              <h3>Your community identity</h3>
              <Field label="Nickname in this community">
                <input
                  name="nickname"
                  maxLength="60"
                  defaultValue={membership?.nickname || ""}
                  placeholder={profile?.username || "Crew member"}
                />
              </Field>
              <button className="button secondary">Save nickname</button>
            </form>
            {canManage && (
              <form onSubmit={createChannel}>
                <h3>Create a channel</h3>
                <Field label="Channel name">
                  <input name="name" required minLength="2" maxLength="80" />
                </Field>
                <Field label="Channel type">
                  <select name="channel_kind" defaultValue="text">
                    <option value="text">Text</option>
                    <option value="forum">Forum</option>
                    <option value="voice">Voice room</option>
                    <option value="stage">Speaker stage</option>
                  </select>
                </Field>
                <Field label="Description">
                  <input name="description" maxLength="300" />
                </Field>
                <button className="button primary">
                  <Plus /> Create channel
                </button>
              </form>
            )}
            {canManage && (
              <form onSubmit={createForumTag}>
                <h3>Forum tags</h3>
                <p className="micro-copy">
                  Tags help members scan topics by subject and status.
                </p>
                <div className="form-grid">
                  <Field label="Tag name">
                    <input name="name" required minLength="1" maxLength="32" />
                  </Field>
                  <Field label="Tag color">
                    <input name="color" type="color" defaultValue="#69c9ff" />
                  </Field>
                </div>
                <button className="button primary" type="submit">
                  <Tags /> Add tag
                </button>
                {workspace.tags.length > 0 && (
                  <div className="community-managed-items">
                    {workspace.tags.map((tag) => (
                      <article key={tag.id}>
                        <span
                          className="community-managed-tag"
                          style={{ "--community-tag-color": tag.color || "#69c9ff" }}
                        >
                          {tag.name}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const { error: removeError } = await supabase
                              .from("community_forum_tags")
                              .delete()
                              .eq("id", tag.id)
                              .eq("community_id", selectedId);
                            if (removeError) return setNotice(removeError.message);
                            await loadWorkspace();
                            setNotice("Forum tag removed.");
                          }}
                        >
                          Remove
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </form>
            )}
            {canManage && (
              <form onSubmit={createForumTemplate}>
                <h3>Reusable forum templates</h3>
                <p className="micro-copy">
                  Give members a consistent starting point for repeated posts.
                </p>
                <Field label="Template name">
                  <input name="name" required minLength="2" maxLength="60" />
                </Field>
                <Field label="Suggested title">
                  <input name="title_prompt" maxLength="160" />
                </Field>
                <Field label="Body template">
                  <textarea name="body_template" rows="4" maxLength="12000" />
                </Field>
                <button className="button primary" type="submit">
                  <Plus /> Add template
                </button>
                {workspace.templates.length > 0 && (
                  <div className="community-managed-items">
                    {workspace.templates.map((template) => (
                      <article key={template.id}>
                        <span>
                          <strong>{template.name}</strong>
                          <small>{template.title_prompt || "No title prompt"}</small>
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const { error: removeError } = await supabase
                              .from("community_forum_templates")
                              .delete()
                              .eq("id", template.id)
                              .eq("community_id", selectedId);
                            if (removeError) return setNotice(removeError.message);
                            await loadWorkspace();
                            setNotice("Forum template removed.");
                          }}
                        >
                          Remove
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </form>
            )}
            {canManage && activeChannel && (
              <form onSubmit={saveCommunityChannel}>
                <h3>Channel permissions wizard</h3>
                <p className="micro-copy">
                  Editing <strong>#{activeChannel.name}</strong>. The preview
                  below reflects the access applied by the server.
                </p>
                <Field label="Description">
                  <textarea
                    name="description"
                    rows="2"
                    maxLength="300"
                    defaultValue={activeChannel.description || ""}
                  />
                </Field>
                <div className="form-grid">
                  <Field label="Audience">
                    <select
                      name="audience"
                      defaultValue={
                        activeChannel.is_staff_only ? "staff" : "members"
                      }
                    >
                      <option value="members">All members</option>
                      <option value="staff">Staff only</option>
                    </select>
                  </Field>
                  <Field label="Slow mode (seconds)">
                    <input
                      type="number"
                      name="slow_mode_seconds"
                      min="0"
                      max="21600"
                      defaultValue={activeChannel.slow_mode_seconds || 0}
                    />
                  </Field>
                  {["voice", "stage"].includes(
                    activeChannel.channel_kind,
                  ) && (
                    <Field label="Room capacity">
                      <input
                        type="number"
                        name="voice_capacity"
                        min="2"
                        max="200"
                        defaultValue={activeChannel.voice_capacity || 25}
                      />
                    </Field>
                  )}
                </div>
                <label className="check-field">
                  <input type="checkbox" name="can_post" defaultChecked />
                  <span>Members can post messages</span>
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    name="can_join_voice"
                    defaultChecked
                  />
                  <span>Members can join voice rooms</span>
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    name="archived"
                    defaultChecked={activeChannel.is_archived}
                  />
                  <span>Archive this channel (read-only)</span>
                </label>
                <aside className="community-permission-preview">
                  <strong>Effective access preview</strong>
                  <span>
                    {activeChannel.is_staff_only
                      ? "Community staff can view this channel."
                      : "Community members can view this channel."}
                  </span>
                  <small>
                    Archived channels remain available for authorized reading
                    and can be restored later.
                  </small>
                </aside>
                <div className="button-row">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => moveActiveChannel(-1)}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => moveActiveChannel(1)}
                  >
                    Move down
                  </button>
                  <button className="button primary">Save channel</button>
                </div>
              </form>
            )}
            {membership?.membership_role === "owner" && (
              <form onSubmit={requestOwnershipTransfer}>
                <h3>Transfer ownership</h3>
                <p className="micro-copy">
                  The receiving member must explicitly accept before ownership
                  changes.
                </p>
                <Field label="New owner">
                  <select name="to_user_id" required defaultValue="">
                    <option value="" disabled>
                      Choose a community member
                    </option>
                    {workspace.members
                      .filter((member) => member.user_id !== user.id)
                      .map((member) => (
                        <option key={member.user_id} value={member.user_id}>
                          {member.nickname ||
                            member.profiles?.username ||
                            "Crew member"}
                        </option>
                      ))}
                  </select>
                </Field>
                <button className="button primary">Request transfer</button>
              </form>
            )}
            {canManage && workspace.roles.length > 0 && (
              <form onSubmit={saveRoleAppearance}>
                <h3>Role icons</h3>
                <p className="micro-copy">
                  Icons are optional visual cues. Readable role names always
                  remain visible.
                </p>
                {workspace.roles.map((role) => (
                  <div className="community-role-appearance" key={role.id}>
                    <strong>{role.name}</strong>
                    <Field label="Icon">
                      <input
                        name={`icon_${role.id}`}
                        maxLength="8"
                        defaultValue={role.icon || ""}
                        placeholder="★"
                      />
                    </Field>
                    <Field label="Color">
                      <input
                        name={`color_${role.id}`}
                        type="color"
                        defaultValue={
                          /^#[0-9a-f]{6}$/i.test(role.color || "")
                            ? role.color
                            : "#69c9ff"
                        }
                      />
                    </Field>
                  </div>
                ))}
                <button className="button primary">Save role appearance</button>
              </form>
            )}
            {canManage &&
              workspace.roles.some((role) => role.name !== "Everyone") && (
                <section className="community-role-assignments">
                  <h3>Assign community roles</h3>
                  <p className="micro-copy">
                    Assign optional roles without changing the member's basic
                    owner, admin, moderator, or member access level.
                  </p>
                  {workspace.members.map((member) => (
                    <article key={member.user_id}>
                      <Avatar profile={member.profiles} size={34} />
                      <div>
                        <strong>
                          {member.nickname ||
                            member.profiles?.username ||
                            "Crew member"}
                        </strong>
                        <small>{member.membership_role}</small>
                      </div>
                      <div className="community-role-checks">
                        {workspace.roles
                          .filter((role) => role.name !== "Everyone")
                          .map((role) => {
                            const assigned = workspace.memberRoles.some(
                              (item) =>
                                item.user_id === member.user_id &&
                                item.role_id === role.id,
                            );
                            return (
                              <label key={`${member.user_id}-${role.id}`}>
                                <input
                                  type="checkbox"
                                  checked={assigned}
                                  onChange={(event) =>
                                    setMemberRole(
                                      member.user_id,
                                      role.id,
                                      event.target.checked,
                                    )
                                  }
                                />
                                <span
                                  style={{
                                    "--community-role-color":
                                      role.color || "#69c9ff",
                                  }}
                                >
                                  {role.icon || "◆"} {role.name}
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </article>
                  ))}
                </section>
              )}
          </div>
        </Modal>
      )}
    </div>
  );
}
