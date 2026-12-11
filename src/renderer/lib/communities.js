import { supabase } from "./supabase";

function fail(error, fallback) {
  if (error) throw new Error(error.message || fallback);
}

export async function listCommunities() {
  const { data, error } = await supabase
    .from("communities")
    .select(
      "id,owner_id,name,slug,description,icon_url,banner_url,visibility,welcome_title,welcome_message,rules,require_rule_acknowledgment,introductions_prompt,is_official,created_at,community_members:community_members!community_members_community_id_fkey(user_id,membership_role,nickname,rules_acknowledged_at)",
    )
    .order("is_official", { ascending: false })
    .order("name");
  fail(error, "Communities could not be loaded.");
  return data || [];
}

export async function getCommunityWorkspace(communityId) {
  const [channels, members, roles, memberRoles, events, eventHostNotes, warnings, topics, polls, templates, tags, transfers, voiceParticipants, stageSpeakerGrants] = await Promise.all([
    supabase
      .from("community_channels")
      .select("*")
      .eq("community_id", communityId)
      .order("is_archived")
      .order("position")
      .order("name"),
    supabase
      .from("community_members")
      .select(
        "community_id,user_id,membership_role,nickname,rules_acknowledged_at,joined_at,profiles:user_id(id,username,avatar,rank)",
      )
      .eq("community_id", communityId)
      .order("joined_at"),
    supabase
      .from("community_roles")
      .select("*")
      .eq("community_id", communityId)
      .order("position"),
    supabase
      .from("community_member_roles")
      .select("community_id,user_id,role_id,assigned_by,assigned_at")
      .eq("community_id", communityId),
    supabase
      .from("community_events")
      .select(
        "*,community_event_rsvps(user_id,response),community_event_hosts(user_id),community_event_volunteer_roles(id,title,description,capacity,community_event_volunteers(user_id))",
      )
      .eq("community_id", communityId)
      .gte("ends_at", new Date().toISOString())
      .order("starts_at")
      .limit(50),
    supabase
      .from("community_event_host_notes")
      .select(
        "event_id,notes,updated_by,updated_at,profiles:updated_by(username),community_events!inner(community_id)",
      )
      .eq("community_events.community_id", communityId),
    supabase
      .from("community_member_warnings")
      .select(
        "id,community_id,user_id,issued_by,reason,acknowledged_at,created_at,issuer:issued_by(username),member:user_id(username,avatar)",
      )
      .eq("community_id", communityId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("community_forum_topics")
      .select(
        "*,profiles:author_id(username,avatar),community_forum_replies(id,author_id,body,created_at,updated_at,profiles:author_id(username,avatar)),community_forum_topic_tags(community_forum_tags(id,name,color)),community_forum_subscriptions(user_id,notification_level)",
      )
      .eq("community_id", communityId)
      .order("updated_at", { ascending: false })
      .limit(80),
    supabase
      .from("community_polls")
      .select("*,community_poll_votes(user_id,option_index)")
      .eq("community_id", communityId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("community_forum_templates")
      .select("*")
      .eq("community_id", communityId)
      .order("name"),
    supabase
      .from("community_forum_tags")
      .select("*")
      .eq("community_id", communityId)
      .order("name"),
    supabase
      .from("community_ownership_transfers")
      .select("*")
      .eq("community_id", communityId)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    supabase
      .from("community_voice_participants")
      .select(
        "channel_id,user_id,participation_role,requested_to_speak_at,joined_at,profiles:user_id(id,username,avatar),community_channels!inner(community_id)",
      )
      .eq("community_channels.community_id", communityId)
      .order("joined_at"),
    supabase
      .from("community_stage_speaker_grants")
      .select("channel_id,user_id,granted_by,granted_at,community_channels!inner(community_id)")
      .eq("community_channels.community_id", communityId),
  ]);
  const result = {
    channels,
    members,
    roles,
    memberRoles,
    events,
    eventHostNotes,
    warnings,
    topics,
    polls,
    templates,
    tags,
    transfers,
    voiceParticipants,
    stageSpeakerGrants,
  };
  for (const [name, response] of Object.entries(result))
    fail(response.error, `${name} could not be loaded.`);
  return Object.fromEntries(
    Object.entries(result).map(([name, response]) => [
      name,
      response.data || [],
    ]),
  );
}

export async function joinOpenCommunity(communityId) {
  const { data, error } = await supabase.rpc("join_open_community", {
    community_key: communityId,
  });
  fail(error, "The community could not be joined.");
  return data;
}

export async function joinCommunityAsCaptain(communityId) {
  const { data, error } = await supabase.rpc("join_community_as_captain", {
    community_key: communityId,
  });
  fail(error, "The Captain could not join this community.");
  return data;
}

export function subscribeToCommunity(communityId, onChange) {
  const tables = [
    "communities",
    "community_members",
    "community_channels",
    "community_channel_messages",
    "community_events",
    "community_event_host_notes",
    "community_event_rsvps",
    "community_member_warnings",
    "community_forum_topics",
    "community_forum_templates",
    "community_forum_tags",
    "community_forum_topic_tags",
    "community_forum_replies",
    "community_forum_subscriptions",
    "community_polls",
    "community_poll_votes",
    "community_voice_participants",
    "community_stage_speaker_grants",
  ];
  const channel = supabase.channel(`community-workspace-${communityId}`);
  for (const table of tables) {
    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table,
        ...(table === "communities"
          ? { filter: `id=eq.${communityId}` }
          : table === "community_poll_votes" ||
              table === "community_event_host_notes" ||
              table === "community_forum_topic_tags" ||
              table === "community_forum_subscriptions" ||
              table === "community_forum_replies" ||
              table === "community_voice_participants" ||
              table === "community_stage_speaker_grants"
            ? {}
            : { filter: `community_id=eq.${communityId}` }),
      },
      onChange,
    );
  }
  channel.subscribe();
  return () => supabase.removeChannel(channel);
}

