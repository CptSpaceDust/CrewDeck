import { supabase } from "./supabase";

export const supporterDefaults = {
  profile_border: "aurora", profile_pattern: "stars", profile_accent: "cyan", status_icon: "sparkle", entrance_animation: "fade",
  navigation_style: "glass", loading_animation: "orbit", interface_sound: "standard", message_gradient: "cyan", chat_background: "stars",
  typing_indicator: "dots", message_send_animation: "pop", notification_sound: "standard", timestamp_style: "standard", date_divider_style: "line",
  unread_style: "dot", reaction_style: "soft", reaction_animation: true, ringtone_pack: "standard", call_theme: "mission", call_background: "stars",
  calendar_skin: "mission", event_card_style: "glass", invitation_style: "mission", community_entrance: "fade", activity_card_style: "glass",
  notification_center_theme: "mission", reduced_motion: false, high_contrast: false, mute_sounds: false,
};

export function applySupporterPreferences(preferences = {}, active = false) {
  const root = document.documentElement;
  const next = { ...supporterDefaults, ...preferences };
  root.dataset.supporterActive = active ? "true" : "false";
  if (!active) {
    delete root.dataset.supporterBorder; delete root.dataset.supporterPattern; delete root.dataset.supporterNav; delete root.dataset.supporterMessage;
    delete root.dataset.supporterMute; delete root.dataset.supporterRingtone;
    return next;
  }
  root.dataset.supporterBorder = next.profile_border;
  root.dataset.supporterPattern = next.profile_pattern;
  root.dataset.supporterNav = next.navigation_style;
  root.dataset.supporterMessage = next.message_gradient;
  root.dataset.supporterMute = next.mute_sounds ? "true" : "false";
  root.dataset.supporterRingtone = next.ringtone_pack;
  const accent = next.profile_accent === "emerald" ? "green" : next.profile_accent;
  root.dataset.accent = accent;
  if (next.reduced_motion) root.dataset.motion = "reduced"; else delete root.dataset.motion;
  if (next.high_contrast) root.dataset.contrast = "high"; else delete root.dataset.contrast;
  return next;
}

export async function loadSupporterPreferences(userId) {
  if (!userId) return { active: false, entitlement: null, preferences: supporterDefaults };
  const [{ data: entitlement }, { data: row }] = await Promise.all([
    supabase.rpc("get_my_supporter_entitlements"),
    supabase.from("supporter_preferences").select("preferences").eq("user_id", userId).maybeSingle(),
  ]);
  const active = entitlement?.active === true;
  const preferences = applySupporterPreferences(row?.preferences || {}, active);
  return { active, entitlement, preferences };
}

export async function saveSupporterPreferences(preferences, active = true) {
  const { data, error } = await supabase.rpc("set_my_supporter_preferences", { next_preferences: preferences });
  if (error) throw error;
  applySupporterPreferences(data, active);
  return data;
}
