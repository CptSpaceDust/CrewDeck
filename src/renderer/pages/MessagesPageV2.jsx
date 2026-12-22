import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../message-workspace.css";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  BellOff,
  BellRing,
  BarChart3,
  Archive,
  ArchiveRestore,
  Edit3,
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  Hand,
  Hash,
  History,
  Headphones,
  ListChecks,
  Monitor,
  MonitorUp,
  MoreVertical,
  Phone,
  PhoneCall,
  PhoneOff,
  Plus,
  Reply,
  RefreshCw,
  Search,
  Trash2,
  Users,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  CalendarDays,
  X,
} from "lucide-react";
import EditMessageButton from "../components/EditMessageButton";
import GroupPolls, { InlineGroupPoll } from "../components/GroupPolls";
import DecisionRecords from "../components/DecisionRecords";
import InternalLinkPreviews from "../components/InternalLinkPreviews";
import {
  UnreadDivider,
  UnreadNavigator,
  useUnreadNavigation,
} from "../components/MessageNavigation";
import {
  ConversationDetails,
  ConversationNotificationControl,
  MessageFeatureBar,
  PinnedMessages,
  useConversationFeatures,
} from "../components/ConversationFeatures";
import { confirmInApp, promptInApp } from "../components/InAppDialog";
import MessageComposer, {
  FormattedMessage,
  OnDemandTranslation,
  MessageNotices,
  MessageReplyQuote,
} from "../components/MessageComposer";
import {
  recordDirectMessageBurst,
  scrollMessageStream,
} from "../lib/messageBehavior.mjs";
import { Room, RoomEvent, Track } from "livekit-client";
import {
  changeGroupAvatar,
  createGroupConversation,
  deleteDirectConversation,
  deleteGroupMessage,
  deleteMessage,
  editGroupMessage,
  editMessage,
  getConversations,
  getGroupConversations,
  getGroupDetails,
  getPendingGroupInvites,
  getGroupMessages,
  getMessageRequests,
  getMessages,
  getProfiles,
  leaveGroupConversation,
  manageGroupMember,
  requestConversation,
  renameGroupConversation,
  updateGroupConversationSettings,
  respondToMessageRequest,
  respondToGroupInvite,
  restrictionMessage,
  sendGroupMessage,
  sendMessage,
} from "../lib/data";
import {
  getConversationArchives,
  setConversationArchive,
} from "../lib/decisionArchive";
import { supabase } from "../lib/supabase";
import { playCallEventSound, startRingtone, stopRingtone } from "../lib/sounds";
import {
  changeGroupRole,
  getRecentConversationIds,
  markMessageRead,
  removeStagedMessageAttachment,
  scheduleConversationMessage,
  saveConversationPreference,
  uploadMessageAttachment,
} from "../lib/crewFeatures";

function formatMessageTimestamp(value, style = "compact") {
  const date = new Date(value);
  if (style === "full")
    return date.toLocaleString([], {
      dateStyle: "full",
      timeStyle: "long",
    });
  if (style === "local")
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}
import {
  conversationUnreadCount,
  getPreferences,
  isMuted,
  markAllConversationsRead,
  markConversationRead,
  setMuted,
} from "../lib/preferences";
import {
  Avatar,
  Empty,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
} from "../components/ui";

let callAudioContext;

function messageDayKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function MessageDayDivider({ value }) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const key = messageDayKey(value);
  const label =
    key === messageDayKey(today)
      ? "Today"
      : key === messageDayKey(yesterday)
        ? "Yesterday"
        : date.toLocaleDateString([], {
            weekday: "long",
            month: "long",
            day: "numeric",
            year:
              date.getFullYear() === today.getFullYear()
                ? undefined
                : "numeric",
          });
  return (
    <div className="message-day-divider">
      <span>{label}</span>
    </div>
  );
}

function playCallTone(type) {
  try {
    const soundProfile = getPreferences().callJoinSoundProfile || "standard";
    if ((type === "join" || type === "leave") && soundProfile === "silent") return;
    callAudioContext ||= new (window.AudioContext ||
      window.webkitAudioContext)();
    if (callAudioContext.state === "suspended") callAudioContext.resume();
    const notes = {
      ring: [
        [440, 0],
        [554, 0.16],
      ],
      join: [
        [523, 0],
        [659, 0.11],
        [784, 0.22],
      ],
      leave: [
        [659, 0],
        [523, 0.13],
        [392, 0.26],
      ],
      toggle: [
        [620, 0],
        [760, 0.07],
      ],
      share: [
        [392, 0],
        [523, 0.1],
        [698, 0.2],
      ],
    }[type] || [[520, 0]];
    const now = callAudioContext.currentTime;
    notes.forEach(([frequency, offset], index) => {
      const oscillator = callAudioContext.createOscillator();
      const gain = callAudioContext.createGain();
      oscillator.type = type === "ring" ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + offset);
      const peak = soundProfile === "soft" && (type === "join" || type === "leave") ? 0.055 : 0.12;
      gain.gain.exponentialRampToValueAtTime(peak, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + offset + (type === "ring" ? 0.28 : 0.13),
      );
      oscillator.connect(gain).connect(callAudioContext.destination);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + (type === "ring" ? 0.3 : 0.15));
      if (index === notes.length - 1)
        oscillator.onended = () => oscillator.disconnect();
    });
  } catch {
    /* Sounds are an enhancement; a call must still work without them. */
  }
}

function participantProfile(participant, local = false) {
  let metadata = {};
  try {
    metadata = JSON.parse(participant?.metadata || "{}");
  } catch {
    /* Ignore malformed optional metadata. */
  }
  return {
    username: participant?.name || (local ? "You" : "Crew member"),
    avatar: metadata.avatar || "",
  };
}

function MessageSenderLine({ person, mine = false }) {
  const name = mine ? "You" : person?.username || "Former member";
  return (
    <div className="message-sender-line">
      <span className="message-sender-avatar" aria-hidden="true">
        {person?.avatar ? (
          <img src={person.avatar} alt="" />
        ) : (
          name.slice(0, 1).toUpperCase()
        )}
      </span>
      <strong>{name}</strong>
    </div>
  );
}

