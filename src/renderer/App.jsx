import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Bell,
  CheckCircle2,
  MessageCircle,
  Phone,
  PhoneOff,
  X,
} from "lucide-react";
import AuthScreen from "./components/AuthScreen";
import LockScreen from "./components/LockScreen";
import PrivacyCover from "./components/PrivacyCover";
import ResetPasswordScreen from "./components/ResetPasswordScreen";
import Sidebar, { MobileNavToggle } from "./components/Sidebar";
import CallsPage from "./pages/CallsPage";
import WorkspaceOverview from "./components/WorkspaceOverview";
import SoftwareLibrary from "./pages/SoftwareLibrary";
import { isWebWorkspace, parseWorkspaceHash, workspaceHash } from "./lib/workspaceRouting.mjs";
import { takeOAuthReturn, requestedReturn, safeReturnPath } from "./lib/returnNavigation";
import AppSettings from "./components/AppSettings";
import { MayuLoader } from "./components/MayuLoader";
import StartupScreen from "./components/StartupScreen";
import MaintenanceGate from "./components/MaintenanceGate";
import DeviceApprovalGate from "./components/DeviceApprovalGate";
import PageErrorBoundary from "./components/PageErrorBoundary";
import {
  ensureProfile,
  getActiveRestrictions,
  updatePresence,
} from "./lib/data";
import { supabase } from "./lib/supabase";
import {
  playNotificationSound,
  startRingtone,
  stopRingtone,
} from "./lib/sounds";
import {
  IntroductionsPage,
  ProfilePage,
  SupportPage,
  IdeasPage,
  CollabsPage,
} from "./pages/CommunityPagesV2";
import {
  BirthdaysPage,
  CrewProfilePage,
  GuidelinesPage,
} from "./pages/EnhancedCommunityPages";
import MeetupsPage from "./pages/MeetupsPage";
import MessagesPage, { VoiceCall } from "./pages/MessagesPageV2";
import NotificationsPage from "./pages/NotificationsPage";
import { useMessageAlerts } from "./lib/messageAlerts";
import { activeConversation } from "./components/MessageComposer";
import { shouldAlertForMessage } from "./lib/messageBehavior.mjs";
import { claimConversationAlert } from "./lib/alertDelivery.mjs";
import CaptainPage from "./pages/CaptainPage";
import ControlCenterPage from "./pages/ControlCenterPage";
import FriendsPage from "./pages/FriendsPage";
import {
  CommunityCalendarPage,
  HelpRequestsPage,
} from "./pages/CommunityToolsPage";
import UpdateOverlay from "./components/UpdateVisual";
import { InAppDialogHost } from "./components/InAppDialog";
import CommandPalette from "./components/CommandPalette";
import PersonalizedOnboarding from "./components/PersonalizedOnboarding";
import { AvailabilityPulseEditor } from "./components/AvailabilityPulse";
import SupportRequestsPage from "./pages/SupportRequestsPage";
import CommunitiesHubPage from "./pages/CommunitiesHubPage";
import {
  ConnectivityBanner,
  CommunityStatus,
  InactivityLock,
  useMeetupReminders,
  useMessageReminders,
  WhatsNew,
} from "./components/DesktopEnhancements";
import {
  getPreferences,
  isMuted,
  isQuietTime,
  markConversationUnread,
  totalMessageUnread,
} from "./lib/preferences";
import { loadSupporterPreferences } from "./lib/supporterPreferences";

const webWorkspace = isWebWorkspace();

