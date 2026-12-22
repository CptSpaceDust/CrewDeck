/** Internal destinations are restricted to known website documents (including clean URLs). */
const ROUTES = new Set([
  "crewdeck", "profile", "crewprofile", "messages", "conversation", "communities",
  "notifications", "voicecall", "crew", "calendarconnection", "meetupcalendar",
  "mymeetups", "memberbirthdays", "security", "supportercustomization",
  "supportrequests", "captainpanel", "control-center", "orders", "orderlookup",
  "supportcheckout", "support", "store", "ideas", "entercode",
]);
const SECRET_KEYS = new Set(["access_token", "refresh_token", "provider_token",
  "provider_refresh_token", "token_hash", "code", "error_description", "error_code", "provider"]);
const OAUTH_RETURN_KEY = "crewdeck_oauth_return_v1";

export function safeReturnPath(raw, locationLike = globalThis.location) {
  if (typeof raw !== "string" || raw.length > 4096 || !raw.trim() ||
      /[\\\u0000-\u001f\u007f]/.test(raw) || /^\s*\/\//.test(raw)) return null;
  try {
    const base = new URL(locationLike.href);
    if (!["https:", "http:"].includes(base.protocol)) return null;
    const url = new URL(raw, new URL("/", base));
    if (url.origin !== base.origin || url.username || url.password) return null;
    if (!/^\/[A-Za-z-]+(?:\.html)?$/i.test(url.pathname)) return null;
    const route = url.pathname.slice(1).replace(/\.html$/i, "").toLowerCase();
    if (!ROUTES.has(route)) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (SECRET_KEYS.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    if (/(?:^#|[&?])(?:access_token|refresh_token|provider_token|token_hash|code)=/i.test(url.hash)) url.hash = "";
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function requestedReturn(locationLike = globalThis.location) {
  const query = new URLSearchParams(locationLike.search);
  return safeReturnPath(query.get("returnTo") ?? query.get("next"), locationLike);
}

export function returnDestination(fallback = "Profile.html", locationLike = globalThis.location) {
  return requestedReturn(locationLike) || safeReturnPath(fallback, locationLike) || "/Profile.html";
}

export function withReturnTo(url, target = requestedReturn(), locationLike = globalThis.location) {
  const result = new URL(url, locationLike.href);
  const safe = safeReturnPath(target, locationLike);
  if (safe) result.searchParams.set("returnTo", safe);
  else result.searchParams.delete("returnTo");
  return result.href;
}

export function loginUrl(target = globalThis.location.href, locationLike = globalThis.location) {
  return withReturnTo("/Login.html", target, locationLike);
}

/** Only explicit OAuth flows use temporary, same-tab state; don't persist private routes across sessions. */
export function rememberOAuthReturn(target = requestedReturn(), storage = globalThis.sessionStorage, locationLike = globalThis.location) {
  try {
    const safe = safeReturnPath(target, locationLike);
    if (safe) storage.setItem(OAUTH_RETURN_KEY, JSON.stringify({ path: safe, time: Date.now() }));
    else storage.removeItem(OAUTH_RETURN_KEY);
  } catch {}
}

export function takeOAuthReturn(storage = globalThis.sessionStorage, locationLike = globalThis.location) {
  try {
    const state = JSON.parse(storage.getItem(OAUTH_RETURN_KEY) || "null");
    storage.removeItem(OAUTH_RETURN_KEY);
    if (state && Date.now() - state.time >= 0 && Date.now() - state.time < 30 * 60 * 1000)
      return safeReturnPath(state.path, locationLike);
  } catch {}
  return null;
}

export function preserveAuthLinks(root = document) {
  for (const anchor of root.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute("href");
    if (/^(?:\/)?(?:Login|ForgotPassword|CreateAccount|ResetPassword)(?:\.html)?(?:\?.*)?$/i.test(href))
      anchor.href = withReturnTo(href);
  }
}

/** AuthSessionMissingError denotes signed out; other errors require retry rather than login. */
export function isMissingSession(error) {
  return !error || error.name === "AuthSessionMissingError" || error.code === "session_not_found";
}