export async function createCommunity(userId, values) {
  const slug = String(values.name || "community")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 42);
  const { data, error } = await supabase
    .from("communities")
    .insert({
      owner_id: userId,
      name: values.name.trim(),
      slug: `${slug}-${crypto.randomUUID().slice(0, 5)}`,
      description: values.description.trim(),
      visibility: values.visibility || "invite_only",
      welcome_title: values.welcomeTitle?.trim() || null,
      welcome_message: values.welcomeMessage?.trim() || null,
      rules: values.rules?.trim() || "",
      require_rule_acknowledgment: Boolean(values.requireRules),
      introductions_prompt: values.introductionsPrompt?.trim() || null,
    })
    .select()
    .single();
  fail(error, "The community could not be created.");
  return data;
}

export async function acknowledgeCommunityRules(communityId, userId) {
  const { error } = await supabase
    .from("community_members")
    .update({ rules_acknowledged_at: new Date().toISOString() })
    .eq("community_id", communityId)
    .eq("user_id", userId);
  fail(error, "The rules acknowledgment could not be saved.");
}

export async function respondToCommunityEvent(eventId, userId, response) {
  const { error } = await supabase.from("community_event_rsvps").upsert(
    {
      event_id: eventId,
      user_id: userId,
      response,
      responded_at: new Date().toISOString(),
    },
    { onConflict: "event_id,user_id" },
  );
  fail(error, "Your RSVP could not be saved.");
}

export async function acknowledgeCommunityWarning(warningId) {
  const { error } = await supabase.rpc("acknowledge_community_warning", {
    warning_key: warningId,
  });
  fail(error, "The warning acknowledgment could not be saved.");
}

export async function saveCommunityEventHostNotes(eventId, userId, notes) {
  const value = String(notes || "").trim();
  const result = value
    ? await supabase.from("community_event_host_notes").upsert(
        {
          event_id: eventId,
          notes: value,
          updated_by: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "event_id" },
      )
    : await supabase
        .from("community_event_host_notes")
        .delete()
        .eq("event_id", eventId);
  fail(result.error, "The private organizer notes could not be saved.");
}

export async function followCommunityTopic(topicId, userId, following) {
  const query = supabase.from("community_forum_subscriptions");
  const result = following
    ? await query.upsert(
        { topic_id: topicId, user_id: userId, notification_level: "all" },
        { onConflict: "topic_id,user_id" },
      )
    : await query.delete().eq("topic_id", topicId).eq("user_id", userId);
  fail(result.error, "The topic subscription could not be changed.");
}

export async function voteInCommunityPoll(pollId, userId, optionIndex) {
  const { error } = await supabase
    .from("community_poll_votes")
    .upsert(
      { poll_id: pollId, user_id: userId, option_index: optionIndex },
      { onConflict: "poll_id,user_id" },
    );
  fail(error, "Your vote could not be saved.");
}

export async function createCommunityInvite(communityId, userId, values) {
  const expiresAt = values.hours
    ? new Date(Date.now() + Number(values.hours) * 3600000).toISOString()
    : null;
  const { data, error } = await supabase
    .from("community_invites")
    .insert({
      community_id: communityId,
      created_by: userId,
      expires_at: expiresAt,
      max_uses: values.maxUses ? Number(values.maxUses) : null,
    })
    .select("id,token,expires_at,max_uses,use_count")
    .single();
  fail(error, "The invite could not be created.");
  return data;
}