function parseNavigation(value) {
  const raw = String(value || "");
  let url;
  try {
    url = new URL(raw, "https://app.local/");
  } catch {
    return { page: "introductions" };
  }
  if(webWorkspace&&/^\/CrewDeck(?:\.html)?$/i.test(url.pathname))return parseWorkspaceHash(url.hash);
  const name = url.pathname
    .split("/")
    .pop()
    .replace(/\.html$/i, "")
    .toLowerCase();
  const map = {
    overview: "overview",
    "software-library": "software-library",
    calls: "calls",
    voicecall: "calls",
    communityintroductions: "introductions",
    ideas: webWorkspace ? "ideas" : "communities",
    collab: webWorkspace ? "collabs" : "communities",
    crewprofile: webWorkspace ? "crew-profile" : "introductions",
    crew: "friends",
    memberbirthdays: "birthdays",
    communityguidelines: "guidelines",
    communities: "communities",
    meetupcalendar: "meetups",
    mymeetups: "my-meetups",
    support: "support",
    supportrequests: "support-requests",
    profile: "profile",
    security: "profile",
    messages: "messages",
    conversation: "messages",
    notifications: "notifications",
    appsettings: "settings",
    captainpanel: "captain",
    controlcenter: "control-center",
    "control-center": "control-center",
  };
  const page = map[name] || "introductions";
  const safeWebRoute = webWorkspace && ["crew-profile","communities","ideas","collabs"].includes(page)
    ? parseWorkspaceHash(workspaceHash(page,{person:url.searchParams.get("id"),section:url.searchParams.get("section"),community:url.searchParams.get("community"),post:url.searchParams.get("post")}))
    : null;
  if(safeWebRoute)return safeWebRoute;
  return {
    page,
    conversation:
      url.searchParams.get("id") || url.searchParams.get("conversation"),
    group: url.searchParams.get("group"),
    view: url.searchParams.get("view"),
    call: url.searchParams.get("call"),
    startCall: url.searchParams.get("start_call") === "1",
    message: url.searchParams.get("message"),
  };
}

