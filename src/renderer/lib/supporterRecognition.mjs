const tierNames = { cadet: "Cadet", crewmate: "Crewmate", officer: "Officer" };

export function supporterRecognition(profile, now = new Date()) {
  if (!profile?.support_active) return [];
  const tier = tierNames[String(profile.support_tier || "").toLowerCase()] || "CrewDeck";
  const recognition = [`${tier} Supporter`];
  const since = new Date(profile.support_since || "");
  if (!Number.isNaN(since.getTime()) && since <= now) {
    let years = now.getUTCFullYear() - since.getUTCFullYear();
    const anniversary = new Date(since);
    anniversary.setUTCFullYear(since.getUTCFullYear() + years);
    if (anniversary > now) years -= 1;
    if (years >= 1) recognition.push(`${years}-Year Supporter`);
  }
  return recognition;
}

export function supporterSinceLabel(profile) {
  if (!profile?.support_active || !profile.support_since) return null;
  const since = new Date(profile.support_since);
  return Number.isNaN(since.getTime()) ? null : `Supporting since ${since.toLocaleDateString()}`;
}