function ScreenShareTile({ item, callId, userId }) {
  const videoRef = useRef();
  const [pointers, setPointers] = useState([]);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !item.track) return;
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    item.track.attach(video);
    video.play().catch(() => {});
    return () => {
      item.track.detach(video);
      video.srcObject = null;
    };
  }, [item.track]);
  useEffect(() => {
    if (!callId) return undefined;
    const load = async () => {
      const { data } = await supabase
        .from("call_screen_pointers")
        .select("user_id,x,y,expires_at")
        .eq("call_id", callId)
        .gt("expires_at", new Date().toISOString());
      setPointers((data || []).filter((pointer) => pointer.user_id === item.identity));
    };
    load();
    const channel = supabase
      .channel(`screen-pointers-${callId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "call_screen_pointers",
          filter: `call_id=eq.${callId}`,
        },
        load,
      )
      .subscribe();
    const timer = setInterval(load, 2500);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [callId, item.identity]);
  async function point(event) {
    if (!callId || !item.local) return;
    const box = event.currentTarget.getBoundingClientRect();
    await supabase.from("call_screen_pointers").upsert(
      {
        call_id: callId,
        user_id: userId,
        x: (event.clientX - box.left) / box.width,
        y: (event.clientY - box.top) / box.height,
        expires_at: new Date(Date.now() + 4000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "call_id,user_id" },
    );
  }
  return (
    <article className="call-screen-card">
      <header>
        <span>
          <Monitor /> {item.name} is sharing
        </span>
        <span className="call-screen-view-controls">
          {!item.local && <>
            <button type="button" title="Zoom out" aria-label="Zoom shared screen out" onClick={() => setZoom((value) => Math.max(1, value - 0.25))}>−</button>
            <output aria-live="polite">{Math.round(zoom * 100)}%</output>
            <button type="button" title="Zoom in" aria-label="Zoom shared screen in" onClick={() => setZoom((value) => Math.min(3, value + 0.25))}>+</button>
            <button type="button" onClick={() => setZoom(1)}>Reset</button>
          </>}
          <button
            type="button"
            title="View shared screen fullscreen"
            onClick={() => videoRef.current?.closest(".call-screen-pointer-surface")?.requestFullscreen?.()}
          >
            <Maximize2 />
          </button>
          {!item.local && document.pictureInPictureEnabled && (
            <button
              type="button"
              title="Keep the shared screen visible while navigating"
              onClick={() => videoRef.current?.requestPictureInPicture?.()}
            >
              Pop out
            </button>
          )}
        </span>
      </header>
      <div
        className={`call-screen-pointer-surface${zoom > 1 ? " zoomed" : ""}`}
        onPointerDown={item.local ? point : undefined}
        title={item.local ? "Click your preview to place the presenter laser pointer" : "Presenter-controlled screen share"}
      >
        <div className="call-screen-zoom-content" style={{ width: `${zoom * 100}%` }}>
          <video ref={videoRef} autoPlay playsInline muted />
          {pointers.map((pointer) => (
            <i
              className="call-screen-pointer"
              key={pointer.user_id}
              style={{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }}
            >
              <span />
            </i>
          ))}
        </div>
      </div>
    </article>
  );
}

function CameraTile({ item }) {
  const videoRef = useRef();
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !item.track) return;
    item.track.attach(video);
    video.play().catch(() => {});
    return () => { item.track.detach(video); video.srcObject = null; };
  }, [item.track]);
  return <article className="call-camera-card"><video ref={videoRef} autoPlay playsInline muted={item.local}/><strong>{item.name}{item.local ? " · You" : ""}</strong></article>;
}

function DeleteMessageDialog({ message, onClose, onDelete }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function closeAndRestoreFocus() {
    onClose();
    requestAnimationFrame(() =>
      document.querySelector(".chat-panel .composer textarea")?.focus(),
    );
  }

  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onDelete(message);
      closeAndRestoreFocus();
    } catch (exception) {
      setError(exception.message || "The message could not be deleted.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Delete message?" onClose={closeAndRestoreFocus}>
      <p className="modal-copy">
        This message will be permanently removed from the conversation.
      </p>
      {error && <p className="form-message error">{error}</p>}
      <div className="modal-actions">
        <button
          type="button"
          className="button ghost"
          onClick={closeAndRestoreFocus}
          disabled={busy}
          autoFocus
        >
          Keep message
        </button>
        <button
          type="button"
          className="button danger"
          onClick={confirmDelete}
          disabled={busy}
        >
          <Trash2 /> {busy ? "Deleting…" : "Delete message"}
        </button>
      </div>
    </Modal>
  );
}

export function VoiceCall({ conversation, user, onClose, requestedCallId }) {
  const callPreferences = getPreferences();
  const pushToTalkCode = callPreferences.pushToTalkKey || "Space";
  const pushToTalkLabel =
    { Space: "Space", KeyV: "V", Backquote: "`", CapsLock: "Caps Lock" }[
      pushToTalkCode
    ] || "Space";
  const [status, setStatus] = useState("Preparing your secure voice room…");
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busyControl, setBusyControl] = useState("");
  const [participants, setParticipants] = useState([]);
  const [speaking, setSpeaking] = useState(new Set());
  const [screens, setScreens] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraPreview, setCameraPreview] = useState(false);
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [duration, setDuration] = useState("00:00");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [sources, setSources] = useState(null);
  const [selectedSource, setSelectedSource] = useState(null);
  const [sourceError, setSourceError] = useState("");
  const [volumes, setVolumes] = useState({});
  const [inputDevice, setInputDevice] = useState(callPreferences.audioInputDeviceId || "");
  const [outputDevice, setOutputDevice] = useState(callPreferences.audioOutputDeviceId || "");
  const [mediaDevices, setMediaDevices] = useState([]);
  const durationReminderSentRef = useRef(false);
  const [pushToTalk, setPushToTalk] = useState(
    Boolean(callPreferences.pushToTalkDefault),
  );
  const [joinRequested, setJoinRequested] = useState(
    callPreferences.voiceCheckBeforeJoining === false,
  );
  const [micTest, setMicTest] = useState({
    running: false,
    level: 0,
    message: "Test your microphone before joining.",
  });
  const [qualities, setQualities] = useState({});
  const [activeCallId, setActiveCallId] = useState("");
  const [deafened, setDeafened] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [participantControls, setParticipantControls] = useState([]);
  const [speakerQueue, setSpeakerQueue] = useState([]);
  const [queuedToSpeak, setQueuedToSpeak] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [compactPosition, setCompactPosition] = useState(() => ({
    x: Math.max(18, window.innerWidth - 118),
    y: Math.max(18, window.innerHeight - 138),
  }));
  const dragRef = useRef(null);
  const roomRef = useRef();
  const callRef = useRef();
  const startedAtRef = useRef(0);
  const audioElementsRef = useRef(new Map());
  const cameraPreviewRef = useRef();
  const cameraPreviewStreamRef = useRef();
  const mutedBeforeDeafenRef = useRef(false);

  useEffect(() => {
    if (!callPreferences.globalPushToTalk || !window.desktop?.globalPtt)
      return undefined;
    window.desktop.globalPtt.enable("Control+Shift+Space");
    return window.desktop.globalPtt.onToggle(() => {
      if (roomRef.current && connected) toggleMic();
    });
  }, [connected, callPreferences.globalPushToTalk]);

  useEffect(() => {
    const offline = () =>
      setStatus("Connection changed. Holding your place in the call…");
    const online = () => setStatus("Network restored. Reconnecting voice…");
    addEventListener("offline", offline);
    addEventListener("online", online);
    return () => {
      removeEventListener("offline", offline);
      removeEventListener("online", online);
    };
  }, []);

  const callTitle =
    conversation.type === "group" || conversation.type === "community"
      ? conversation.name
      : conversation.person?.username || "Crew member";

  function beginCompactDrag(event) {
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: compactPosition.x,
      originY: compactPosition.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveCompactCall(event) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX,
      dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    setCompactPosition({
      x: Math.max(10, Math.min(window.innerWidth - 104, drag.originX + dx)),
      y: Math.max(10, Math.min(window.innerHeight - 118, drag.originY + dy)),
    });
  }
  function finishCompactDrag() {
    const moved = dragRef.current?.moved;
    dragRef.current = null;
    if (!moved) setMinimized(false);
  }

  async function testMicrophone() {
    setMicTest({
      running: true,
      level: 0,
      message: "Listening… speak normally.",
    });
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: inputDevice ? { exact: inputDevice } : undefined,
          echoCancellation: callPreferences.echoCancellation !== false,
          noiseSuppression: callPreferences.noiseSuppression !== false,
          autoGainControl: callPreferences.autoGainControl !== false,
        },
      });
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const values = new Uint8Array(analyser.frequencyBinCount);
      let peak = 0;
      const started = performance.now();
      while (performance.now() - started < 2800) {
        analyser.getByteFrequencyData(values);
        peak = Math.max(
          peak,
          values.reduce((sum, value) => sum + value, 0) / values.length,
        );
        setMicTest((current) => ({
          ...current,
          level: Math.min(100, Math.round((peak / 90) * 100)),
        }));
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      await context.close();
      setMicTest({
        running: false,
        level: Math.min(100, Math.round((peak / 90) * 100)),
        message:
          peak > 5
            ? "Microphone sounds ready."
            : "No microphone audio detected. Check your input and permission.",
      });
    } catch {
      setMicTest({
        running: false,
        level: 0,
        message:
          "Microphone test failed. Check your permission and selected input.",
      });
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  }
  async function toggleCameraPreview() {
    if (cameraPreviewStreamRef.current) {
      cameraPreviewStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraPreviewStreamRef.current = null;
      if (cameraPreviewRef.current) cameraPreviewRef.current.srcObject = null;
      setCameraPreview(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: callPreferences.videoInputDeviceId ? { exact: callPreferences.videoInputDeviceId } : undefined }, audio: false });
      cameraPreviewStreamRef.current = stream;
      if (cameraPreviewRef.current) cameraPreviewRef.current.srcObject = stream;
      setCameraPreview(true);
    } catch { setStatus("Camera preview could not open. Check camera permission in Settings."); }
  }
  useEffect(() => () => cameraPreviewStreamRef.current?.getTracks().forEach((track) => track.stop()), []);
  useEffect(() => {
    if (cameraPreview && cameraPreviewRef.current && cameraPreviewStreamRef.current) {
      cameraPreviewRef.current.srcObject = cameraPreviewStreamRef.current;
      cameraPreviewRef.current.play().catch(() => {});
    }
  }, [cameraPreview]);
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (disposed) return;
        setMediaDevices(devices);
        if (connected && inputDevice && !devices.some((device) => device.kind === "audioinput" && device.deviceId === inputDevice) && callPreferences.autoMicrophoneFallback !== false) {
          const fallback = devices.find((device) => device.kind === "audioinput");
          if (fallback) {
            await roomRef.current?.switchActiveDevice("audioinput", fallback.deviceId);
            setInputDevice(fallback.deviceId);
            setStatus(`Microphone disconnected. Switched to ${fallback.label || "an available microphone"}.`);
          }
        }
      } catch { /* Device enumeration can be unavailable before permission. */ }
    };
    refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => { disposed = true; navigator.mediaDevices?.removeEventListener?.("devicechange", refresh); };
  }, [connected, inputDevice, callPreferences.autoMicrophoneFallback]);

  useEffect(() => {
    if (!joinRequested) return undefined;
    let disposed = false;
    let heartbeat;
    let ringback;
    let timer;
    async function join() {
      try {
        startRingtone();
        ringback = true;
        const blocked = await restrictionMessage(user.id, "calls");
        if (blocked) throw new Error(blocked);
        const isGroup = conversation.type === "group";
        const isCommunity = conversation.type === "community";
        const contextColumn = isCommunity
          ? "community_channel_id"
          : isGroup
            ? "group_conversation_id"
            : "dm_conversation_id";
        const contextId = conversation.id;
        let callId = requestedCallId;
        const { data: existing } = await supabase
          .from("active_voice_calls")
          .select("call_id,last_active_at")
          .eq(contextColumn, contextId)
          .maybeSingle();
        const fresh =
          existing &&
          Date.now() - new Date(existing.last_active_at).getTime() < 90000;
        if (fresh) callId = existing.call_id;
        else {
          callId ||= crypto.randomUUID();
          if (existing)
            await supabase
              .from("active_voice_calls")
              .delete()
              .eq("call_id", existing.call_id);
          const { error } = await supabase.from("active_voice_calls").insert({
            call_id: callId,
            dm_conversation_id: isGroup || isCommunity ? null : contextId,
            group_conversation_id: isGroup ? contextId : null,
            community_channel_id: isCommunity ? contextId : null,
            started_by: user.id,
            last_active_at: new Date().toISOString(),
          });
          if (error) throw error;
        }
        callRef.current = callId;
        setActiveCallId(callId);
        const { data, error } = await supabase.functions.invoke(
          "livekit-voice-token",
          {
            body: isCommunity
              ? { communityChannelId: contextId, callId }
              : isGroup
                ? { groupId: contextId, callId }
                : { conversationId: contextId, callId },
          },
        );
        if (error || !data?.serverUrl || !data?.participantToken)
          throw error || new Error("Voice service is unavailable.");
        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
          disconnectOnPageLeave: true,
        });
        roomRef.current = room;
        const refresh = () => {
          if (disposed) return;
          setParticipants([
            room.localParticipant,
            ...room.remoteParticipants.values(),
          ]);
          setMuted(!room.localParticipant.isMicrophoneEnabled);
        };
        const refreshScreens = () => {
          const items = [];
          const all = [
            [room.localParticipant, true],
            ...Array.from(room.remoteParticipants.values()).map((person) => [
              person,
              false,
            ]),
          ];
          all.forEach(([person, local]) => {
            const publication = person.getTrackPublication?.(
              Track.Source.ScreenShare,
            );
            if (publication?.track)
              items.push({
                key: `${person.identity}:${publication.trackSid || publication.track.sid}`,
                track: publication.track,
                name: participantProfile(person, local).username,
                local,
                identity: person.identity,
              });
          });
          setScreens(items);
          setSharing(
            Boolean(
              room.localParticipant.getTrackPublication?.(
                Track.Source.ScreenShare,
              ),
            ),
          );
        };
        const refreshCameras = () => {
          const items = [];
          const all = [[room.localParticipant, true], ...Array.from(room.remoteParticipants.values()).map((person) => [person, false])];
          all.forEach(([person, local]) => {
            const publication = person.getTrackPublication?.(Track.Source.Camera);
            if (publication?.track) items.push({ key: `${person.identity}:${publication.trackSid || publication.track.sid}`, track: publication.track, name: participantProfile(person, local).username, local });
          });
          setCameras(items);
          setCameraEnabled(Boolean(room.localParticipant.getTrackPublication?.(Track.Source.Camera)));
        };
        const attachAudio = (track, publication, participant) => {
          if (track.kind !== Track.Kind.Audio) return;
          const key = `${participant.identity}:${publication.trackSid || track.sid}`;
          audioElementsRef.current.get(key)?.remove();
          const element = track.attach();
          element.autoplay = true;
          element.dataset.desktopCall = "true";
          element.volume = volumes[participant.identity] ?? 1;
          if (outputDevice && element.setSinkId)
            element.setSinkId(outputDevice).catch(() => {});
          document.body.appendChild(element);
          audioElementsRef.current.set(key, element);
          room.startAudio().catch(() => setAudioBlocked(true));
        };
        const detachTrack = (track, publication, participant) => {
          if (track.kind === Track.Kind.Audio) {
            const key = `${participant.identity}:${publication.trackSid || track.sid}`;
            track.detach().forEach((element) => element.remove());
            audioElementsRef.current.get(key)?.remove();
            audioElementsRef.current.delete(key);
          }
          refreshScreens();
          refreshCameras();
        };
        room
          .on(RoomEvent.ParticipantConnected, () => {
            if (ringback) stopRingtone();
            playCallEventSound("join");
            setStatus("Voice chat connected.");
            refresh();
          })
          .on(RoomEvent.ParticipantDisconnected, () => {
            playCallEventSound("leave");
            setStatus(
              room.remoteParticipants.size
                ? "Voice chat connected."
                : "Connected. Waiting for other crew members…",
            );
            refresh();
            refreshScreens();
            refreshCameras();
          })
          .on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
            attachAudio(track, publication, participant);
            refreshScreens();
            refreshCameras();
            refresh();
          })
          .on(RoomEvent.TrackUnsubscribed, detachTrack)
          .on(RoomEvent.LocalTrackPublished, () => {
            refreshScreens();
            refreshCameras();
            refresh();
          })
          .on(RoomEvent.LocalTrackUnpublished, () => {
            refreshScreens();
            refreshCameras();
            refresh();
          })
          .on(RoomEvent.TrackMuted, refresh)
          .on(RoomEvent.TrackUnmuted, refresh)
          .on(RoomEvent.ParticipantMetadataChanged, refresh)
          .on(RoomEvent.ActiveSpeakersChanged, (active) =>
            setSpeaking(new Set(active.map((person) => person.identity))),
          )
          .on(RoomEvent.ConnectionQualityChanged, (quality, participant) =>
            setQualities((current) => ({
              ...current,
              [participant.identity]: String(
                quality || "unknown",
              ).toLowerCase(),
            })),
          )
          .on(RoomEvent.AudioPlaybackStatusChanged, () =>
            setAudioBlocked(!room.canPlaybackAudio),
          )
          .on(RoomEvent.Reconnecting, () =>
            setStatus("Reconnecting your voice chat…"),
          )
          .on(RoomEvent.Reconnected, () => {
            setStatus(
              room.remoteParticipants.size
                ? "Voice chat connected."
                : "Connected. Waiting for other crew members…",
            );
            refresh();
          });
        await room.connect(data.serverUrl, data.participantToken, {
          autoSubscribe: true,
        });
        if (inputDevice)
          await room
            .switchActiveDevice("audioinput", inputDevice)
            .catch(() => {});
        if (outputDevice)
          await room
            .switchActiveDevice("audiooutput", outputDevice)
            .catch(() => {});
        if (data.canPublish !== false) {
          await room.localParticipant.setMicrophoneEnabled(true, {
            deviceId: inputDevice || undefined,
            echoCancellation: callPreferences.echoCancellation !== false,
            noiseSuppression: callPreferences.noiseSuppression !== false,
            autoGainControl: callPreferences.autoGainControl !== false,
          });
        }
        if (disposed) return;
        stopRingtone();
        refresh();
        refreshScreens();
        refreshCameras();
        setConnected(true);
        const refreshCallStatus = () =>
          supabase
            .from("profiles")
            .update({
              in_call_until: new Date(Date.now() + 90000).toISOString(),
            })
            .eq("id", user.id);
        refreshCallStatus();
        setStatus(
          data.canPublish === false
            ? "Listening as a stage audience member."
            : room.remoteParticipants.size
              ? "Voice chat connected."
              : "Connected. Waiting for other crew members…",
        );
        playCallEventSound("join");
        startedAtRef.current = Date.now();
        timer = setInterval(() => {
          const seconds = Math.floor(
            (Date.now() - startedAtRef.current) / 1000,
          );
          const hours = Math.floor(seconds / 3600);
          const minutes = Math.floor((seconds % 3600) / 60);
          const rest = seconds % 60;
          setDuration(
            hours
              ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
              : `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`,
          );
          const reminderMinutes = Number(callPreferences.callDurationReminderMinutes) || 0;
          if (!durationReminderSentRef.current && reminderMinutes > 0 && seconds >= reminderMinutes * 60) {
            durationReminderSentRef.current = true;
            setStatus(`Call time reminder: you have been connected for ${reminderMinutes} minutes.`);
            playCallTone("toggle");
          }
        }, 1000);
        heartbeat = setInterval(() => {
          supabase
            .from("active_voice_calls")
            .update({ last_active_at: new Date().toISOString() })
            .eq("call_id", callId);
          refreshCallStatus();
        }, 15000);
        if (!fresh && !isCommunity) {
          const recipients = isGroup
            ? (conversation.members || [])
                .map((member) => member.id)
                .filter((id) => id !== user.id)
            : [conversation.person.id];
          await Promise.allSettled(
            recipients.map(async (targetUserId) => {
              const permission = await supabase.rpc("can_interact_with", {
                target_user: targetUserId,
                interaction_type: "call",
              });
              if (permission.error || permission.data !== true) return;
              return supabase.rpc("create_notification", {
                target_user_id: targetUserId,
                notification_type: "voice_call",
                notification_title: "Incoming voice call",
                notification_message: `${conversation.meName || "A crew member"} wants to call you!`,
                notification_link: `Conversation.html?${isGroup ? "group" : "id"}=${encodeURIComponent(contextId)}&call=${encodeURIComponent(callId)}&caller=${encodeURIComponent(conversation.meName || "A crew member")}&caller_avatar=${encodeURIComponent(conversation.meAvatar || "")}&caller_id=${encodeURIComponent(user.id)}&conversation_title=${encodeURIComponent(callTitle)}`,
              });
            }),
          );
        }
      } catch (error) {
        stopRingtone();
        setStatus(error.message || "The call could not connect.");
      }
    }
    join();
    return () => {
      disposed = true;
      clearInterval(heartbeat);
      stopRingtone();
      clearInterval(timer);
      const room = roomRef.current;
      const wasOnlyParticipant = !room || room.remoteParticipants.size === 0;
      room?.disconnect();
      supabase
        .from("profiles")
        .update({ in_call_until: null })
        .eq("id", user.id)
        .then(() => {});
      if (callRef.current)
        supabase
          .from("call_participant_controls")
          .delete()
          .eq("call_id", callRef.current)
          .eq("user_id", user.id)
          .then(() => {});
      if (conversation.type === "community")
        supabase
          .from("community_voice_participants")
          .delete()
          .eq("channel_id", conversation.id)
          .eq("user_id", user.id)
          .then(() => {});
      audioElementsRef.current.forEach((element) => element.remove());
      audioElementsRef.current.clear();
      if (wasOnlyParticipant && callRef.current)
        supabase
          .from("active_voice_calls")
          .delete()
          .eq("call_id", callRef.current)
          .then(() => {});
    };
  }, [joinRequested]);

  useEffect(() => {
    if (!connected || !pushToTalk) return undefined;
    roomRef.current?.localParticipant.setMicrophoneEnabled(false).then(() => {
      setMuted(true);
      setStatus(`Push to talk is on. Hold ${pushToTalkLabel} to speak.`);
    });
    const isTyping = (target) =>
      target instanceof HTMLElement &&
      (target.matches("input, textarea, select") || target.isContentEditable);
    const press = async (event) => {
      if (
        event.code !== pushToTalkCode ||
        event.repeat ||
        isTyping(event.target)
      )
        return;
      event.preventDefault();
      await roomRef.current?.localParticipant.setMicrophoneEnabled(true);
      setMuted(false);
      setStatus(`Speaking — release ${pushToTalkLabel} to mute.`);
    };
    const release = async (event) => {
      if (event.code !== pushToTalkCode || isTyping(event.target)) return;
      event.preventDefault();
      await roomRef.current?.localParticipant.setMicrophoneEnabled(false);
      setMuted(true);
      setStatus(`Push to talk is on. Hold ${pushToTalkLabel} to speak.`);
    };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
    };
  }, [connected, pushToTalk, pushToTalkCode, pushToTalkLabel]);

  async function changePushToTalk(enabled) {
    setPushToTalk(enabled);
    if (!roomRef.current) return;
    await roomRef.current.localParticipant.setMicrophoneEnabled(!enabled);
    setMuted(enabled);
    setStatus(
      enabled
        ? `Push to talk is on. Hold ${pushToTalkLabel} to speak.`
        : "Push to talk is off. Your microphone is on.",
    );
  }

  async function toggleMic() {
    if (!roomRef.current || busyControl) return;
    setBusyControl("mic");
    try {
      const next = !muted;
      await roomRef.current.localParticipant.setMicrophoneEnabled(!next);
      setMuted(next);
      setStatus(next ? "Your microphone is muted." : "Voice chat connected.");
      playCallTone("toggle");
      setParticipants((current) => [...current]);
    } catch {
      setStatus("Your microphone could not be changed. Check its permission.");
    } finally {
      setBusyControl("");
    }
  }

  async function beginShare(sourceId) {
    if (!roomRef.current) return;
    setBusyControl("share");
    setSourceError("");
    try {
      const publish = async (withAudio) => {
        if (sourceId) {
          const selected =
            await window.desktop?.screenShare?.selectSource(sourceId);
          if (!selected?.ok)
            throw new Error("That screen is no longer available.");
        }
        await roomRef.current.localParticipant.setScreenShareEnabled(true, {
          audio: withAudio,
          contentHint: "detail",
        });
      };
      try {
        await publish(true);
      } catch (audioError) {
        await roomRef.current.localParticipant
          .setScreenShareEnabled(false)
          .catch(() => {});
        try {
          await publish(false);
        } catch {
          throw audioError;
        }
      }
      setSources(null);
      setSelectedSource(null);
      setSharing(true);
      setStatus("Your screen is being shared.");
      playCallTone("share");
    } catch (error) {
      if (sources)
        setSourceError(error.message || "Screen sharing could not start.");
      else setStatus("Screen sharing was cancelled or could not start.");
    } finally {
      setBusyControl("");
    }
  }

  async function toggleShare() {
    if (!roomRef.current || busyControl) return;
    if (sharing) {
      setBusyControl("share");
      try {
        await roomRef.current.localParticipant.setScreenShareEnabled(false);
        setSharing(false);
        setScreens((current) => current.filter((item) => !item.local));
        setSources(null);
        setStatus("Voice chat connected.");
        playCallTone("toggle");
      } finally {
        setBusyControl("");
      }
      return;
    }
    try {
      setBusyControl("sources");
      const available = await window.desktop?.screenShare?.listSources();
      if (available?.length) { setSources(available); setSelectedSource(null); }
      else await beginShare();
    } catch {
      setStatus("No screens or windows are available to share.");
    } finally {
      setBusyControl("");
    }
  }
  async function toggleCamera() {
    if (!roomRef.current || busyControl) return;
    setBusyControl("camera");
    try {
      const next = !cameraEnabled;
      await roomRef.current.localParticipant.setCameraEnabled(next, { deviceId: callPreferences.videoInputDeviceId || undefined });
      setCameraEnabled(next);
      setStatus(next ? "Your camera is on." : "Your camera is off.");
    } catch { setStatus("Your camera could not be changed. Check its permission."); }
    finally { setBusyControl(""); }
  }
  async function switchCallDevice(kind, value) {
    try {
      await roomRef.current?.switchActiveDevice(kind, value || "default");
      if (kind === "audioinput") setInputDevice(value);
      if (kind === "audiooutput") {
        setOutputDevice(value);
        audioElementsRef.current.forEach((element) => element.setSinkId?.(value || "default").catch(() => {}));
      }
      setStatus(`${kind === "audioinput" ? "Microphone" : "Speakers"} changed without leaving the call.`);
    } catch { setStatus(`${kind === "audioinput" ? "Microphone" : "Speakers"} could not be changed.`); }
  }
  async function notifyCallRecipients(kind = "invite") {
    const isGroup = conversation.type === "group";
    const recipients = isGroup
      ? (conversation.members || []).map((member) => member.id).filter((id) => id && id !== user.id)
      : [conversation.person?.id].filter(Boolean);
    if (!recipients.length) return setStatus("No other crew members are available to invite.");
    setBusyControl(kind);
    try {
      const callId = activeCallId || callRef.current;
      await Promise.allSettled(recipients.map(async (targetUserId) => {
        const permission = await supabase.rpc("can_interact_with", { target_user: targetUserId, interaction_type: "call" });
        if (permission.error || permission.data !== true) return;
        return supabase.rpc("create_notification", {
          target_user_id: targetUserId,
          notification_type: "voice_call",
          notification_title: kind === "redial" ? "Voice call redial" : "Voice call invitation",
          notification_message: `${conversation.meName || "A crew member"} invited you to join the call.`,
          notification_link: `Conversation.html?${isGroup ? "group" : "id"}=${encodeURIComponent(conversation.id)}&call=${encodeURIComponent(callId || "")}`,
        });
      }));
      setStatus(kind === "redial" ? "Redial sent." : "Call invitation sent.");
    } catch { setStatus("The call invitation could not be sent."); }
    finally { setBusyControl(""); }
  }

  async function changeVolume(participantId, value) {
    const volume = Number(value) / 100;
    setVolumes((current) => ({ ...current, [participantId]: volume }));
    for (const [key, element] of audioElementsRef.current) {
      if (key.startsWith(`${participantId}:`)) element.volume = volume;
    }
    await supabase.from("friend_audio_profiles").upsert(
      {
        owner_id: user.id,
        friend_id: participantId,
        volume,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,friend_id" },
    );
  }

  useEffect(() => {
    const ids = participants
      .map((participant) => participant.identity)
      .filter((id) => id && id !== user.id);
    if (!ids.length) return;
    supabase
      .from("friend_audio_profiles")
      .select("friend_id,volume")
      .eq("owner_id", user.id)
      .in("friend_id", ids)
      .then(({ data }) =>
        setVolumes((current) => ({
          ...current,
          ...Object.fromEntries(
            (data || []).map((item) => [item.friend_id, Number(item.volume)]),
          ),
        })),
      );
  }, [
    participants.map((participant) => participant.identity).join(","),
    user.id,
  ]);

  async function enableAudio() {
    try {
      await roomRef.current?.startAudio();
      setAudioBlocked(false);
    } catch {
      setStatus(
        "Audio is still blocked by the system. Check your sound settings.",
      );
    }
  }

  function leaveCall() {
    stopRingtone();
    playCallEventSound("leave");
    onClose();
  }

  useEffect(() => {
    if (!activeCallId) return;
    const load = async () => {
      const controlsResult = await supabase
        .from("call_participant_controls")
        .select("user_id,hand_raised,deafened,updated_at")
        .eq("call_id", activeCallId);
      setParticipantControls(controlsResult.data || []);
    };
    supabase.from("call_participant_controls").upsert({
      call_id: activeCallId,
      user_id: user.id,
      hand_raised: handRaised,
      deafened,
      updated_at: new Date().toISOString(),
    });
    load();
    const channel = supabase
      .channel(`call-controls-${activeCallId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "call_participant_controls",
          filter: `call_id=eq.${activeCallId}`,
        },
        load,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [activeCallId, user.id]);

  useEffect(() => {
    if (!activeCallId) return undefined;
    const loadQueue = async () => {
      const { data } = await supabase
        .from("call_speaker_queue")
        .select("user_id,position,joined_at")
        .eq("call_id", activeCallId)
        .order("position");
      setSpeakerQueue(data || []);
      setQueuedToSpeak(
        Boolean((data || []).some((item) => item.user_id === user.id)),
      );
    };
    loadQueue();
    const channel = supabase
      .channel(`speaker-queue-${activeCallId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "call_speaker_queue",
          filter: `call_id=eq.${activeCallId}`,
        },
        loadQueue,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [activeCallId, user.id]);

  useEffect(() => {
    if (
      conversation.type !== "community" ||
      conversation.channelKind !== "stage" ||
      conversation.canPublish !== false
    )
      return undefined;
    const checkGrant = async () => {
      const { data } = await supabase
        .from("community_stage_speaker_grants")
        .select("user_id")
        .eq("channel_id", conversation.id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (data)
        setStatus(
          "Speaker access granted. Leave and rejoin this stage to turn on your microphone.",
        );
    };
    checkGrant();
    const channel = supabase
      .channel(`stage-speaker-grant-${conversation.id}-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "community_stage_speaker_grants",
          filter: `channel_id=eq.${conversation.id}`,
        },
        checkGrant,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [
    conversation.type,
    conversation.channelKind,
    conversation.canPublish,
    conversation.id,
    user.id,
  ]);

  async function toggleSpeakerQueue() {
    if (queuedToSpeak)
      await supabase
        .from("call_speaker_queue")
        .delete()
        .eq("call_id", activeCallId)
        .eq("user_id", user.id);
    else {
      const { count } = await supabase
        .from("call_speaker_queue")
        .select("user_id", { count: "exact", head: true })
        .eq("call_id", activeCallId);
      await supabase.from("call_speaker_queue").upsert({
        call_id: activeCallId,
        user_id: user.id,
        position: Number(count || 0) + 1,
      });
    }
    if (
      conversation.type === "community" &&
      conversation.channelKind === "stage" &&
      conversation.canPublish === false
    )
      await supabase
        .from("community_voice_participants")
        .update({
          requested_to_speak_at: queuedToSpeak ? null : new Date().toISOString(),
        })
        .eq("channel_id", conversation.id)
        .eq("user_id", user.id);
  }

  async function updateCallControl(changes) {
    await supabase.from("call_participant_controls").upsert({
      call_id: activeCallId,
      user_id: user.id,
      hand_raised: handRaised,
      deafened,
      ...changes,
      updated_at: new Date().toISOString(),
    });
  }

  useEffect(() => {
    const speaker = participants.find((participant) =>
      speaking.has(participant.identity),
    );
    window.desktop?.overlay?.update?.({
      call: {
        id: activeCallId,
        title: callTitle,
        connected,
        muted,
        deafened,
        speaking: speaker
          ? participantProfile(speaker, speaker === participants[0]).username
          : "",
        participants: participants.length,
      },
    });
  }, [
    activeCallId,
    callTitle,
    connected,
    muted,
    deafened,
    participants,
    speaking,
  ]);

  useEffect(
    () =>
      window.desktop?.overlay?.onCommand?.(async (command) => {
        if (command?.type === "toggle-mic") await toggleMic();
        if (command?.type === "toggle-deafen") {
          const next = !deafened;
          setDeafened(next);
          roomRef.current?.remoteParticipants.forEach((participant) =>
            participant.audioTrackPublications.forEach((publication) =>
              publication.audioTrack?.setVolume(next ? 0 : 1),
            ),
          );
          await updateCallControl({ deafened: next });
        }
      }),
    [deafened, muted, activeCallId],
  );

  useEffect(() => () => window.desktop?.overlay?.update?.({ call: null }), []);

  if (minimized) {
    const active =
      participants.find((participant) => speaking.has(participant.identity)) ||
      participants[0];
    const compactProfile = active
      ? participantProfile(active, active === participants[0])
      : {
          username: callTitle,
          avatar: conversation.person?.avatar || conversation.avatar || "",
        };
    return (
      <button
        type="button"
        className={`compact-call-cube${active && speaking.has(active.identity) ? " speaking" : ""}`}
        style={{ left: compactPosition.x, top: compactPosition.y }}
        onPointerDown={beginCompactDrag}
        onPointerMove={moveCompactCall}
        onPointerUp={finishCompactDrag}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        aria-label={`Return to ${callTitle} call`}
        title="Drag to move · click to reopen"
      >
        <Avatar profile={compactProfile} size={58} />
        <span>
          <Phone /> {connected ? duration : "Connecting"}
        </span>
      </button>
    );
  }

  if (!joinRequested) {
    return (
      <div className="call-overlay">
        <section
          className="call-panel call-lobby"
          aria-label={`${callTitle} call lobby`}
        >
          <header className="call-header">
            <div>
              <span className="eyebrow">Voice check</span>
              <h2>Ready to join {callTitle}?</h2>
            </div>
          </header>
          <div className="call-lobby-mic">
            <Mic />
            <div>
              <strong>Microphone test</strong>
              <p>{micTest.message}</p>
              <span className="mic-level">
                <i style={{ width: `${micTest.level}%` }} />
              </span>
            </div>
          </div>
          <div className="call-camera-preview">
            {cameraPreview && (
              <video
                ref={cameraPreviewRef}
                autoPlay
                playsInline
                muted
                style={{ transform: mirrorPreview ? "scaleX(-1)" : "none" }}
              />
            )}
            {!cameraPreview && <p>Camera preview is off. Nothing is being transmitted.</p>}
            <div><button type="button" className="button secondary" onClick={toggleCameraPreview}>{cameraPreview ? <VideoOff /> : <Video />} {cameraPreview ? "Close preview" : "Preview camera"}</button>{cameraPreview && <label className="check-field"><input type="checkbox" checked={mirrorPreview} onChange={(event) => setMirrorPreview(event.target.checked)}/><span>Mirror my preview</span></label>}</div>
          </div>
          <div className="call-processing-summary">
            <span>
              Noise suppression{" "}
              {callPreferences.noiseSuppression !== false ? "on" : "off"}
            </span>
            <span>
              Echo cancellation{" "}
              {callPreferences.echoCancellation !== false ? "on" : "off"}
            </span>
            <span>
              Automatic gain{" "}
              {callPreferences.autoGainControl !== false ? "on" : "off"}
            </span>
          </div>
          <div className="modal-actions">
            <button className="button ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="button secondary"
              disabled={micTest.running}
              onClick={testMicrophone}
            >
              {micTest.running ? "Testing…" : "Test microphone"}
            </button>
            <button
              className="button primary"
              onClick={() => setJoinRequested(true)}
            >
              <Phone /> Join call
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="call-overlay">
      <section className="call-panel" aria-label={`${callTitle} voice call`}>
        <div className="call-glow" />
        <header className="call-header">
          <div>
            <span className="eyebrow">
              {conversation.type === "community"
                ? conversation.channelKind === "stage"
                  ? "Community stage"
                  : "Community room"
                : conversation.type === "group"
                  ? "Group"
                  : "Private"} voice
              channel
            </span>
            <h2>{callTitle}</h2>
          </div>
          <div
            className={connected ? "call-connection online" : "call-connection"}
          >
            <Wifi />
            <span>{connected ? duration : "Connecting"}</span>
          </div>
          <button
            className="call-minimize"
            type="button"
            onClick={() => setMinimized(true)}
            title="Minimize call"
          >
            <Minimize2 />
          </button>
        </header>

        <div className="call-status" role="status">
          {status}
        </div>
        {audioBlocked && (
          <button className="call-audio-warning" onClick={enableAudio}>
            <VolumeX /> Click to turn call audio on
          </button>
        )}

        {connected && (
          <section
            className="call-preference-row"
            aria-label="Call preferences"
          >
            <label className="call-push-to-talk">
              <input
                type="checkbox"
                checked={pushToTalk}
                onChange={(event) => changePushToTalk(event.target.checked)}
              />
              <span>Push to talk</span>
              <small>Hold {pushToTalkLabel}</small>
            </label>
            <small>Audio devices can be changed in Settings.</small>
            <label className="call-device-select"><span>Microphone</span><select value={inputDevice} onChange={(event) => switchCallDevice("audioinput", event.target.value)}><option value="">System default</option>{mediaDevices.filter((device) => device.kind === "audioinput").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}</select></label>
            <label className="call-device-select"><span>Speakers</span><select value={outputDevice} onChange={(event) => switchCallDevice("audiooutput", event.target.value)}><option value="">System default</option>{mediaDevices.filter((device) => device.kind === "audiooutput").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}</select></label>
          </section>
        )}

        {screens.length > 0 && (
          <div className="call-screen-grid">
            {screens.map((item) => (
              <ScreenShareTile
                item={item}
                callId={activeCallId}
                userId={user.id}
                key={item.key}
              />
            ))}
          </div>
        )}
        {cameras.length > 0 && <div className="call-camera-grid">{cameras.map((item) => <CameraTile item={item} key={item.key}/>)}</div>}

        <div className="call-participants">
          {participants.map((participant, index) => {
            const local = index === 0;
            const profile = participantProfile(participant, local);
            const micPublication = participant.getTrackPublication?.(
              Track.Source.Microphone,
            );
            const isMuted =
              Boolean(micPublication?.isMuted) || (local && muted);
            const isSpeaking = speaking.has(participant.identity);
            const quality =
              qualities[participant.identity] ||
              (connected ? "good" : "unknown");
            const callControl = participantControls.find(
              (item) => item.user_id === participant.identity,
            );
            return (
              <article
                className={`call-participant${isSpeaking ? " speaking" : ""}${isMuted ? " muted" : ""}`}
                key={participant.identity || "local"}
              >
                <div className="call-avatar-wrap">
                  <Avatar profile={profile} size={72} />
                  <span className="call-speaking-ring" />
                  {isMuted && (
                    <span className="call-mute-badge">
                      <MicOff />
                    </span>
                  )}
                  {callControl?.hand_raised && (
                    <span className="call-hand-badge" title="Hand raised">
                      <Hand />
                    </span>
                  )}
                </div>
                <strong>
                  {profile.username}
                  {local ? " (you)" : ""}
                </strong>
                <span
                  className={`call-quality ${quality}`}
                  title={`${profile.username} connection quality`}
                >
                  {quality === "poor" || quality === "lost" ? (
                    <WifiOff />
                  ) : (
                    <Wifi />
                  )}
                  {quality === "excellent"
                    ? "Excellent"
                    : quality === "good"
                      ? "Good"
                      : quality === "poor"
                        ? "Poor connection"
                        : quality === "lost"
                          ? "Connection lost"
                          : "Checking"}
                </span>
                {callControl?.deafened && (
                  <small className="call-deafened-label">
                    <Headphones /> Deafened
                  </small>
                )}
                {speakerQueue.some(
                  (item) => item.user_id === participant.identity,
                ) && (
                  <small className="call-speaker-position">
                    Speaker #
                    {speakerQueue.findIndex(
                      (item) => item.user_id === participant.identity,
                    ) + 1}
                  </small>
                )}
                {!local && (
                  <label
                    className="call-volume"
                    title={`${profile.username} volume`}
                  >
                    {(volumes[participant.identity] ?? 1) === 0 ? (
                      <VolumeX />
                    ) : (
                      <Volume2 />
                    )}
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={Math.round(
                        (volumes[participant.identity] ?? 1) * 100,
                      )}
                      onChange={(event) =>
                        changeVolume(participant.identity, event.target.value)
                      }
                    />
                  </label>
                )}
              </article>
            );
          })}
        </div>

        <div className="participant-count">
          <Users /> {participants.length || 1} connected
        </div>
        <footer className="call-actions">
          <button
            className={deafened ? "call-button active" : "call-button"}
            disabled={!connected}
            onClick={async () => {
              const next = !deafened;
              if (next) mutedBeforeDeafenRef.current = muted;
              setDeafened(next);
              audioElementsRef.current.forEach((audio) => {
                audio.muted = next;
              });
              const microphoneEnabled = next
                ? false
                : !mutedBeforeDeafenRef.current;
              await roomRef.current?.localParticipant.setMicrophoneEnabled(
                microphoneEnabled,
              );
              setMuted(!microphoneEnabled);
              await updateCallControl({ deafened: next });
            }}
            title="Deafen incoming call audio"
          >
            <Headphones />
            <span>{deafened ? "Undeafen" : "Deafen"}</span>
          </button>
          <button
            className={handRaised ? "call-button active" : "call-button"}
            disabled={!connected}
            onClick={async () => {
              const next = !handRaised;
              setHandRaised(next);
              await updateCallControl({ hand_raised: next });
            }}
            title="Raise your hand"
          >
            <Hand />
            <span>{handRaised ? "Lower hand" : "Raise hand"}</span>
          </button>
          <button
            className={queuedToSpeak ? "call-button active" : "call-button"}
            disabled={!connected}
            onClick={toggleSpeakerQueue}
            title="Join the speaking line"
          >
            <Users />
            <span>{queuedToSpeak ? "Leave queue" : "Speaker queue"}</span>
          </button>
          <button
            className={muted ? "call-button active" : "call-button"}
            disabled={
              !connected ||
              Boolean(busyControl) ||
              pushToTalk ||
              conversation.canPublish === false
            }
            onClick={toggleMic}
            title={
              conversation.canPublish === false
                ? "Stage audience members listen until a moderator grants speaker access"
                : muted
                  ? "Unmute microphone"
                  : "Mute microphone"
            }
          >
            {muted ? <MicOff /> : <Mic />}
            <span>{muted ? "Unmute" : "Mute"}</span>
          </button>
          <button
            className={cameraEnabled ? "call-button active" : "call-button"}
            disabled={!connected || Boolean(busyControl) || conversation.canPublish === false}
            onClick={toggleCamera}
            title={cameraEnabled ? "Turn camera off" : "Turn camera on"}
          >
            {cameraEnabled ? <Video /> : <VideoOff />}
            <span>{cameraEnabled ? "Camera off" : "Camera on"}</span>
          </button>
          <button className="call-button" disabled={!connected || Boolean(busyControl)} onClick={() => notifyCallRecipients("invite")} title="Invite conversation members"><UserPlus /><span>Invite member</span></button>
          <button className="call-button" disabled={!connected || Boolean(busyControl)} onClick={() => notifyCallRecipients("redial")} title="Ring conversation members again"><PhoneCall /><span>Redial</span></button>
          <button
            className={sharing ? "call-button sharing" : "call-button"}
            disabled={
              !connected ||
              Boolean(busyControl) ||
              conversation.canPublish === false
            }
            onClick={toggleShare}
            title={sharing ? "Stop sharing" : "Share a screen or window"}
          >
            <MonitorUp />
            <span>{sharing ? "Stop sharing" : "Share screen"}</span>
          </button>
          <button
            className="call-button hangup"
            onClick={leaveCall}
            title="Leave call"
          >
            <PhoneOff />
            <span>Leave</span>
          </button>
        </footer>
      </section>

      {sources && (
        <div
          className="call-source-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Choose what to share"
        >
          <section className="call-source-picker">
            <header>
              <div>
                <span className="eyebrow">Screen sharing</span>
                <h3>Choose what to share</h3>
              </div>
              <button
                onClick={() => setSources(null)}
                title="Cancel screen sharing"
              >
                <X />
              </button>
            </header>
            {sourceError && (
              <div className="inline-message error">{sourceError}</div>
            )}
            {selectedSource && <section className="call-source-confirm"><div className="call-source-boundary"><img src={selectedSource.thumbnail} alt={`Preview of ${selectedSource.name}`}/><span>Only this {selectedSource.kind === "screen" ? "screen" : "window"} will be shared</span></div><div><strong>{selectedSource.name}</strong><p>{selectedSource.display ? `${selectedSource.display.width} × ${selectedSource.display.height}` : "Window preview"}{selectedSource.display && selectedSource.display.width < 1280 ? " · Text may be difficult for viewers to read at this resolution." : ""}</p><button type="button" className="button primary" disabled={busyControl === "share"} onClick={() => beginShare(selectedSource.id)}>Start sharing this {selectedSource.kind}</button></div></section>}
            <div className="call-source-grid">
              {sources.map((source) => (
                <button
                  key={source.id}
                  className={selectedSource?.id === source.id ? "selected" : ""}
                  onClick={() => setSelectedSource(source)}
                  disabled={busyControl === "share"}
                >
                  <span className="call-source-preview">
                    {source.thumbnail ? (
                      <img src={source.thumbnail} alt="" />
                    ) : (
                      <Monitor />
                    )}
                  </span>
                  <span className="call-source-name">
                    {source.icon && <img src={source.icon} alt="" />}
                    <strong>{source.name}</strong>
                    <small>
                      {source.kind === "screen" ? "Entire screen" : "Window"}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function MessageRequestLauncher({ user, profile, onChanged, onNotice }) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [states, setStates] = useState({});
  async function show() {
    setOpen(true);
    try {
      const [profiles, conversations, requests, friendships] =
        await Promise.all([
          getProfiles("id,username,avatar,rank,last_seen"),
          getConversations(user.id),
          supabase
            .from("dm_requests")
            .select("sender_id,recipient_id,status")
            .eq("status", "Pending"),
          supabase
            .from("friendships")
            .select("requester_id,addressee_id,status")
            .eq("status", "accepted"),
        ]);
      setPeople(profiles.filter((person) => person.id !== user.id));
      const next = {};
      conversations.forEach((item) => {
        next[item.person?.id] = "open";
      });
      (requests.data || []).forEach((item) => {
        if (item.sender_id === user.id) next[item.recipient_id] = "outgoing";
        if (item.recipient_id === user.id) next[item.sender_id] = "incoming";
      });
      (friendships.data || []).forEach((item) => {
        const other =
          item.requester_id === user.id ? item.addressee_id : item.requester_id;
        if (!next[other]) next[other] = "friend";
      });
      setStates(next);
    } catch (error) {
      onNotice(error.message);
    }
  }
  async function choose(person) {
    setBusy(person.id);
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) throw new Error(blocked);
      const result = await requestConversation(user, profile, person);
      if (result.conversationId)
        onNotice(`Your conversation with ${person.username} is ready.`);
      else if (result.pendingIncoming)
        onNotice("This person already sent you a request. Accept it below.");
      else if (result.pendingOutgoing)
        onNotice("You already sent this person a message request.");
      else onNotice(`Message request sent to ${person.username}.`);
      setOpen(false);
      await onChanged();
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy("");
    }
  }
  const shown = people.filter((person) =>
    `${person.username || ""} ${person.rank || ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <button className="button primary" onClick={show}>
        <Plus />
        Request to DM
      </button>
      {open && (
        <Modal title="New Conversation" onClose={() => setOpen(false)}>
          <p className="modal-copy">
            Choose a crew member. If you do not already share a conversation,
            they will receive a message request.
          </p>
          <div className="conversation-search request-search">
            <Search />
            <input
              autoFocus
              placeholder="Search crew members..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="crew-picker">
            {shown.map((person) => (
              <button
                disabled={busy === person.id}
                onClick={() => choose(person)}
                key={person.id}
              >
                <Avatar profile={person} />
                <span>
                  <strong>{person.username || "Crew member"}</strong>
                  <small>{person.rank || "Crew Member"}</small>
                </span>
                <em>
                  {busy === person.id
                    ? "Opening…"
                    : states[person.id] === "open"
                      ? "Open conversation"
                      : states[person.id] === "outgoing"
                        ? "Request sent"
                        : states[person.id] === "incoming"
                          ? "Review request"
                          : states[person.id] === "friend"
                            ? "Message friend"
                            : "Request to DM"}
                </em>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

// Keep the selected conversation mounted while navigating between panes.
function useConversationPane(routeId) {
  const [pane, setPane] = useState(routeId ? "chat" : "list");
  const layoutRef = useRef(null);
  useEffect(() => {
    if (routeId) setPane("chat");
  }, [routeId]);
  const pendingFocus = useRef(null);
  // React may render group details asynchronously. Wait for the visible
  // target after the pane transition instead of focusing a hidden control.
  useEffect(() => {
    if (!pendingFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const target = pendingFocus.current?.map((selector) =>
        layoutRef.current?.querySelector(selector),
      ).find((element) => element?.getClientRects().length);
      if (target) {
        target.focus({ preventScroll: true });
        pendingFocus.current = null;
      }
    });
    return () => cancelAnimationFrame(frame);
  });
  function navigate(next, selectors) {
    pendingFocus.current = selectors;
    setPane(next);
  }
  return {
    pane, layoutRef,
    openChat() {
      navigate("chat", [".conversation-back"]);
    },
    openList() {
      navigate("list", [".conversation.active", ".conversation-search input"]);
    },
    openMembers() {
      navigate("members", [".members-back"]);
    },
  };
}

function DirectMessagesPage({
  user,
  profile,
  initialPerson,
  route,
  onRouteConsumed,
  onShowGroups,
  onNavigate,
}) {
  const navigationPane = useConversationPane(route?.conversation || initialPerson?.id);
  const [conversations, setConversations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [archives, setArchives] = useState([]);
  const [recentConversationIds, setRecentConversationIds] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [, setReadRevision] = useState(0);
  const [replying, setReplying] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);
  const [slowUntil, setSlowUntil] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const dmBurstRef = useRef(new Map());
  useEffect(() => {
    setSelectionMode(false);
    setSelectedMessageIds([]);
  }, [selected?.id]);
  useEffect(() => {
    if (!notice) return;
    window.dispatchEvent(
      new CustomEvent("crewdeck-toast", {
        detail: {
          title: "Messages",
          message: notice,
          tone: /failed|unable|error|blocked|could not|invalid|denied/i.test(notice) ? "error" : "success",
        },
      }),
    );
  }, [notice]);
  const endRef = useRef();
  const [conversationFeatures, reloadConversationFeatures] =
    useConversationFeatures("dm", selected?.id, user.id);
  useEffect(() => {
    setSlowUntil(
      selected ? dmBurstRef.current.get(selected.id)?.blockedUntil || 0 : 0,
    );
  }, [selected?.id]);
  useEffect(() => {
    const refresh = () => setReadRevision((value) => value + 1);
    window.addEventListener("message-reads", refresh);
    return () => window.removeEventListener("message-reads", refresh);
  }, []);
  async function loadAll() {
    try {
      const [items, pending, savedArchives, recentIds] = await Promise.all([
        getConversations(user.id),
        getMessageRequests(user.id),
        getConversationArchives(user.id),
        getRecentConversationIds(user.id, "dm"),
      ]);
      setConversations(items);
      setRequests(pending);
      setArchives(
        savedArchives.filter((item) => item.conversation_kind === "dm"),
      );
      setRecentConversationIds(recentIds);
      setSelected((current) =>
        current
          ? items.find((x) => x.id === current.id) || items[0] || null
          : items[0] || null,
      );
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    loadAll();
    const channel = supabase
      .channel(`desktop-messages-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dm_requests" },
        loadAll,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dm_conversations" },
        loadAll,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [user.id]);
  useEffect(() => {
    if (!initialPerson) return;
    (async () => {
      setNotice("");
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) return setNotice(blocked);
      try {
        const result = await requestConversation(user, profile, initialPerson);
        if (result.conversationId) {
          await loadAll();
          const items = await getConversations(user.id);
          setSelected(
            items.find((x) => x.id === result.conversationId) || null,
          );
        } else if (result.pendingIncoming)
          setNotice("This person already sent you a request. Accept it below.");
        else if (result.pendingOutgoing)
          setNotice("You already sent this person a message request.");
        else setNotice("Message request sent.");
      } catch (e) {
        setNotice(e.message);
      }
    })();
  }, [initialPerson?.id]);
  async function removeConversation() {
    if (!selected) return;
    const approved = await confirmInApp(
      `This permanently deletes your conversation with ${selected.person?.username || "this crew member"} and all of its messages for both people.`,
      {
        title: "Delete this conversation?",
        confirmLabel: "Delete conversation",
      },
    );
    if (!approved) return;
    try {
      await deleteDirectConversation(selected.id);
      setSelected(null);
      setMessages([]);
      setReplying(null);
      await loadAll();
      setNotice("Conversation deleted.");
    } catch (exception) {
      setNotice(exception.message || "The conversation could not be deleted.");
    }
  }
  useEffect(() => {
    if (!route?.conversation || !conversations.length) return;
    const found = conversations.find((x) => x.id === route.conversation);
    if (found) {
      setSelected(found);
      if (route.call || route.startCall) {
        window.dispatchEvent(
          new CustomEvent("crewdeck-open-call", {
            detail: {
              conversation: {
                ...found,
                meName: profile.username,
                meAvatar: profile.avatar,
              },
              requestedCallId: route.call || crypto.randomUUID(),
            },
          }),
        );
        onRouteConsumed?.();
      }
    }
  }, [
    route?.conversation,
    route?.call,
    route?.startCall,
    conversations.length,
  ]);
  useEffect(() => {
    if (!selected) {
      setMessages([]);
      return;
    }
    saveConversationPreference(user.id, "dm", selected.id, {
      recently_viewed_at: new Date().toISOString(),
    })
      .then(() =>
        setRecentConversationIds((current) => [
          selected.id,
          ...current.filter((id) => id !== selected.id),
        ].slice(0, 5)),
      )
      .catch(() => {});
    let live = true;
    markConversationRead(selected.id, false, selected.updated_at);
    getMessages(selected.id)
      .then((rows) => live && setMessages(rows))
      .catch((e) => setError(e.message));
    const channel = supabase
      .channel(`desktop-dm-${selected.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "dm_messages",
          filter: `conversation_id=eq.${selected.id}`,
        },
        async () => {
          const rows = await getMessages(selected.id);
          if (live) setMessages(rows);
        },
      )
      .subscribe();
    return () => {
      live = false;
      supabase.removeChannel(channel);
    };
  }, [selected?.id]);
  useEffect(() => {
    scrollMessageStream(endRef);
  }, [messages.length]);
  useEffect(() => {
    if (!route?.message || !messages.some((item) => item.id === route.message))
      return;
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-nav-message="${CSS.escape(route.message)}"]`)
        ?.scrollIntoView({ block: "center" }),
    );
  }, [route?.message, messages.length]);
  useEffect(() => {
    const last = messages.at(-1);
    if (selected?.id && last)
      markMessageRead("dm", selected.id, last.id, user.id).catch(() => {});
  }, [selected?.id, messages.at(-1)?.id, user.id]);
  const visible = useMemo(() => {
    const archived = new Set(
      archives
        .filter((item) => item.archived_at)
        .map((item) => item.conversation_id),
    );
    return conversations.filter(
      (x) =>
        archived.has(x.id) === showArchived &&
        x.person?.username?.toLowerCase().includes(query.toLowerCase()),
    );
  }, [conversations, query, archives, showArchived]);
  const recentConversations = useMemo(
    () =>
      recentConversationIds
        .map((id) => conversations.find((item) => item.id === id))
        .filter(Boolean),
    [recentConversationIds, conversations],
  );
  useEffect(() => {
    if (selected && !visible.some((item) => item.id === selected.id))
      setSelected(visible[0] || null);
  }, [showArchived, archives, query]);
  async function changeArchive(conversationId, archived, autoDays = null) {
    await setConversationArchive("dm", conversationId, archived, autoDays);
    await loadAll();
    setNotice(archived ? "Conversation archived." : "Conversation restored.");
  }
  const byId = useMemo(
    () => Object.fromEntries(messages.map((x) => [x.id, x])),
    [messages],
  );
  const unreadNavigation = useUnreadNavigation({
    kind: "dm",
    conversationId: selected?.id,
    messages,
    userId: user.id,
  });
  useEffect(() => {
    if (!selected?.id || !messages.length) return undefined;
    const timer = setTimeout(
      () => unreadNavigation.markCurrentRead().catch(() => {}),
      1800,
    );
    return () => clearTimeout(timer);
  }, [selected?.id, messages.at(-1)?.id]);
  async function respond(request, status) {
    try {
      const id = await respondToMessageRequest(
        request,
        user.id,
        status,
        profile.username,
      );
      await loadAll();
      if (id) {
        const items = await getConversations(user.id);
        setSelected(items.find((x) => x.id === id) || null);
      }
      setNotice(
        status === "Accepted"
          ? "Message request accepted."
          : "Message request declined.",
      );
    } catch (e) {
      setNotice(e.message);
    }
  }
  async function send(e, delivery = {}) {
    e.preventDefault();
    const input = e.currentTarget.elements.message;
    const content = String(delivery.content || input?.value || "").trim();
    if (!content || !selected) return;
    const burst = dmBurstRef.current.get(selected.id);
    if ((burst?.blockedUntil || 0) > Date.now()) {
      setSlowUntil(burst.blockedUntil);
      return false;
    }
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) {
        setNotice(blocked);
        return false;
      }
      if (delivery.sendAt) {
        await scheduleConversationMessage({
          kind: "dm",
          conversationId: selected.id,
          userId: user.id,
          content,
          sendAt: delivery.sendAt,
          silent: delivery.silent,
        });
        setNotice(
          `Message scheduled for ${new Date(delivery.sendAt).toLocaleString()}.`,
        );
        setReplying(null);
        return true;
      }
      const sent = await sendMessage(
        selected.id,
        user.id,
        selected.person.id,
        content,
        replying?.id || null,
        delivery.silent,
        "text",
        delivery.expiresInMinutes,
        null,
        delivery.mentionIds || [],
        delivery.broadcastKind || null,
      );
      setMessages((rows) =>
        rows.some((row) => row.id === sent.id) ? rows : [...rows, sent],
      );
      const nextBurst = recordDirectMessageBurst(
        burst?.history || [],
        Date.now(),
      );
      dmBurstRef.current.set(selected.id, nextBurst);
      setSlowUntil(nextBurst.blockedUntil);
      setReplying(null);
    } catch (x) {
      setNotice(x.message);
      return false;
    }
  }
  async function remove(item) {
    await deleteMessage(item.id, user.id);
    setMessages((rows) => rows.filter((x) => x.id !== item.id));
    setReplying((current) => (current?.id === item.id ? null : current));
  }
  async function sendAttachment(attachments, delivery = {}) {
    if (!selected) return;
    let sent = null;
    const staged = [];
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) throw new Error(blocked);
      for (const attachment of attachments) {
        staged.push(
          await uploadMessageAttachment({
            kind: "dm",
            conversationId: selected.id,
            file: attachment.file,
            durationSeconds: attachment.durationSeconds,
            isSpoiler: attachment.isSpoiler,
            onProgress: (progress) =>
              delivery.onProgress?.(attachment.uploadId, progress),
          }),
        );
      }
      const first = attachments[0];
      const voice =
        attachments.length === 1 &&
        first.file.type.startsWith("audio/") &&
        first.durationSeconds;
      sent = await sendMessage(
        selected.id,
        user.id,
        selected.person.id,
        delivery.content ||
          (voice
            ? "Voice message"
            : attachments.length > 1
              ? `${attachments.length} attachments`
              : "Attachment"),
        replying?.id || null,
        delivery.silent,
        voice
          ? "voice"
          : first.file.type.startsWith("image/")
            ? "image"
            : first.file.type.startsWith("video/")
              ? "video"
              : "file",
        delivery.expiresInMinutes,
        staged.map((item) => item.id),
        delivery.mentionIds || [],
        delivery.broadcastKind || null,
      );
      setMessages((rows) =>
        rows.some((row) => row.id === sent.id) ? rows : [...rows, sent],
      );
      setReplying(null);
      await reloadConversationFeatures();
      setNotice(
        voice
          ? "Voice message sent."
          : `${attachments.length} file${attachments.length === 1 ? "" : "s"} shared.`,
      );
      return true;
    } catch (error) {
      if (sent?.id) await deleteMessage(sent.id, user.id).catch(() => {});
      await Promise.allSettled(
        staged.map((item) => removeStagedMessageAttachment(item.id)),
      );
      setNotice(error.message);
      attachments.forEach((attachment) =>
        delivery.onProgress?.(attachment.uploadId, 0, false),
      );
      return false;
    }
  }
  async function refreshMessages() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await loadAll();
      if (selected) setMessages(await getMessages(selected.id));
      setNotice("Messages refreshed.");
    } catch (exception) {
      setNotice(exception.message);
    } finally {
      setRefreshing(false);
    }
  }
  if (loading)
    return (
      <div className="page">
        <Loading />
      </div>
    );
  if (error)
    return (
      <div className="page">
        <ErrorState message={error} retry={loadAll} />
      </div>
    );
  return (
    <div className="page messages-page">
      <PageHeader
        eyebrow="Crew comms"
        title="Messages"
        description="Private conversations, requests, replies, editing, and voice calls."
        action={
          <div className="header-actions">
            <button
              className="icon-button refresh-button"
              title="Refresh messages"
              onClick={refreshMessages}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              <RefreshCw className={refreshing ? "spin" : ""} />
            </button>
            <button
              className="button ghost"
              onClick={() => markAllConversationsRead(conversations, false)}
            >
              <CheckCheck /> Mark all read
            </button>
            <MessageRequestLauncher
              user={user}
              profile={profile}
              onChanged={loadAll}
              onNotice={setNotice}
            />
          </div>
        }
      />
      <div className="message-mode-tabs">
        <button className="active">DM Messages</button>
        <button onClick={onShowGroups}>Group Messages</button>
        <button
          className={showArchived ? "active" : ""}
          onClick={() => setShowArchived((value) => !value)}
        >
          {showArchived ? <ArchiveRestore /> : <Archive />}{" "}
          {showArchived ? "Back to active" : "Archived"}
        </button>
      </div>
      {requests.length > 0 && (
        <section className="panel request-panel">
          <h3>Message requests ({requests.length})</h3>
          {requests.map((request) => (
            <div className="message-request" key={request.id}>
              <Avatar profile={request.person} />
              <span>
                <strong>{request.person?.username || "Crew member"}</strong>
                <small>Wants to start a conversation</small>
              </span>
              <button
                className="button secondary"
                onClick={() => respond(request, "Accepted")}
              >
                <Check />
                Accept
              </button>
              <button
                className="button ghost"
                onClick={() => respond(request, "Declined")}
              >
                <X />
                Decline
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="messages-layout" ref={navigationPane.layoutRef} data-pane={selected ? navigationPane.pane : "list"}>
        <aside className="panel conversation-list">
          {recentConversations.length > 0 && !query && !showArchived && (
            <nav
              className="recent-conversations-ribbon"
              aria-label="Recently viewed conversations"
            >
              <span><History /> Recent</span>
              <div>
                {recentConversations.map((item) => (
                  <button
                    type="button"
                    key={`recent-dm-${item.id}`}
                    className={selected?.id === item.id ? "active" : ""}
                    onClick={() => { setSelected(item); navigationPane.openChat(); }}
                    title={item.person?.username || "Crew member"}
                  >
                    <Avatar profile={item.person} size={28} />
                    <span>{item.person?.username || "Crew member"}</span>
                  </button>
                ))}
              </div>
            </nav>
          )}
          <div className="conversation-search">
            <Search />
            <input
              placeholder="Search conversations"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="conversation-items">
            {visible.map((item) => {
              const online =
                item.person?.last_seen &&
                Date.now() - new Date(item.person.last_seen).getTime() < 120000;
              return (
                <button
                  className={
                    selected?.id === item.id
                      ? "conversation active"
                      : "conversation"
                  }
                  onClick={() => { setSelected(item); navigationPane.openChat(); }}
                  key={item.id}
                >
                  <Avatar profile={item.person} />
                  <span>
                    <strong>{item.person?.username || "Crew member"}</strong>
                    <small
                      className={`presence-chip ${online ? "online" : "offline"}`}
                    >
                      <i /> {online ? "Online" : "Offline"}
                    </small>
                  </span>
                  {conversationUnreadCount(item.id, false) > 0 && (
                    <b className="conversation-unread">
                      {conversationUnreadCount(item.id, false)}
                    </b>
                  )}
                </button>
              );
            })}
          </div>
        </aside>
        <section className="panel chat-panel">
          {selected ? (
            <>
              <header className="chat-header">
                <button type="button" className="conversation-back" onClick={navigationPane.openList} aria-label="Back to conversations"><ArrowLeft /> Back</button>
                <div className="card-person">
                  <Avatar profile={selected.person} />
                  <div>
                    <h3>{selected.person?.username || "Crew member"}</h3>
                    <div className="chat-identity-meta">
                      <span className="rank">
                        {selected.person?.rank || "Crew"}
                      </span>
                      <span
                        className={`presence-chip ${selected.person?.last_seen && Date.now() - new Date(selected.person.last_seen).getTime() < 120000 ? "online" : "offline"}`}
                      >
                        <i />
                        {selected.person?.last_seen &&
                        Date.now() -
                          new Date(selected.person.last_seen).getTime() <
                          120000
                          ? "Online"
                          : "Offline"}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="chat-header-actions">
                  <button
                    className={`icon-button ${selectionMode ? "active" : ""}`}
                    type="button"
                    title={selectionMode ? "Cancel message selection" : "Select messages"}
                    aria-label={selectionMode ? "Cancel message selection" : "Select messages"}
                    aria-pressed={selectionMode}
                    onClick={() => {
                      setSelectionMode((value) => !value);
                      setSelectedMessageIds([]);
                    }}
                  >
                    <ListChecks />
                  </button>
                  <button
                    className="icon-button"
                    title={
                      isMuted(selected.id, false)
                        ? "Unmute notifications"
                        : "Mute notifications"
                    }
                    onClick={() => {
                      setMuted(
                        selected.id,
                        false,
                        !isMuted(selected.id, false),
                      );
                      setReadRevision((value) => value + 1);
                    }}
                  >
                    {isMuted(selected.id, false) ? <BellOff /> : <BellRing />}
                  </button>
                  <button
                    className="icon-button call"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent("crewdeck-open-call", {
                          detail: {
                            conversation: {
                              ...selected,
                              meName: profile.username,
                              meAvatar: profile.avatar,
                            },
                          },
                        }),
                      )
                    }
                  >
                    <Phone />
                  </button>
                  <DirectActionsMenu
                    onDelete={removeConversation}
                    user={user}
                    conversationId={selected.id}
                    preference={conversationFeatures.preferences}
                    onPreferenceChanged={reloadConversationFeatures}
                    onNotice={setNotice}
                    archived={archives.some(
                      (item) =>
                        item.conversation_id === selected.id &&
                        item.archived_at,
                    )}
                    archivePreference={archives.find(
                      (item) => item.conversation_id === selected.id,
                    )}
                    onArchive={changeArchive}
                  />
                </div>
              </header>
              <div className="message-stream">
                <PinnedMessages
                  pins={conversationFeatures.pins}
                  onChanged={reloadConversationFeatures}
                />
                <div className={`message-bulk-toolbar ${selectionMode ? "active" : ""}`}>
                  <button
                    type="button"
                    className={selectionMode ? "active" : ""}
                    onClick={() => {
                      setSelectionMode((value) => !value);
                      setSelectedMessageIds([]);
                    }}
                  >
                    {selectionMode ? "Cancel selection" : "Select messages"}
                  </button>
                  {selectionMode && selectedMessageIds.length > 0 && (
                    <>
                      <span>{selectedMessageIds.length} selected</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const text = messages
                            .filter((item) => selectedMessageIds.includes(item.id))
                            .map((item) => item.content)
                            .join("\n\n");
                          await navigator.clipboard.writeText(text);
                          setNotice("Selected messages copied.");
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={
                          !messages.some(
                            (item) =>
                              selectedMessageIds.includes(item.id) &&
                              item.sender_id === user.id,
                          )
                        }
                        onClick={async () => {
                          const mine = messages.filter(
                            (item) =>
                              selectedMessageIds.includes(item.id) &&
                              item.sender_id === user.id,
                          );
                          if (
                            !mine.length ||
                            !(await confirmInApp(
                              `Delete ${mine.length} selected message${mine.length === 1 ? "" : "s"} you sent?`,
                              {
                                title: "Delete selected messages?",
                                confirmLabel: "Delete messages",
                                danger: true,
                              },
                            ))
                          )
                            return;
                          await Promise.all(mine.map((item) => remove(item)));
                          setSelectedMessageIds([]);
                          setSelectionMode(false);
                        }}
                      >
                        Delete mine
                      </button>
                    </>
                  )}
                </div>
                {messages.map((item, index) => {
                  const quoted = item.reply_to_id
                    ? byId[item.reply_to_id]
                    : null;
                  const startsDay =
                    index === 0 ||
                    messageDayKey(messages[index - 1].created_at) !==
                      messageDayKey(item.created_at);
                  return (
                    <div
                      className="message-with-divider"
                      key={item.id}
                      data-nav-message={item.id}
                    >
                      {startsDay && (
                        <MessageDayDivider value={item.created_at} />
                      )}
                      {unreadNavigation.firstUnreadId === item.id && (
                        <UnreadDivider />
                      )}
                      <div
                        className={
                          item.sender_id === user.id
                            ? "message mine"
                            : "message"
                        }
                        tabIndex={0}
                      >
                        {selectionMode && (
                          <label className="message-select-control">
                            <input
                              type="checkbox"
                              checked={selectedMessageIds.includes(item.id)}
                              onChange={(event) =>
                                setSelectedMessageIds((current) =>
                                  event.target.checked
                                    ? [...current, item.id]
                                    : current.filter((id) => id !== item.id),
                                )
                              }
                            />
                            <span className="sr-only">Select this message</span>
                          </label>
                        )}
                        <MessageSenderLine
                          person={
                            item.sender_id === user.id ? profile : selected.person
                          }
                          mine={item.sender_id === user.id}
                        />
                        <MessageReplyQuote
                          message={item}
                          messages={messages}
                          people={[profile, selected.person]}
                          mentions={unreadNavigation.mentions}
                        />
                        {item.forwarded_from_kind && (
                          <small className="forwarded-message-label">
                            Forwarded from{" "}
                            {item.forwarded_from_kind === "group"
                              ? "a group"
                              : "a direct message"}
                          </small>
                        )}
                        {(!conversationFeatures.attachments.some(
                          (attachment) => attachment.message_id === item.id,
                        ) ||
                          !["Attachment", "Voice message"].includes(
                            item.content,
                          )) && (
                          <>
                            <p>
                              <OnDemandTranslation
                                text={item.content}
                                mentions={unreadNavigation.mentions.filter(
                                  (mention) => mention.message_id === item.id,
                                )}
                                onNotice={setNotice}
                              />
                            </p>
                            <InternalLinkPreviews
                              content={item.content}
                              userId={user.id}
                              kind="dm"
                              conversationId={selected.id}
                              messageId={item.id}
                              onNavigate={onNavigate}
                              canDismiss={item.sender_id === user.id}
                            />
                          </>
                        )}
                        <div className="message-footer">
                          <time>
                            {formatMessageTimestamp(
                              item.created_at,
                              conversationFeatures.preferences?.timestamp_style,
                            )}
                            {item.expires_at
                              ? ` · expires ${new Date(item.expires_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                              : ""}
                          </time>
                          <div className="message-actions">
                            <button
                              onClick={() => setReplying(item)}
                              title="Reply" aria-label="Reply"
                            >
                              <Reply />
                            </button>
                            <button
                              onClick={() =>
                                unreadNavigation
                                  .markUnread(item)
                                  .catch((error) => setNotice(error.message))
                              }
                              title="Mark unread from here" aria-label="Mark unread from here"
                            >
                              <CheckCheck />
                            </button>
                            {item.sender_id === user.id && (
                              <>
                                <EditMessageButton
                                  message={item}
                                  userId={user.id}
                                  onSaved={(content) =>
                                    setMessages((rows) =>
                                      rows.map((row) =>
                                        row.id === item.id
                                          ? { ...row, content }
                                          : row,
                                      ),
                                    )
                                  }
                                />
                                <button
                                  className="delete"
                                  onClick={() => setDeleting(item)}
                                  title="Delete" aria-label="Delete"
                                >
                                  <Trash2 />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <MessageFeatureBar
                          kind="dm"
                          conversationId={selected.id}
                          message={item}
                          userId={user.id}
                          reactions={conversationFeatures.reactions}
                          receipts={conversationFeatures.receipts}
                          attachments={conversationFeatures.attachments}
                          mentions={unreadNavigation.mentions}
                          onChanged={reloadConversationFeatures}
                          onNotice={setNotice}
                        />
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
              <UnreadNavigator navigation={unreadNavigation} />
              {replying && (
                <div className="reply-bar">
                  <span>
                    Replying to:{" "}
                    <FormattedMessage>{replying.content}</FormattedMessage>
                  </span>
                  <button onClick={() => setReplying(null)} aria-label="Cancel reply">
                    <X />
                  </button>
                </div>
              )}
              <MessageComposer
                key={selected.id}
                id={selected.id}
                user={user}
                people={[selected.person]}
                placeholder={`Message ${selected.person?.username || "crew member"}`}
                onSend={send}
                onSendAttachment={sendAttachment}
                onNotice={setNotice}
                blockedUntil={slowUntil}
              />
            </>
          ) : (
            <Empty
              title="Choose a conversation"
              body="Select a conversation or use Request to DM."
            />
          )}
        </section>
      </div>
      {deleting && (
        <DeleteMessageDialog
          message={deleting}
          onClose={() => setDeleting(null)}
          onDelete={remove}
        />
      )}
    </div>
  );
}

function CreateGroupButton({ user, profile, onCreated, onNotice }) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState([]);
  const [inviteLinks, setInviteLinks] = useState([]);
  const [inviteDays, setInviteDays] = useState("7");
  const [inviteUses, setInviteUses] = useState("10");
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  async function show() {
    setOpen(true);
    try {
      setPeople(
        (await getProfiles("id,username,avatar,rank")).filter(
          (person) => person.id !== user.id,
        ),
      );
    } catch (error) {
      onNotice(error.message);
    }
  }
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) throw new Error(blocked);
      const form = new FormData(event.currentTarget);
      const members = people.filter((person) => selected.includes(person.id));
      const name = (
        String(form.get("name")).trim() ||
        [profile.username, ...members.map((person) => person.username)].join(
          ", ",
        )
      ).slice(0, 50);
      const id = await createGroupConversation(
        user.id,
        profile,
        selected,
        name,
        form.get("avatar"),
      );
      setOpen(false);
      setSelected([]);
      await onCreated(id);
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy(false);
    }
  }
  const shown = people.filter((person) =>
    person.username?.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <button className="button primary" onClick={show}>
        <Plus />
        New group
      </button>
      {open && (
        <Modal
          title="Start a group conversation"
          onClose={() => setOpen(false)}
        >
          <form className="stack-form" onSubmit={submit}>
            <p className="modal-copy">
              Bring at least 2 other crew members aboard. Your group can have up
              to 10 people total.
            </p>
            <Field label="Group name" hint="Uses member names if left blank">
              <input name="name" maxLength="50" />
            </Field>
            <Field label="Group picture · PNG, JPG, or WebP">
              <input
                name="avatar"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                required
              />
            </Field>
            <div className="conversation-search request-search">
              <Search />
              <input
                placeholder="Search crew members"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="group-picker">
              {shown.map((person) => (
                <label key={person.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(person.id)}
                    disabled={
                      !selected.includes(person.id) && selected.length >= 9
                    }
                    onChange={(event) =>
                      setSelected((ids) =>
                        event.target.checked
                          ? [...ids, person.id]
                          : ids.filter((id) => id !== person.id),
                      )
                    }
                  />
                  <Avatar profile={person} />
                  <span>
                    <strong>{person.username}</strong>
                    <small>{person.rank || "Crew Member"}</small>
                  </span>
                </label>
              ))}
            </div>
            <p className="micro-copy">
              {selected.length} selected ·{" "}
              {selected.length < 2 ? "choose at least 2" : "ready to create"}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button ghost"
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button
                className="button primary"
                disabled={busy || selected.length < 2}
              >
                {busy ? "Creating…" : "Create group"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function ManageGroupButton({
  group,
  user,
  onChanged,
  onNotice,
  menuItem = false,
  label = "Manage group",
  onClosed,
}) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState("");
  const members = Array.isArray(group?.members) ? group.members : [];
  function close() {
    setOpen(false);
    onClosed?.();
  }
  async function show() {
    setOpen(true);
    try {
      const [profiles, links] = await Promise.all([
        getProfiles("id,username,avatar,rank"),
        supabase
          .from("group_invite_links")
          .select("*")
          .eq("group_id", group.id)
          .is("revoked_at", null)
          .order("created_at", { ascending: false }),
      ]);
      setPeople(profiles);
      setInviteLinks(links.data || []);
    } catch (error) {
      onNotice(error.message);
    }
  }
  async function rename(event) {
    event.preventDefault();
    setBusy("name");
    try {
      const form = new FormData(event.currentTarget);
      await renameGroupConversation(group.id, user.id, form.get("name"));
      await updateGroupConversationSettings(group.id, user.id, {
        description: form.get("description"),
        welcome_message: form.get("welcome_message"),
        slow_mode_seconds: form.get("slow_mode_seconds"),
      });
      await onChanged();
      close();
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy("");
    }
  }
  async function picture(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy("picture");
    try {
      await changeGroupAvatar(group.id, user.id, file);
      await onChanged();
      close();
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy("");
      event.target.value = "";
    }
  }
  async function member(person, operation) {
    if (operation === "kick") {
      const approved = await confirmInApp(
        `${person.username} will lose access to this group conversation.`,
        {
          title: `Remove ${person.username}?`,
          confirmLabel: "Remove member",
        },
      );
      if (!approved) return;
    }
    setBusy(person.id);
    try {
      await manageGroupMember(group.id, person.id, operation, group.name);
      await onChanged();
      setPeople(await getProfiles("id,username,avatar,rank"));
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy("");
    }
  }
  async function role(person, nextRole) {
    setBusy(`role-${person.id}`);
    try {
      await changeGroupRole(group.id, person.id, nextRole);
      await onChanged();
    } catch (error) {
      onNotice(error.message);
    } finally {
      setBusy("");
    }
  }
  const myRole =
    members.find((member) => member.id === user.id)?.groupRole ||
    (group.owner_id === user.id ? "owner" : "member");
  const memberIds = new Set(members.map((member) => member.id));
  const invitees = people.filter((person) => !memberIds.has(person.id));
  const removable = members.filter((member) => member.id !== user.id);
  return (
    <>
      <button
        type="button"
        className={
          menuItem
            ? "group-actions-menu-item"
            : "button secondary compact-button"
        }
        onClick={show}
      >
        {label}
      </button>
      {open && (
        <Modal title="Manage group" onClose={close}>
          {myRole === "owner" && (
            <form className="stack-form" onSubmit={rename}>
              <Field label="Group name">
                <input
                  name="name"
                  maxLength="50"
                  defaultValue={group.name}
                  required
                />
              </Field>
              <Field label="Description or group rules">
                <textarea
                  name="description"
                  maxLength="500"
                  rows="3"
                  defaultValue={group.description || ""}
                />
              </Field>
              <Field
                label="Welcome message"
                hint="Shown to members at the top of the conversation"
              >
                <textarea
                  name="welcome_message"
                  maxLength="1500"
                  rows="4"
                  defaultValue={group.welcome_message || ""}
                  placeholder="Welcome aboard! Read the rules, introduce yourself, and have fun."
                />
              </Field>
              <Field label="Slow mode">
                <select
                  name="slow_mode_seconds"
                  defaultValue={group.slow_mode_seconds || 0}
                >
                  <option value="0">Off</option>
                  <option value="5">5 seconds</option>
                  <option value="10">10 seconds</option>
                  <option value="30">30 seconds</option>
                  <option value="60">1 minute</option>
                  <option value="300">5 minutes</option>
                </select>
              </Field>
              <button className="button secondary" disabled={busy === "name"}>
                {busy === "name" ? "Saving…" : "Change group name"}
              </button>
            </form>
          )}
          {myRole === "owner" && (
            <div className="group-manage-section group-invite-links">
              <h3>Invite links</h3>
              <p className="micro-copy">
                Create a controlled link with an expiration date and use limit.
              </p>
              <div className="form-grid">
                <Field label="Expires after">
                  <select
                    value={inviteDays}
                    onChange={(event) => setInviteDays(event.target.value)}
                  >
                    <option value="1">1 day</option>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="0">Never</option>
                  </select>
                </Field>
                <Field label="Use limit">
                  <select
                    value={inviteUses}
                    onChange={(event) => setInviteUses(event.target.value)}
                  >
                    <option value="1">1 use</option>
                    <option value="5">5 uses</option>
                    <option value="10">10 uses</option>
                    <option value="25">25 uses</option>
                    <option value="0">No limit</option>
                  </select>
                </Field>
              </div>
              <button
                className="button secondary"
                type="button"
                onClick={async () => {
                  setBusy("invite-link");
                  try {
                    const expiresAt = Number(inviteDays)
                      ? new Date(
                          Date.now() + Number(inviteDays) * 86400000,
                        ).toISOString()
                      : null;
                    const { data, error } = await supabase
                      .from("group_invite_links")
                      .insert({
                        group_id: group.id,
                        created_by: user.id,
                        expires_at: expiresAt,
                        max_uses: Number(inviteUses) || null,
                      })
                      .select()
                      .single();
                    if (error) throw error;
                    setInviteLinks((rows) => [data, ...rows]);
                  } catch (error) {
                    onNotice(error.message);
                  } finally {
                    setBusy("");
                  }
                }}
                disabled={busy === "invite-link"}
              >
                Create invite link
              </button>
              <div className="group-invite-link-list">
                {inviteLinks.map((link) => {
                  const inviteUrl = `https://cptspacedust.com/Conversation.html?joinGroup=${link.token}`;
                  return (
                    <article key={link.id}>
                      <span>
                        <strong>
                          {link.use_count}/{link.max_uses || "∞"} uses
                        </strong>
                        <small>
                          Expires{" "}
                          {link.expires_at
                            ? new Date(link.expires_at).toLocaleString()
                            : "never"}
                        </small>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(inviteUrl)
                            .then(() => onNotice("Invite link copied."))
                        }
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          await supabase
                            .from("group_invite_links")
                            .update({ revoked_at: new Date().toISOString() })
                            .eq("id", link.id);
                          setInviteLinks((rows) =>
                            rows.filter((item) => item.id !== link.id),
                          );
                        }}
                      >
                        Revoke
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
          {myRole === "owner" && (
            <div className="group-manage-section">
              <h3>Group picture</h3>
              <Field label="PNG, JPG, or WebP under 5 MB">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={picture}
                  disabled={busy === "picture"}
                />
              </Field>
            </div>
          )}
          <div className="group-manage-section">
            <h3>Invite member</h3>
            <div className="crew-picker">
              {invitees.length ? (
                invitees.map((person) => (
                  <button
                    type="button"
                    disabled={busy === person.id || members.length >= 10}
                    onClick={() => member(person, "invite")}
                    key={person.id}
                  >
                    <Avatar profile={person} />
                    <span>
                      <strong>{person.username}</strong>
                      <small>{person.rank || "Crew Member"}</small>
                    </span>
                    <em>{members.length >= 10 ? "Group full" : "Invite"}</em>
                  </button>
                ))
              ) : (
                <p className="micro-copy">
                  No crew members are available to invite.
                </p>
              )}
            </div>
          </div>
          {myRole === "owner" && (
            <div className="group-manage-section">
              <h3>Member roles</h3>
              <p className="micro-copy">
                Moderators can invite and remove members. Only the owner can
                change roles and group details.
              </p>
              <div className="crew-picker group-role-picker">
                {members
                  .filter((person) => person.id !== user.id)
                  .map((person) => (
                    <div className="group-role-row" key={person.id}>
                      <Avatar profile={person} />
                      <span>
                        <strong>{person.username}</strong>
                        <small>{person.groupRole || "member"}</small>
                      </span>
                      <select
                        disabled={busy === `role-${person.id}`}
                        value={person.groupRole || "member"}
                        onChange={(event) => role(person, event.target.value)}
                      >
                        <option value="member">Member</option>
                        <option value="moderator">Moderator</option>
                      </select>
                    </div>
                  ))}
              </div>
            </div>
          )}
          <div className="group-manage-section">
            <h3>Remove member</h3>
            <div className="crew-picker">
              {removable.length ? (
                removable.map((person) => (
                  <button
                    type="button"
                    disabled={busy === person.id}
                    onClick={() => member(person, "kick")}
                    key={person.id}
                  >
                    <Avatar profile={person} />
                    <span>
                      <strong>{person.username}</strong>
                      <small>{person.rank || "Crew Member"}</small>
                    </span>
                    <em>Remove</em>
                  </button>
                ))
              ) : (
                <p className="micro-copy">
                  No members are available to remove.
                </p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function DirectActionsMenu({
  onDelete,
  user,
  conversationId,
  preference,
  onPreferenceChanged,
  onNotice,
  archived,
  archivePreference,
  onArchive,
}) {
  const [open, setOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const buttonRef = useRef(null);
  function toggleMenu() {
    if (open) return setOpen(false);
    const bounds = buttonRef.current?.getBoundingClientRect();
    setMenuPosition(
      bounds
        ? {
            top: Math.min(bounds.bottom + 8, window.innerHeight - 110),
            right: Math.max(12, window.innerWidth - bounds.right),
          }
        : { top: 80, right: 20 },
    );
    setOpen(true);
  }
  return (
    <div className="group-actions-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="icon-button"
        title="Conversation options"
        aria-label="Conversation options"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <MoreVertical />
      </button>
      {open &&
        createPortal(
          <div
            className="group-actions-menu-layer"
            onMouseDown={(event) =>
              event.target === event.currentTarget && setOpen(false)
            }
          >
            <div
              className="group-actions-menu group-actions-menu-portal"
              role="menu"
              style={menuPosition || undefined}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setPreferencesOpen(true);
                }}
              >
                <BellRing /> Notification settings
              </button>
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setDetailsOpen(true);
                }}
              >
                <Hash /> Conversation info & reminders
              </button>
              <button
                type="button"
                className="group-actions-menu-item danger"
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                <Trash2 /> Delete conversation
              </button>
            </div>
          </div>,
          document.body,
        )}
      {preferencesOpen && (
        <Modal
          title="Conversation notifications"
          onClose={() => setPreferencesOpen(false)}
        >
          <ConversationNotificationControl
            kind="dm"
            conversationId={conversationId}
            userId={user.id}
            preference={preference}
            onChanged={onPreferenceChanged}
            expanded
          />
        </Modal>
      )}
      {detailsOpen && (
        <Modal
          title="Conversation information"
          onClose={() => setDetailsOpen(false)}
          className="conversation-information-modal"
        >
          <ConversationDetails
            kind="dm"
            conversationId={conversationId}
            userId={user.id}
            onNotice={onNotice}
            archived={archived}
            autoArchiveDays={archivePreference?.auto_archive_days || ""}
            onArchiveToggle={() =>
              onArchive(
                conversationId,
                !archived,
                archivePreference?.auto_archive_days || null,
              )
            }
            onAutoArchiveChange={(days) =>
              onArchive(conversationId, archived, days)
            }
          />
        </Modal>
      )}
    </div>
  );
}

function GroupActionsMenu({
  group,
  user,
  role,
  onChanged,
  onNotice,
  onLeave,
  preference,
  onPreferenceChanged,
  archived,
  archivePreference,
  onArchive,
  onNavigate,
}) {
  const [open, setOpen] = useState(false);
  const [pollsOpen, setPollsOpen] = useState(false);
  const [decisionsOpen, setDecisionsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const buttonRef = useRef(null);
  const canManage = role === "owner" || role === "moderator";
  function toggleMenu() {
    if (open) {
      setOpen(false);
      return;
    }
    const bounds = buttonRef.current?.getBoundingClientRect();
    setMenuPosition(
      bounds
        ? {
            top: Math.min(bounds.bottom + 8, window.innerHeight - 190),
            right: Math.max(12, window.innerWidth - bounds.right),
          }
        : { top: 80, right: 20 },
    );
    setOpen(true);
  }
  return (
    <div className="group-actions-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="icon-button"
        title="Group options"
        aria-label="Group options"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <MoreVertical />
      </button>
      {open &&
        createPortal(
          <div
            className="group-actions-menu-layer"
            onMouseDown={(event) =>
              event.target === event.currentTarget && setOpen(false)
            }
          >
            <div
              className="group-actions-menu group-actions-menu-portal"
              role="menu"
              style={menuPosition || undefined}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setPreferencesOpen(true);
                }}
              >
                <BellRing /> Notification settings
              </button>
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setPollsOpen(true);
                }}
              >
                <BarChart3 /> Polls
              </button>
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setDecisionsOpen(true);
                }}
              >
                <History /> Decision records
              </button>
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  setOpen(false);
                  setDetailsOpen(true);
                }}
              >
                <Hash /> Group info & reminders
              </button>
              <button
                type="button"
                className="group-actions-menu-item"
                onClick={() => {
                  const participantIds = (group.members || [])
                    .map((member) => member.user_id || member.id)
                    .filter((id) => id && id !== user.id);
                  localStorage.setItem(
                    "crewdeck.meetup.prefill",
                    JSON.stringify({
                      groupId: group.id,
                      participantIds,
                      compare: true,
                      kind: "event",
                    }),
                  );
                  setOpen(false);
                  onNavigate?.("MeetupCalendar.html?compare=1&kind=event");
                }}
              >
                <CalendarDays /> Plan event & compare schedules
              </button>
              {canManage && (
                <ManageGroupButton
                  group={group}
                  user={user}
                  onChanged={onChanged}
                  onNotice={onNotice}
                  menuItem
                  label="Manage group & roles"
                  onClosed={() => setOpen(false)}
                />
              )}
              <button
                type="button"
                className="group-actions-menu-item danger"
                onClick={() => {
                  setOpen(false);
                  onLeave();
                }}
              >
                <Trash2 />{" "}
                {role === "owner" ? "Delete or leave group" : "Leave group"}
              </button>
            </div>
          </div>,
          document.body,
        )}
      <GroupPolls
        group={group}
        user={user}
        role={role}
        onNotice={onNotice}
        open={pollsOpen}
        onClose={() => setPollsOpen(false)}
      />
      <DecisionRecords
        groupId={group.id}
        canManage={canManage}
        open={decisionsOpen}
        onClose={() => setDecisionsOpen(false)}
        onNotice={onNotice}
        userId={user.id}
        onNavigate={onNavigate}
      />
      {preferencesOpen && (
        <Modal
          title="Group notifications"
          onClose={() => setPreferencesOpen(false)}
        >
          <ConversationNotificationControl
            kind="group"
            conversationId={group.id}
            userId={user.id}
            preference={preference}
            onChanged={onPreferenceChanged}
            expanded
          />
        </Modal>
      )}
      {detailsOpen && (
        <Modal
          title="Group conversation information"
          onClose={() => setDetailsOpen(false)}
          className="conversation-information-modal"
        >
          <ConversationDetails
            kind="group"
            conversationId={group.id}
            userId={user.id}
            onNotice={onNotice}
            archived={archived}
            autoArchiveDays={archivePreference?.auto_archive_days || ""}
            onArchiveToggle={() =>
              onArchive(
                group.id,
                !archived,
                archivePreference?.auto_archive_days || null,
              )
            }
            onAutoArchiveChange={(days) => onArchive(group.id, archived, days)}
          />
        </Modal>
      )}
    </div>
  );
}

function GroupMessagesPage({
  user,
  profile,
  route,
  onRouteConsumed,
  onShowDms,
  onNavigate,
}) {
  const navigationPane = useConversationPane(route?.group);
  const [groups, setGroups] = useState([]);
  const [invites, setInvites] = useState([]);
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [messages, setMessages] = useState([]);
  const [conversationFeatures, reloadConversationFeatures] =
    useConversationFeatures("group", selected?.id, user.id);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [archives, setArchives] = useState([]);
  const [recentGroupIds, setRecentGroupIds] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [, setReadRevision] = useState(0);
  const [replying, setReplying] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const endRef = useRef();
  useEffect(() => {
    setSelectionMode(false);
    setSelectedMessageIds([]);
  }, [selected?.id]);
  useEffect(() => {
    if (!notice) return;
    window.dispatchEvent(
      new CustomEvent("crewdeck-toast", {
        detail: {
          title: "Group messages",
          message: notice,
          tone: /failed|unable|error|blocked|could not|invalid|denied/i.test(notice) ? "error" : "success",
        },
      }),
    );
  }, [notice]);
  useEffect(() => {
    const refresh = () => setReadRevision((value) => value + 1);
    window.addEventListener("message-reads", refresh);
    return () => window.removeEventListener("message-reads", refresh);
  }, []);
  useEffect(() => {
    if (!route?.group) return;
    const found = groups.find((item) => item.id === route.group);
    if (found) setSelected(found);
  }, [route?.group, groups.length]);
  async function loadGroups(targetId) {
    try {
      const [rows, pendingInvites, savedArchives, recentIds] = await Promise.all([
        getGroupConversations(user.id),
        getPendingGroupInvites(),
        getConversationArchives(user.id),
        getRecentConversationIds(user.id, "group"),
      ]);
      setGroups(rows);
      setInvites(pendingInvites || []);
      setArchives(
        savedArchives.filter((item) => item.conversation_kind === "group"),
      );
      setRecentGroupIds(recentIds);
      setSelected(
        (current) =>
          rows.find((item) => item.id === (targetId || current?.id)) ||
          rows[0] ||
          null,
      );
      setError("");
    } catch (exception) {
      setError(exception.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    loadGroups(route?.group);
    const channel = supabase
      .channel(`desktop-groups-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_conversations" },
        () => loadGroups(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_members" },
        () => loadGroups(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_invites" },
        () => loadGroups(),
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [user.id]);
  useEffect(() => {
    if (!selected) {
      setDetails(null);
      setMessages([]);
      return;
    }
    saveConversationPreference(user.id, "group", selected.id, {
      recently_viewed_at: new Date().toISOString(),
    })
      .then(() =>
        setRecentGroupIds((current) => [
          selected.id,
          ...current.filter((id) => id !== selected.id),
        ].slice(0, 5)),
      )
      .catch(() => {});
    let live = true;
    markConversationRead(selected.id, true, selected.updated_at);
    Promise.all([getGroupDetails(selected.id), getGroupMessages(selected.id)])
      .then(([group, rows]) => {
        if (live) {
          setDetails(group);
          setMessages(rows);
        }
      })
      .catch((exception) => setError(exception.message));
    const channel = supabase
      .channel(`desktop-group-${selected.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_messages",
          filter: `group_id=eq.${selected.id}`,
        },
        async () => {
          const rows = await getGroupMessages(selected.id);
          if (live) setMessages(rows);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_members",
          filter: `group_id=eq.${selected.id}`,
        },
        async () => {
          if (live) setDetails(await getGroupDetails(selected.id));
        },
      )
      .subscribe();
    return () => {
      live = false;
      supabase.removeChannel(channel);
    };
  }, [selected?.id]);
  useEffect(() => {
    if (!route?.call || !details || details.id !== selected?.id) return;
    window.dispatchEvent(
      new CustomEvent("crewdeck-open-call", {
        detail: {
          conversation: {
            ...details,
            type: "group",
            meName: profile.username,
            meAvatar: profile.avatar,
          },
          requestedCallId: route.call,
        },
      }),
    );
    onRouteConsumed?.();
  }, [route?.call, details?.id, selected?.id]);
  useEffect(() => {
    scrollMessageStream(endRef);
  }, [messages.length]);
  useEffect(() => {
    if (!route?.message || !messages.some((item) => item.id === route.message))
      return;
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-nav-message="${CSS.escape(route.message)}"]`)
        ?.scrollIntoView({ block: "center" }),
    );
  }, [route?.message, messages.length]);
  useEffect(() => {
    const last = messages.at(-1);
    if (selected?.id && last)
      markMessageRead("group", selected.id, last.id, user.id).catch(() => {});
  }, [selected?.id, messages.at(-1)?.id, user.id]);
  const profiles = useMemo(
    () =>
      Object.fromEntries(
        (details?.members || []).map((member) => [member.id, member]),
      ),
    [details],
  );
  const myGroupRole =
    (Array.isArray(details?.members) ? details.members : []).find(
      (member) => member.id === user.id,
    )?.groupRole || (details?.owner_id === user.id ? "owner" : "member");
  const byId = useMemo(
    () => Object.fromEntries(messages.map((item) => [item.id, item])),
    [messages],
  );
  const unreadNavigation = useUnreadNavigation({
    kind: "group",
    conversationId: selected?.id,
    messages,
    userId: user.id,
  });
  useEffect(() => {
    if (!selected?.id || !messages.length) return undefined;
    const timer = setTimeout(
      () => unreadNavigation.markCurrentRead().catch(() => {}),
      1800,
    );
    return () => clearTimeout(timer);
  }, [selected?.id, messages.at(-1)?.id]);
  const visible = groups.filter((item) => {
    const isArchived = archives.some(
      (archive) => archive.conversation_id === item.id && archive.archived_at,
    );
    return (
      isArchived === showArchived &&
      item.name?.toLowerCase().includes(query.toLowerCase())
    );
  });
  const recentGroups = recentGroupIds
    .map((id) => groups.find((item) => item.id === id))
    .filter(Boolean);
  useEffect(() => {
    if (selected && !visible.some((item) => item.id === selected.id))
      setSelected(visible[0] || null);
  }, [showArchived, archives, query]);
  async function changeArchive(conversationId, archived, autoDays = null) {
    await setConversationArchive("group", conversationId, archived, autoDays);
    await loadGroups(conversationId);
    setNotice(archived ? "Group archived." : "Group restored.");
  }
  async function send(event, delivery = {}) {
    event.preventDefault();
    const input = event.currentTarget.elements.message;
    const content = String(delivery.content || input?.value || "").trim();
    if (!content || !selected) return;
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) throw new Error(blocked);
      if (delivery.sendAt) {
        await scheduleConversationMessage({
          kind: "group",
          conversationId: selected.id,
          userId: user.id,
          content,
          sendAt: delivery.sendAt,
          silent: delivery.silent,
        });
        setNotice(
          `Message scheduled for ${new Date(delivery.sendAt).toLocaleString()}.`,
        );
        setReplying(null);
        return true;
      }
      const sent = await sendGroupMessage(
        selected.id,
        user.id,
        content,
        replying?.id || null,
        delivery.silent,
        "text",
        delivery.expiresInMinutes,
        null,
        delivery.mentionIds || [],
        delivery.broadcastKind || null,
      );
      setMessages((rows) =>
        rows.some((row) => row.id === sent.id) ? rows : [...rows, sent],
      );
      setReplying(null);
    } catch (exception) {
      setNotice(exception.message);
      return false;
    }
  }
  async function remove(item) {
    const pollId = String(item.content || "").match(
      /^\[\[crewdeck-poll:([0-9a-f-]{36})\]\]$/i,
    )?.[1];
    if (pollId) {
      const { error } = await supabase.rpc("delete_group_poll_message", {
        poll_key: pollId,
      });
      if (error) throw error;
      setMessages((rows) => rows.filter((row) => row.id !== item.id));
      return;
    }
    await deleteGroupMessage(item.id, user.id);
    setMessages((rows) => rows.filter((row) => row.id !== item.id));
    setReplying((current) => (current?.id === item.id ? null : current));
  }
  async function sendAttachment(attachments, delivery = {}) {
    if (!selected) return;
    let sent = null;
    const staged = [];
    try {
      const blocked = await restrictionMessage(user.id, "messaging");
      if (blocked) throw new Error(blocked);
      for (const attachment of attachments) {
        staged.push(
          await uploadMessageAttachment({
            kind: "group",
            conversationId: selected.id,
            file: attachment.file,
            durationSeconds: attachment.durationSeconds,
            isSpoiler: attachment.isSpoiler,
            onProgress: (progress) =>
              delivery.onProgress?.(attachment.uploadId, progress),
          }),
        );
      }
      const first = attachments[0];
      const voice =
        attachments.length === 1 &&
        first.file.type.startsWith("audio/") &&
        first.durationSeconds;
      sent = await sendGroupMessage(
        selected.id,
        user.id,
        delivery.content ||
          (voice
            ? "Voice message"
            : attachments.length > 1
              ? `${attachments.length} attachments`
              : "Attachment"),
        replying?.id || null,
        delivery.silent,
        voice
          ? "voice"
          : first.file.type.startsWith("image/")
            ? "image"
            : first.file.type.startsWith("video/")
              ? "video"
              : "file",
        delivery.expiresInMinutes,
        staged.map((item) => item.id),
        delivery.mentionIds || [],
        delivery.broadcastKind || null,
      );
      setMessages((rows) =>
        rows.some((row) => row.id === sent.id) ? rows : [...rows, sent],
      );
      setReplying(null);
      await reloadConversationFeatures();
      setNotice(
        voice
          ? "Voice message sent."
          : `${attachments.length} file${attachments.length === 1 ? "" : "s"} shared.`,
      );
      return true;
    } catch (error) {
      if (sent?.id) await deleteGroupMessage(sent.id, user.id).catch(() => {});
      await Promise.allSettled(
        staged.map((item) => removeStagedMessageAttachment(item.id)),
      );
      setNotice(error.message);
      attachments.forEach((attachment) =>
        delivery.onProgress?.(attachment.uploadId, 0, false),
      );
      return false;
    }
  }
  async function refreshMessages() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await loadGroups(selected?.id);
      if (selected) {
        const [group, rows] = await Promise.all([
          getGroupDetails(selected.id),
          getGroupMessages(selected.id),
        ]);
        setDetails(group);
        setMessages(rows);
      }
      setNotice("Group messages refreshed.");
    } catch (exception) {
      setNotice(exception.message);
    } finally {
      setRefreshing(false);
    }
  }
  async function leave() {
    try {
      let newOwner = null;
      if (details?.owner_id === user.id) {
        const others = details.members.filter(
          (member) => member.id !== user.id,
        );
        const transfer =
          others.length > 0 &&
          (await confirmInApp(
            "Choose another member to own this group before you leave. Canceling here will offer the option to delete the group instead.",
            {
              title: "Transfer group ownership?",
              confirmLabel: "Choose new owner",
              danger: false,
            },
          ));
        if (transfer) {
          const username = await promptInApp(
            `Available members: ${others.map((member) => member.username).join(", ")}`,
            "",
            {
              title: "Choose the new owner",
              inputLabel: "Exact username",
              confirmLabel: "Transfer & leave",
            },
          );
          if (!username) return;
          newOwner = others.find(
            (member) =>
              member.username.toLowerCase() === username.toLowerCase(),
          )?.id;
          if (!newOwner) throw new Error("Choose a listed member.");
        } else {
          const approved = await confirmInApp(
            "Everyone will be removed and this group conversation will be permanently deleted.",
            {
              title: "Delete this group?",
              confirmLabel: "Delete group",
            },
          );
          if (!approved) return;
        }
      } else {
        const approved = await confirmInApp(
          "You will stop receiving messages from this group.",
          { title: "Leave this group?", confirmLabel: "Leave group" },
        );
        if (!approved) return;
      }
      await leaveGroupConversation(selected.id, newOwner);
      setSelected(null);
      await loadGroups();
      setNotice(
        myGroupRole === "owner" && !newOwner
          ? "Group conversation deleted."
          : "You left the group.",
      );
    } catch (exception) {
      setNotice(exception.message);
    }
  }
  async function created(id) {
    await loadGroups(id);
    setNotice("Group conversation created.");
  }
  if (loading)
    return (
      <div className="page">
        <Loading />
      </div>
    );
  if (error)
    return (
      <div className="page">
        <ErrorState message={error} retry={() => loadGroups(route?.group)} />
      </div>
    );
  return (
    <div className="page messages-page">
      <PageHeader
        eyebrow="Crew comms"
        title="Messages"
        description="Direct and group conversations, requests, replies, editing, and voice calls."
        action={
          <div className="header-actions">
            <button
              className="icon-button refresh-button"
              title="Refresh group messages"
              onClick={refreshMessages}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              <RefreshCw className={refreshing ? "spin" : ""} />
            </button>
            <button
              className="button ghost"
              onClick={() => markAllConversationsRead(groups, true)}
            >
              <CheckCheck /> Mark all read
            </button>
            <CreateGroupButton
              user={user}
              profile={profile}
              onCreated={created}
              onNotice={setNotice}
            />
          </div>
        }
      />
      <div className="message-mode-tabs">
        <button onClick={onShowDms}>DM Messages</button>
        <button className="active">Group Messages</button>
        <button
          className={showArchived ? "active" : ""}
          onClick={() => setShowArchived((value) => !value)}
        >
          {showArchived ? <ArchiveRestore /> : <Archive />}{" "}
          {showArchived ? "Back to active" : "Archived"}
        </button>
      </div>
      {invites.length > 0 && (
        <section className="panel group-invite-panel">
          <header>
            <Users />
            <div>
              <h2>Group invitations</h2>
              <p>Join only the group conversations you want.</p>
            </div>
          </header>
          <div className="group-invite-list">
            {invites.map((invite) => (
              <article key={invite.group_id}>
                <Avatar
                  profile={{
                    avatar: invite.avatar_url,
                    username: invite.group_name,
                  }}
                />
                <span>
                  <strong>{invite.group_name}</strong>
                  <small>
                    Invited by {invite.inviter_name || "a crew member"}
                  </small>
                </span>
                <div>
                  <button
                    className="button primary"
                    onClick={async () => {
                      try {
                        await respondToGroupInvite(invite.group_id, "accepted");
                        await loadGroups(invite.group_id);
                        setNotice(`Joined ${invite.group_name}.`);
                      } catch (exception) {
                        setNotice(exception.message);
                      }
                    }}
                  >
                    Accept
                  </button>
                  <button
                    className="button ghost"
                    onClick={async () => {
                      try {
                        await respondToGroupInvite(invite.group_id, "declined");
                        await loadGroups();
                        setNotice(`Declined ${invite.group_name}.`);
                      } catch (exception) {
                        setNotice(exception.message);
                      }
                    }}
                  >
                    Decline
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
      <div className="messages-layout group-messages-layout" ref={navigationPane.layoutRef} data-pane={selected ? navigationPane.pane : "list"}>
        <aside className="panel conversation-list">
          {recentGroups.length > 0 && !query && !showArchived && (
            <nav
              className="recent-conversations-ribbon"
              aria-label="Recently viewed group conversations"
            >
              <span><History /> Recent</span>
              <div>
                {recentGroups.map((group) => (
                  <button
                    type="button"
                    key={`recent-group-${group.id}`}
                    className={selected?.id === group.id ? "active" : ""}
                    onClick={() => { setSelected(group); navigationPane.openChat(); }}
                    title={group.name}
                  >
                    <Avatar
                      profile={{
                        avatar: group.avatar_url,
                        username: group.name,
                      }}
                      size={28}
                    />
                    <span>{group.name}</span>
                  </button>
                ))}
              </div>
            </nav>
          )}
          <div className="conversation-search">
            <Search />
            <input
              placeholder="Search groups"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="conversation-items">
            {visible.map((group) => (
              <button
                className={
                  selected?.id === group.id
                    ? "conversation active"
                    : "conversation"
                }
                onClick={() => { setSelected(group); navigationPane.openChat(); }}
                key={group.id}
              >
                <Avatar
                  profile={{ avatar: group.avatar_url, username: group.name }}
                />
                <span>
                  <strong>{group.name}</strong>
                  <small className="presence-chip group">
                    <i />
                    <Users /> Group chat
                  </small>
                </span>
                {conversationUnreadCount(group.id, true) > 0 && (
                  <b className="conversation-unread">
                    {conversationUnreadCount(group.id, true)}
                  </b>
                )}
              </button>
            ))}
          </div>
        </aside>
        <section className="panel chat-panel">
          {details ? (
            <>
              <header className="chat-header">
                <button type="button" className="conversation-back" onClick={navigationPane.openList} aria-label="Back to conversations"><ArrowLeft /> Back</button>
                <div className="card-person">
                  <Avatar
                    profile={{
                      avatar: details.avatar_url,
                      username: details.name,
                    }}
                  />
                  <div>
                    <h3>{details.name}</h3>
                    {details.description && (
                      <small className="group-description">
                        {details.description}
                      </small>
                    )}
                  </div>
                </div>
                <div className="group-chat-actions">
                  <button type="button" className="members-open icon-button" onClick={navigationPane.openMembers} aria-label="View members" title="Members"><Users /></button>
                  <button
                    className={`icon-button ${selectionMode ? "active" : ""}`}
                    type="button"
                    title={selectionMode ? "Cancel message selection" : "Select messages"}
                    aria-label={selectionMode ? "Cancel message selection" : "Select messages"}
                    aria-pressed={selectionMode}
                    onClick={() => {
                      setSelectionMode((value) => !value);
                      setSelectedMessageIds([]);
                    }}
                  >
                    <ListChecks />
                  </button>
                  <button
                    className="icon-button"
                    title={
                      isMuted(selected.id, true)
                        ? "Unmute notifications"
                        : "Mute notifications"
                    }
                    onClick={() => {
                      setMuted(selected.id, true, !isMuted(selected.id, true));
                      setReadRevision((value) => value + 1);
                    }}
                  >
                    {isMuted(selected.id, true) ? <BellOff /> : <BellRing />}
                  </button>
                  <button
                    className="icon-button call"
                    title="Start group call"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent("crewdeck-open-call", {
                          detail: {
                            conversation: {
                              ...details,
                              type: "group",
                              meName: profile.username,
                              meAvatar: profile.avatar,
                            },
                          },
                        }),
                      )
                    }
                  >
                    <Phone />
                  </button>
                  <GroupActionsMenu
                    group={details}
                    user={user}
                    role={myGroupRole}
                    onNotice={setNotice}
                    onLeave={leave}
                    preference={conversationFeatures.preferences}
                    onPreferenceChanged={reloadConversationFeatures}
                    archived={archives.some(
                      (item) =>
                        item.conversation_id === selected.id &&
                        item.archived_at,
                    )}
                    archivePreference={archives.find(
                      (item) => item.conversation_id === selected.id,
                    )}
                    onArchive={changeArchive}
                    onNavigate={onNavigate}
                    onChanged={async () => {
                      const group = await getGroupDetails(selected.id);
                      setDetails(group);
                      await loadGroups(selected.id);
                    }}
                  />
                </div>
              </header>
              <div className="message-stream">
                {details.welcome_message && (
                  <aside className="group-welcome-card">
                    <span>GROUP WELCOME</span>
                    <strong>{details.name}</strong>
                    <p>{details.welcome_message}</p>
                  </aside>
                )}
                <PinnedMessages
                  pins={conversationFeatures.pins}
                  canManage={
                    myGroupRole === "owner" || myGroupRole === "moderator"
                  }
                  onChanged={reloadConversationFeatures}
                />
                <div className={`message-bulk-toolbar ${selectionMode ? "active" : ""}`}>
                  <button
                    type="button"
                    className={selectionMode ? "active" : ""}
                    onClick={() => {
                      setSelectionMode((value) => !value);
                      setSelectedMessageIds([]);
                    }}
                  >
                    {selectionMode ? "Cancel selection" : "Select messages"}
                  </button>
                  {selectionMode && selectedMessageIds.length > 0 && (
                    <>
                      <span>{selectedMessageIds.length} selected</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const text = messages
                            .filter((item) => selectedMessageIds.includes(item.id))
                            .map((item) => item.content)
                            .join("\n\n");
                          await navigator.clipboard.writeText(text);
                          setNotice("Selected messages copied.");
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={
                          !messages.some(
                            (item) =>
                              selectedMessageIds.includes(item.id) &&
                              item.sender_id === user.id,
                          )
                        }
                        onClick={async () => {
                          const mine = messages.filter(
                            (item) =>
                              selectedMessageIds.includes(item.id) &&
                              item.sender_id === user.id,
                          );
                          if (
                            !mine.length ||
                            !(await confirmInApp(
                              `Delete ${mine.length} selected message${mine.length === 1 ? "" : "s"} you sent?`,
                              {
                                title: "Delete selected messages?",
                                confirmLabel: "Delete messages",
                                danger: true,
                              },
                            ))
                          )
                            return;
                          await Promise.all(mine.map((item) => remove(item)));
                          setSelectedMessageIds([]);
                          setSelectionMode(false);
                        }}
                      >
                        Delete mine
                      </button>
                    </>
                  )}
                </div>
                {messages.map((item, index) => {
                  const sender = profiles[item.sender_id];
                  const quoted = item.reply_to_id
                    ? byId[item.reply_to_id]
                    : null;
                  const pollMarker = item.content.match(
                    /^\[\[crewdeck-poll:([0-9a-f-]{36})\]\]$/i,
                  );
                  const startsDay =
                    index === 0 ||
                    messageDayKey(messages[index - 1].created_at) !==
                      messageDayKey(item.created_at);
                  return (
                    <div
                      className="message-with-divider"
                      key={item.id}
                      data-nav-message={item.id}
                    >
                      {startsDay && (
                        <MessageDayDivider value={item.created_at} />
                      )}
                      {unreadNavigation.firstUnreadId === item.id && (
                        <UnreadDivider />
                      )}
                      <div
                        className={
                          item.sender_id === user.id
                            ? "message mine"
                            : "message"
                        }
                        tabIndex={0}
                      >
                        {selectionMode && (
                          <label className="message-select-control">
                            <input
                              type="checkbox"
                              checked={selectedMessageIds.includes(item.id)}
                              onChange={(event) =>
                                setSelectedMessageIds((current) =>
                                  event.target.checked
                                    ? [...current, item.id]
                                    : current.filter((id) => id !== item.id),
                                )
                              }
                            />
                            <span className="sr-only">Select this message</span>
                          </label>
                        )}
                        <MessageSenderLine
                          person={sender}
                          mine={item.sender_id === user.id}
                        />
                        <MessageReplyQuote
                          message={item}
                          messages={messages}
                          people={Object.values(profiles)}
                          mentions={unreadNavigation.mentions}
                        />
                        {item.forwarded_from_kind && (
                          <small className="forwarded-message-label">
                            Forwarded from{" "}
                            {item.forwarded_from_kind === "group"
                              ? "a group"
                              : "a direct message"}
                          </small>
                        )}
                        {pollMarker ? (
                          <InlineGroupPoll
                            pollId={pollMarker[1]}
                            groupId={selected.id}
                            user={user}
                            role={myGroupRole}
                            onNotice={setNotice}
                          />
                        ) : !conversationFeatures.attachments.some(
                            (attachment) => attachment.message_id === item.id,
                          ) ||
                          !["Attachment", "Voice message"].includes(
                            item.content,
                          ) ? (
                          <>
                            <p>
                              <OnDemandTranslation
                                text={item.content}
                                mentions={unreadNavigation.mentions.filter(
                                  (mention) => mention.message_id === item.id,
                                )}
                                onNotice={setNotice}
                              />
                            </p>
                            <InternalLinkPreviews
                              content={item.content}
                              userId={user.id}
                              kind="group"
                              conversationId={selected.id}
                              messageId={item.id}
                              onNavigate={onNavigate}
                              canDismiss={item.sender_id === user.id}
                            />
                          </>
                        ) : null}
                        <div className="message-footer">
                          <time>
                            {formatMessageTimestamp(
                              item.created_at,
                              conversationFeatures.preferences?.timestamp_style,
                            )}
                            {item.edited_at ? " · Edited" : ""}
                            {item.expires_at
                              ? ` · expires ${new Date(item.expires_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                              : ""}
                          </time>
                          <div className="message-actions">
                            <button
                              onClick={() => setReplying(item)}
                              title="Reply" aria-label="Reply"
                            >
                              <Reply />
                            </button>
                            <button
                              onClick={() =>
                                unreadNavigation
                                  .markUnread(item)
                                  .catch((error) => setNotice(error.message))
                              }
                              title="Mark unread from here" aria-label="Mark unread from here"
                            >
                              <CheckCheck />
                            </button>
                            {item.sender_id === user.id && (
                              <>
                                <EditMessageButton
                                  message={item}
                                  userId={user.id}
                                  saveMessage={editGroupMessage}
                                  onSaved={(content) =>
                                    setMessages((rows) =>
                                      rows.map((row) =>
                                        row.id === item.id
                                          ? {
                                              ...row,
                                              content,
                                              edited_at:
                                                new Date().toISOString(),
                                            }
                                          : row,
                                      ),
                                    )
                                  }
                                />
                                <button
                                  className="delete"
                                  onClick={() => setDeleting(item)}
                                  title="Delete" aria-label="Delete"
                                >
                                  <Trash2 />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <MessageFeatureBar
                          kind="group"
                          conversationId={selected.id}
                          message={item}
                          userId={user.id}
                          reactions={conversationFeatures.reactions}
                          receipts={conversationFeatures.receipts}
                          attachments={conversationFeatures.attachments}
                          mentions={unreadNavigation.mentions}
                          canPin={
                            myGroupRole === "owner" ||
                            myGroupRole === "moderator"
                          }
                          onChanged={reloadConversationFeatures}
                          onNotice={setNotice}
                        />
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
              <UnreadNavigator navigation={unreadNavigation} />
              {replying && (
                <div className="reply-bar">
                  <span>
                    Replying to:{" "}
                    <FormattedMessage>{replying.content}</FormattedMessage>
                  </span>
                  <button onClick={() => setReplying(null)} aria-label="Cancel reply">
                    <X />
                  </button>
                </div>
              )}
              <MessageComposer
                key={selected.id}
                id={selected.id}
                group
                user={user}
                people={details.members}
                placeholder={`Message ${details.name}`}
                onSend={send}
                onSendAttachment={sendAttachment}
                onNotice={setNotice}
                canBroadcast={
                  myGroupRole === "owner" || myGroupRole === "moderator"
                }
              />
            </>
          ) : (
            <Empty
              title="Choose a group"
              body="Select a group conversation or create one."
            />
          )}
        </section>
        <aside className="panel group-members">
          <button type="button" className="members-back" onClick={navigationPane.openChat} aria-label="Back to group chat"><ArrowLeft /> Chat</button>
          <h3>
            Members (
            {Array.isArray(details?.members) ? details.members.length : 0})
          </h3>
          {(Array.isArray(details?.members) ? details.members : []).map(
            (member) => {
              const online =
                member.last_seen &&
                Date.now() - new Date(member.last_seen).getTime() < 120000;
              return (
                <div className="group-member" key={member.id}>
                  <Avatar profile={member} size={34} />
                  <span>
                    <strong>{member.username}</strong>
                    <small
                      className={`presence-chip ${online ? "online" : "offline"}`}
                    >
                      <i />
                      {member.groupRole === "owner"
                        ? "Owner · "
                        : member.groupRole === "moderator"
                          ? "Moderator · "
                          : ""}
                      {online ? "Online" : "Offline"}
                    </small>
                  </span>
                </div>
              );
            },
          )}
        </aside>
      </div>
      {deleting && (
        <DeleteMessageDialog
          message={deleting}
          onClose={() => setDeleting(null)}
          onDelete={remove}
        />
      )}
    </div>
  );
}

export default function MessagesPage(props) {
  const [mode, setMode] = useState(
    props.route?.group || props.route?.view === "groups" ? "group" : "dm",
  );
  useEffect(() => {
    if (props.route?.group || props.route?.view === "groups") setMode("group");
    else if (props.route?.conversation) setMode("dm");
  }, [props.route?.group, props.route?.conversation, props.route?.view]);
  return (
    <>
      <MessageNotices />
      {mode === "group" ? (
        <GroupMessagesPage {...props} onShowDms={() => setMode("dm")} />
      ) : (
        <DirectMessagesPage {...props} onShowGroups={() => setMode("group")} />
      )}
    </>
  );
}