async function consumeDeepLink(link, setRecovery) {
  try {
    const url = new URL(link);
    if (!["reset-password", "auth-callback"].includes(url.hostname)) return;
    const params = new URLSearchParams(url.hash.replace(/^#/, ""));
    const access_token = params.get("access_token"),
      refresh_token = params.get("refresh_token");
    if (access_token && refresh_token) {
      const { error } = await supabase.auth.setSession({
        access_token,
        refresh_token,
      });
      if (error) throw error;
    }
    if (url.hostname === "reset-password") setRecovery(true);
  } catch {}
}

export default function App() {
  const [lock, setLock] = useState({ loading: true, locked: false });
  const [session, setSession] = useState(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [profile, setProfile] = useState(null);
  const [page, setPage] = useState(
    () => webWorkspace ? parseWorkspaceHash(window.location.hash).page : getPreferences().startupPage || "introductions",
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authRetry, setAuthRetry] = useState(0);
  const [profileError, setProfileError] = useState("");
  const [profileRetry, setProfileRetry] = useState(0);
  const [approvedUser, setApprovedUser] = useState(null);
  const reportApproval = useCallback((userId,approved)=>setApprovedUser(approved?userId:null),[]);
  const [loading, setLoading] = useState(true);
  const [startupMinimumElapsed, setStartupMinimumElapsed] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [initialPerson, setInitialPerson] = useState(null);
  const [viewedPerson, setViewedPerson] = useState(null);
  const [messageRoute, setMessageRoute] = useState(()=>webWorkspace?parseWorkspaceHash(window.location.hash):null);
  const [unread, setUnread] = useState(0);
  const [messageUnread, setMessageUnread] = useState(() =>
    totalMessageUnread(),
  );
  const [toast, setToast] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const incomingCallRef = useRef(null);
  const previousSessionUser=useRef(null);
  useEffect(()=>{const id=session?.user?.id||null;if(previousSessionUser.current!==id){previousSessionUser.current=id;setActiveCall(null);setIncomingCall(null);setToast(null);stopRingtone();}},[session?.user?.id]);
  const activeUserId = !mfaRequired && !recovery && !authError && approvedUser===session?.user?.id && profile?.id===session?.user?.id ? session?.user?.id : null;
  useMessageAlerts(activeUserId);
  useMeetupReminders(activeUserId);
  useMessageReminders(activeUserId);
  useEffect(() => {
    const timer = window.setTimeout(() => setStartupMinimumElapsed(true), webWorkspace ? 100 : 2600);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const refresh = () => setMessageUnread(totalMessageUnread());
    window.addEventListener("message-reads", refresh);
    return () => window.removeEventListener("message-reads", refresh);
  }, []);
  useEffect(() => {
    window.desktop.badges?.setUnread(unread + messageUnread);
  }, [unread, messageUnread]);
  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      if (active) setLock({ loading: false, locked: false, enabled: false });
    }, 4000);
    window.desktop.appLock
      .getState()
      .then((value) => {
        if (active) setLock({ loading: false, ...value });
      })
      .catch(() => {
        if (active) setLock({ loading: false, locked: false, enabled: false });
      })
      .finally(() => window.clearTimeout(timeout));
    const unsubscribe = window.desktop.appLock.onState((value) =>
      setLock({ loading: false, ...value }),
    );
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribe?.();
    };
  }, []);
  useEffect(() => {
    let active = true, revision = 0, initialEvent = false;
    setAuthError("");
    setLoading(true);
    const failed = () => {
      if(!active)return;
      setAuthError("CrewDeck could not check your session. Check your connection and retry. Your existing login has not been cleared.");
      setLoading(false);
    };
    const authTimeout = window.setTimeout(failed, 10000);
    async function apply(next,event) {
      if (!active) return;
      const current=++revision;
      try {
        if(event==="PASSWORD_RECOVERY" && next) setRecovery(true);
        if(next) {
          const {data,error}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
          if(error||!data)throw error||new Error("Session verification unavailable");
          if(!active||current!==revision)return;
          setMfaRequired(data.nextLevel==="aal2"&&data.currentLevel!=="aal2");
        } else {
          setMfaRequired(false);setApprovedUser(null);setIncomingCall(null);setActiveCall(null);
        }
        if(!active||current!==revision)return;
        setSession(next);
        setAuthError("");
        setLoading(false);
        window.clearTimeout(authTimeout);
      } catch { if(active&&current===revision)failed(); }
    }
    const {data:listener}=supabase.auth.onAuthStateChange((event,next)=>{
      if(event==="INITIAL_SESSION")return;
      initialEvent=true;
      window.setTimeout(()=>apply(next,event),0);
    });
    supabase.auth.getSession().then(({data,error})=>{
      if(!active||initialEvent)return;
      if(error && error.name!=="AuthSessionMissingError")failed();
      else apply(data?.session||null,"INITIAL_SESSION");
    }).catch(()=>{if(!initialEvent)failed();});
    return()=>{active=false;window.clearTimeout(authTimeout);listener?.subscription?.unsubscribe();};
  },[authRetry]);
  useEffect(() => {
    let active=true;
    setProfile(null);setProfileError("");
    if(!session?.user || mfaRequired || recovery || approvedUser!==session.user.id)return;
    ensureProfile(session.user).then(nextProfile=>{
      if(!active)return;
      if(!nextProfile||nextProfile.id!==session.user.id)throw Error("Profile unavailable");
      setProfile(nextProfile);
      if(nextProfile.needs_profile_review){
        setPage("profile");
        setToast({title:"Review your new profile",message:"Check the name and avatar available from your sign-in provider.",tone:"info"});
      }
    }).catch(()=>{if(active)setProfileError("Your account is signed in, but your crew profile could not be loaded. Retry without signing out.");});
    return()=>{active=false;};
  },[session?.user?.id,mfaRequired,recovery,approvedUser,profileRetry]);
  useEffect(()=>{
    if(!webWorkspace||!activeUserId||recovery)return;
    const provider=new URLSearchParams(window.location.search).get("provider");
    if(provider!=="google")return;
    try{
      const target=takeOAuthReturn();
      const safe=safeReturnPath(target);
      if(safe){
        const url=new URL(safe,window.location.origin);
        if(/\/CrewDeck(?:\.html)?$/i.test(url.pathname)) {
          const next=parseWorkspaceHash(url.hash);setPage(next.page);setMessageRoute(next);
          history.replaceState(null,"",url.pathname+workspaceHash(next.page,next));
        }else window.location.assign(safe);
      }else history.replaceState(null,"",window.location.pathname+workspaceHash(page,messageRoute));
    }catch{}
  },[activeUserId,recovery]);
  useEffect(()=>{
    if(!webWorkspace)return;
    const sync=()=>{const next=parseWorkspaceHash(window.location.hash);setPage(next.page);setMessageRoute(next);setMobileNavOpen(false);};
    window.addEventListener("popstate",sync);window.addEventListener("hashchange",sync);
    return()=>{window.removeEventListener("popstate",sync);window.removeEventListener("hashchange",sync);};
  },[]);
  useEffect(() => {
    if (!activeUserId) return;
    loadSupporterPreferences(activeUserId).catch(() => {});
  }, [activeUserId]);
  useEffect(() => {
    if (!activeUserId) return;
    const userId = activeUserId;
    let interval;
    let channel;
    async function refresh() {
      const restrictions = await getActiveRestrictions(userId).catch(() => []);
      const site = restrictions.find((item) => item.action === "site");
      if (site) {
        window.desktop.notify(
          "Site access suspended",
          `Your account is restricted until ${new Date(site.expires_at).toLocaleString()}.`,
          "",
          {
            hideWhenLocked: getPreferences().hideNotificationContentWhenLocked,
          },
        );
        await supabase.auth.signOut();
        return;
      }
      await updatePresence(userId).catch(() => {});
    }
    refresh();
    interval = setInterval(refresh, 30000);
    channel = supabase
      .channel(`desktop-restrictions-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_restrictions",
          filter: `user_id=eq.${userId}`,
        },
        refresh,
      )
      .subscribe();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      if (channel) supabase.removeChannel(channel);
    };
  }, [activeUserId]);
  useEffect(
    () =>
      window.desktop.onDeepLink((link) => consumeDeepLink(link, setRecovery)),
    [],
  );
  useEffect(() => window.desktop.onNavigate((value) => navigate(value)), []);
  useEffect(() => {
    const applyPowerState = ({ onBattery } = {}) => {
      document.documentElement.dataset.power = onBattery ? "battery" : "ac";
    };
    window.desktop.system?.getPowerState?.().then(applyPowerState);
    return window.desktop.system?.onPowerState?.(applyPowerState);
  }, []);
  useEffect(() => {
    if (!session?.user?.id) return undefined;
    return window.desktop.onTrayPresence(async ({ message, expiresAt }) => {
      const { data, error } = await supabase
        .from("profiles")
        .update({
          status_message: message,
          status_expires_at: expiresAt,
        })
        .eq("id", session.user.id)
        .select("*")
        .single();
      if (error) {
        setToast({
          title: "Status could not update",
          message: error.message,
          tone: "error",
        });
        return;
      }
      setProfile(data);
      setToast({
        title: message ? "Status updated" : "Status cleared",
        message: message || "Your manual CrewDeck status was removed.",
        tone: "info",
      });
    });
  }, [session?.user?.id]);
  useEffect(() => {
    window.desktop.installer?.getPreferences().then((preferences) => {
      if (!preferences || preferences.applied) return;
      if (Boolean(Number(preferences.appLockSetup))) setPage("settings");
      window.desktop.installer.acknowledge();
    });
  }, []);
  useEffect(() => {
    const openCall = (event) => setActiveCall(event.detail);
    window.addEventListener("crewdeck-open-call", openCall);
    return () => window.removeEventListener("crewdeck-open-call", openCall);
  }, []);
  useEffect(() => {
    incomingCallRef.current = incomingCall;
    if (!incomingCall) return;
    const timeout = window.setTimeout(() => {
      stopRingtone();
      setIncomingCall(null);
    }, 90000);
    return () => window.clearTimeout(timeout);
  }, [incomingCall]);
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    const showToast = (event) => {
      const detail = event.detail || {};
      setToast({
        title: detail.title || "CrewDeck",
        message: detail.message || "Action completed.",
        link: detail.link || "",
        tone: detail.tone || "info",
      });
    };
    window.addEventListener("crewdeck-toast", showToast);
    return () => window.removeEventListener("crewdeck-toast", showToast);
  }, []);
  useEffect(() => {
    if (!activeUserId) return;
    const userId = activeUserId;
    let alive = true;
    let bootstrapped = false;
    const listeningSince = Date.now() - 2000;
    const fingerprints = new Map();
    const fingerprint = (item) =>
      [
        item?.id,
        item?.updated_at,
        item?.created_at,
        item?.is_read,
        item?.title,
        item?.message,
        item?.link,
      ].join("|");
    const cancelledCall = (item) => {
      if (item?.type !== "voice_call") return false;
      try {
        const target = new URL(item.link || "", "https://app.local/");
        return target.searchParams.get("cancelled") === "1";
      } catch {
        return false;
      }
    };
    async function deliver(item, force = false) {
      if (!alive || !item?.id) return;
      const nextFingerprint = fingerprint(item);
      if (!force && fingerprints.get(item.id) === nextFingerprint) return;
      fingerprints.set(item.id, nextFingerprint);
      if (item.is_read) return;

      const preferences = getPreferences();
      if (item.type === "voice_call") {
        if (cancelledCall(item)) {
          if (incomingCallRef.current?.id === item.id) {
            stopRingtone();
            setIncomingCall(null);
          }
          return;
        }
        setIncomingCall(item);
        startRingtone();
        if (preferences.desktopNotifications && !isQuietTime(preferences))
          await window.desktop.notify(
            item.title || "Incoming voice call",
            item.message || "A crew member wants to call you!",
            item.link || "Notifications.html",
            {
              hideWhenLocked: preferences.hideNotificationContentWhenLocked,
            },
          );
        return;
      }

      if (item.type === "message") {
        const route = parseNavigation(item.link);
        const group = Boolean(route.group);
        const contextId = route.group || route.conversation;
        if (
          contextId &&
          !shouldAlertForMessage(
            activeConversation.current,
            contextId,
            group,
            document.hasFocus(),
            document.visibilityState === "visible",
          )
        )
          return;
        if (contextId) markConversationUnread(contextId, group);
        if (
          !preferences.desktopNotifications ||
          !preferences.messageNotifications ||
          isQuietTime(preferences) ||
          (contextId && isMuted(contextId, group, preferences)) ||
          !claimConversationAlert(contextId, group)
        )
          return;
        playNotificationSound();
        setToast(item);
        await window.desktop.notify(
          item.title || "New message",
          item.message || "You have a new message.",
          item.link || "Messages.html",
          {
            hideWhenLocked: preferences.hideNotificationContentWhenLocked,
          },
        );
        return;
      }

      if (!isQuietTime(preferences)) playNotificationSound();
      setToast(item);
      if (preferences.desktopNotifications && !isQuietTime(preferences))
        await window.desktop.notify(
          item.title || "Community update",
          item.message || "You have a new notification.",
          item.link || "Notifications.html",
          {
            hideWhenLocked: preferences.hideNotificationContentWhenLocked,
          },
        );
    }
    const refreshUnread = async () => {
      const [{ data: notifications }, { data: states }] = await Promise.all([
        supabase
          .from("notifications")
          .select("id")
          .eq("user_id", userId)
          .eq("is_read", false),
        supabase
          .from("crew_inbox_state")
          .select("notification_id,snoozed_until,dismissed_at")
          .eq("user_id", userId),
      ]);
      const hidden = new Map(
        (states || []).map((item) => [item.notification_id, item]),
      );
      const count = (notifications || []).filter((item) => {
        const state = hidden.get(item.id);
        return (
          !state?.dismissed_at &&
          (!state?.snoozed_until ||
            Date.parse(state.snoozed_until) <= Date.now())
        );
      }).length;
      if (alive) setUnread(count);
    };
    const pollNotifications = async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("priority", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80);
      if (!alive || error) return;
      const rows = data || [];
      if (!bootstrapped) {
        bootstrapped = true;
        for (const item of rows) fingerprints.set(item.id, fingerprint(item));
        const pending = rows
          .filter((item) => {
            const created = new Date(item.created_at).getTime();
            return (
              !item.is_read &&
              (created >= listeningSince ||
                (item.type === "voice_call" &&
                  !cancelledCall(item) &&
                  Date.now() - created < 90000))
            );
          })
          .reverse();
        for (const item of pending) await deliver(item, true);
      } else {
        for (const item of [...rows].reverse()) await deliver(item);
      }
      const ringing = incomingCallRef.current;
      if (ringing && !rows.some((item) => item.id === ringing.id)) {
        stopRingtone();
        setIncomingCall(null);
      }
    };
    const notificationsChanged = () => refreshUnread();
    refreshUnread();
    window.addEventListener("notifications-changed", notificationsChanged);
    const channel = supabase
      .channel(`desktop-notifications-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          refreshUnread();
          if (payload.eventType === "DELETE") {
            if (payload.old?.id === incomingCallRef.current?.id) {
              stopRingtone();
              setIncomingCall(null);
            }
            return;
          }
          if (["INSERT", "UPDATE"].includes(payload.eventType))
            deliver(payload.new).catch(() => {});
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") pollNotifications();
      });
    const pollTimer = window.setInterval(() => {
      refreshUnread();
      pollNotifications();
    }, 4000);
    pollNotifications();
    return () => {
      alive = false;
      window.clearInterval(pollTimer);
      window.removeEventListener("notifications-changed", notificationsChanged);
      supabase.removeChannel(channel);
    };
  }, [activeUserId]);
  function syncLocation(nextPage,route){
    if(!webWorkspace)return;
    const hash=workspaceHash(nextPage,route);
    if(location.hash!==hash)history.pushState(null,"",hash);
  }
  function navigate(value) {
    const next = parseNavigation(value);
    if (next.page === "messages") {
      stopRingtone();
      setIncomingCall(null);
    }
    setPage(next.page);
    if (webWorkspace || next.page === "messages") setMessageRoute(next);
    setMobileNavOpen(false);syncLocation(next.page,next);
  }
  function selectPage(nextPage) {
    if (webWorkspace || nextPage === "messages") setMessageRoute({ page: nextPage });
    setPage(nextPage);
    setMobileNavOpen(false);
    syncLocation(nextPage, {});
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }
  async function closeIncomingCall(open = false) {
    const item = incomingCallRef.current;
    stopRingtone();
    setIncomingCall(null);
    if (!open && item?.link) {
      try {
        const target = new URL(item.link, "https://app.local/");
        const callerId = target.searchParams.get("caller_id");
        const callId = target.searchParams.get("call");
        if (callerId && callId && callerId !== session.user.id) {
          target.searchParams.set("response", "declined");
          target.searchParams.set("responder_id", session.user.id);
          target.searchParams.set(
            "responder_name",
            profile?.username || "A crew member",
          );
          await supabase.rpc("create_notification", {
            target_user_id: callerId,
            notification_type: "voice_call_response",
            notification_title: "Call declined",
            notification_message: `${profile?.username || "A crew member"} declined your voice call.`,
            notification_link: `${target.pathname.split("/").pop()}${target.search}`,
          });
        }
      } catch {}
    }
    if (item?.id) {
      await supabase
        .from("notifications")
        .delete()
        .eq("id", item.id)
        .eq("user_id", session.user.id);
      setUnread((count) => Math.max(0, count - 1));
    }
    if (open && item?.link) navigate(item.link);
  }
  async function logout() {
    const {error}=await supabase.auth.signOut();
    if(error){setToast({title:"Could not sign out",message:"Check your connection and retry.",tone:"error"});return;}
    setPage(webWorkspace?"overview":"introductions");setMessageRoute(null);setMobileNavOpen(false);if(webWorkspace)history.replaceState(null,"","#overview");
  }
  function viewPerson(person) {
    setViewedPerson(person);
    if(webWorkspace){
      const next=parseWorkspaceHash(workspaceHash("crew-profile",{person:person?.id}));
      setMessageRoute(next);setPage(next.page);syncLocation(next.page,next);
    }else setPage("crew-profile");
  }
  const content = useMemo(() => {
    if (!session?.user || !profile) return null;
    const props = { user: session.user, profile, onNavigate: navigate, web:webWorkspace };
    switch (page) {
      case "software-library": return <SoftwareLibrary {...props} />;
      case "overview": return <WorkspaceOverview profile={profile} messageUnread={messageUnread} unread={unread} onSelect={selectPage} activeCall={activeCall} web={webWorkspace}/>;
      case "calls": return <CallsPage {...props} activeCall={activeCall}/>;
      case "captain":
        return <CaptainPage {...props} />;
      case "control-center":
        return <ControlCenterPage {...props} />;
      case "communities":
        return <CommunitiesHubPage {...props} initialSection={webWorkspace?messageRoute?.section:null} initialCommunity={webWorkspace?messageRoute?.community:null} />;
      case "ideas":
        return webWorkspace?<IdeasPage {...props} initialPost={messageRoute?.post}/>:<CommunitiesHubPage {...props}/>;
      case "collabs":
        return webWorkspace?<CollabsPage {...props} initialPost={messageRoute?.post}/>:<CommunitiesHubPage {...props}/>;
      case "bug-reports":
        return <CommunitiesHubPage {...props} />;
      case "crew":
        return (
          <FriendsPage
            {...props}
            onNavigate={navigate}
            onViewProfile={viewPerson}
          />
        );
      case "friends":
        return (
          <FriendsPage
            {...props}
            onNavigate={navigate}
            onViewProfile={viewPerson}
          />
        );
      case "help-requests":
        return <HelpRequestsPage {...props} />;
      case "community-calendar":
        return <CommunityCalendarPage {...props} />;
      case "crew-profile":
        return (
          <CrewProfilePage
            person={webWorkspace&&messageRoute?.person?{id:messageRoute.person}:viewedPerson}
            user={session.user}
            onBack={() => webWorkspace?selectPage("friends"):setPage("friends")}
            onNavigate={navigate}
          />
        );
      case "birthdays":
        return <BirthdaysPage />;
      case "guidelines":
        return <GuidelinesPage />;
      case "meetups":
        return <MeetupsPage {...props} />;
      case "my-meetups":
        return <MeetupsPage {...props} myMeetupsOnly />;
      case "support":
        return <SupportPage profile={profile} onUpdated={setProfile} />;
      case "support-requests":
        return <SupportRequestsPage {...props} />;
      case "profile":
        return (
          <div className="page profile-page-stack">
            <AvailabilityPulseEditor user={session.user} />
            <ProfilePage {...props} onUpdated={setProfile} />
          </div>
        );
      case "messages":
        return (
          <MessagesPage
            {...props}
            initialPerson={initialPerson}
            route={messageRoute}
            onRouteConsumed={() =>
              setMessageRoute((current) =>
                current
                  ? { ...current, call: null, startCall: false }
                  : current,
              )
            }
          />
        );
      case "notifications":
        return <NotificationsPage user={session.user} onNavigate={navigate} />;
      case "settings":
        return <AppSettings user={session.user} web={webWorkspace} />;
      default:
        return <IntroductionsPage {...props} />;
    }
  }, [
    page,
    session?.user?.id,
    profile,
    initialPerson,
    messageRoute,
    viewedPerson,
    messageUnread,unread,activeCall,
  ]);
  if (!startupMinimumElapsed || lock.loading || loading)
    return <StartupScreen />;
  if (lock.locked)
    return lock.accessKey?.enabled && !lock.accessKey?.present ? (
      <PrivacyCover />
    ) : (
      <LockScreen />
    );
  const retryCard=(title,message,retry)=><main className="workspace-retry"><section className="workspace-retry-card" role="alert"><h1>{title}</h1><p>{message}</p><button type="button" className="button primary" onClick={retry}>Try again</button></section></main>;
  if(authError)return retryCard("Connection unavailable",authError,()=>setAuthRetry(n=>n+1));
  if (recovery&&session) return <ResetPasswordScreen onDone={()=>{
    setRecovery(false);
    if(webWorkspace){const safe=safeReturnPath(requestedReturn()); if(safe){const url=new URL(safe,location.origin);if(/\/CrewDeck(?:\.html)?$/i.test(url.pathname)){const next=parseWorkspaceHash(url.hash);setPage(next.page);setMessageRoute(next);history.replaceState(null,"",url.pathname+workspaceHash(next.page,next));}else location.assign(safe);}else history.replaceState(null,"",location.pathname+workspaceHash(page,messageRoute));}
  }} />;
  if (!session) return <AuthScreen web={webWorkspace}/>;
  if (mfaRequired)
    return (
      <AuthScreen
        initialMode="mfa"
        web={webWorkspace}
        onMfaVerified={() => setMfaRequired(false)}
      />
    );
  return (
    <MaintenanceGate>
      <DeviceApprovalGate user={session.user} onApproval={reportApproval} web={webWorkspace}>
        {approvedUser!==session.user.id||profile?.id!==session.user.id
          ? profileError?retryCard("Profile unavailable",profileError,()=>setProfileRetry(n=>n+1)):<div className="boot-screen"><MayuLoader label="Loading your crew profile." /></div>
          : <div className="app-shell">
          {!webWorkspace&&<UpdateOverlay />}
          <InAppDialogHost />
          {!webWorkspace&&<WhatsNew />}
          <PersonalizedOnboarding user={session.user} />
          {!webWorkspace&&<InactivityLock enabled={lock.enabled} />}
          <Sidebar
            page={page}
            setPage={selectPage}
            profile={profile}
            onLogout={logout}
            unread={unread}
            messageUnread={messageUnread}
            mobileNavOpen={mobileNavOpen}
            setMobileNavOpen={setMobileNavOpen}
            web={webWorkspace}
          />
          <main className="main-shell">
            <ConnectivityBanner />
            <header className="topbar">
              <MobileNavToggle open={mobileNavOpen} setOpen={setMobileNavOpen} />
              {!webWorkspace&&<div className="desktop-drag-region" />}
              <CommunityStatus />
              <div className="topbar-actions">
                {activeCall&&<button type="button" className="workspace-active-call" onClick={()=>selectPage("calls")} title="Active call" aria-label="Open calls lobby (call ongoing)"><Phone aria-hidden="true"/> <span>Call active</span></button>}
                <CommandPalette onNavigate={navigate} user={session.user} />
                <button
                  className={page === "messages" ? "active" : ""}
                  title="Messages"
                  aria-label="Messages"
                  onClick={() => selectPage("messages")}
                >
                  <MessageCircle />
                  {messageUnread > 0 && (
                    <b>{messageUnread > 99 ? "99+" : messageUnread}</b>
                  )}
                </button>
                <button
                  className={page === "notifications" ? "active" : ""}
                  title="Notifications"
                  aria-label="Notifications"
                  onClick={() => selectPage("notifications")}
                >
                  <Bell />
                  {unread > 0 && <b>{unread}</b>}
                </button>
              </div>
            </header>
            <div className="content-shell">
              <PageErrorBoundary page={page}>{content}</PageErrorBoundary>
            </div>
          </main>
          {toast && !incomingCall && (
            <aside
              className={`desktop-notification-toast ${toast.tone || "info"}`}
              role="status"
              aria-live="polite"
            >
              <span className="desktop-toast-icon">
                {toast.tone === "error" ? <Bell /> : <CheckCircle2 />}
              </span>
              <button
                type="button"
                className="desktop-toast-content"
                onClick={() => {
                  if (toast.link) navigate(toast.link);
                  setToast(null);
                }}
              >
                <strong>{toast.title || "Community update"}</strong>
                <small>{toast.message || "You have a new notification."}</small>
              </button>
              <button
                type="button"
                className="desktop-toast-close"
                aria-label="Dismiss notification"
                onClick={() => setToast(null)}
              >
                <X />
              </button>
            </aside>
          )}
          {incomingCall && (
            <section
              className="incoming-call-card"
              role="dialog"
              aria-modal="true"
              aria-label="Incoming voice call"
            >
              <span className="incoming-call-pulse">
                <Phone />
              </span>
              <div>
                <small>Incoming voice call</small>
                <strong>
                  {incomingCall.message || "A crew member wants to call you!"}
                </strong>
              </div>
              <div className="incoming-call-actions">
                <button
                  type="button"
                  className="decline"
                  onClick={() => closeIncomingCall(false)}
                  title="Dismiss call"
                >
                  <PhoneOff />
                </button>
                <button type="button" onClick={() => closeIncomingCall(true)}>
                  <Phone /> Answer
                </button>
              </div>
            </section>
          )}
          {activeCall && (
            <VoiceCall
              conversation={activeCall.conversation}
              user={session.user}
              requestedCallId={activeCall.requestedCallId}
              onClose={() => setActiveCall(null)}
            />
          )}
        </div>}
      </DeviceApprovalGate>
    </MaintenanceGate>
  );
}
