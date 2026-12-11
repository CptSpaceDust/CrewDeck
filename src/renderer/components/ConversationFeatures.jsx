import {
  BellRing,
  BellOff,
  Copy,
  Flag,
  Forward,
  Hash,
  Pin,
  SmilePlus,
  Timer,
  Trash2,
  Paperclip,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  deleteMessageReminder,
  getConversationFeatures,
  getMessageReminders,
  pinGroupMessage,
  remindAboutMessage,
  saveConversationPreference,
  toggleMessageReaction,
  unpinGroupMessage,
  getMessageAttachmentUrl,
  removeStagedMessageAttachment,
} from "../lib/crewFeatures";
import { supabase } from "../lib/supabase";
import { confirmInApp, promptInApp } from "./InAppDialog";
import { FormattedMessage } from "./MessageComposer";
import {
  confirmOfflineTranscription,
  hasConfirmedOfflineTranscription,
  transcribeVoiceMessage,
} from "../lib/offlineTranscription";

const EMOJIS = ["👍", "❤️", "😂", "🎉", "🚀"];
const MORE_EMOJIS = [
  "😀",
  "😄",
  "😂",
  "🥹",
  "😍",
  "🤩",
  "😎",
  "🤔",
  "🫡",
  "😮",
  "😢",
  "😭",
  "😡",
  "👍",
  "👎",
  "👏",
  "🙌",
  "🙏",
  "💪",
  "❤️",
  "🧡",
  "💛",
  "💚",
  "💙",
  "💜",
  "🔥",
  "✨",
  "🎉",
  "🚀",
  "⭐",
  "🌙",
  "🪐",
  "👀",
  "✅",
  "❌",
  "💯",
  "🎮",
  "🎧",
  "🍿",
  "☕",
];

function VoiceMessagePlayer({ src, compact = false }) {
  const audioRef = useRef(null);
  const [speed, setSpeed] = useState(1);
  return (
    <div className={`voice-message-player${compact ? " compact" : ""}`}>
      <audio ref={audioRef} src={src} controls preload="metadata" />
      <label>
        <span className="sr-only">Playback speed</span>
        <select
          value={speed}
          aria-label="Voice message playback speed"
          onChange={(event) => {
            const value = Number(event.target.value);
            setSpeed(value);
            if (audioRef.current) {
              audioRef.current.preservesPitch = true;
              audioRef.current.playbackRate = value;
            }
          }}
        >
          {[0.75, 1, 1.25, 1.5, 2].map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function OfflineVoiceTranscript({ attachmentId, onNotice }) {
  const [state, setState] = useState("idle");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [transcript, setTranscript] = useState("");

  const start = async () => {
    setState("working");
    setStatus("Opening the voice message locally…");
    setProgress(0);
    try {
      const freshUrl = await getMessageAttachmentUrl(attachmentId);
      const text = await transcribeVoiceMessage(freshUrl, {
        onStatus: setStatus,
        onProgress: (update) => {
          const next = Number(update?.progress);
          if (Number.isFinite(next)) setProgress(Math.max(0, Math.min(100, next)));
          if (update?.status === "progress") setStatus("Downloading the offline model…");
          if (update?.status === "ready") setStatus("Offline model ready.");
        },
      });
      setTranscript(text);
      setState("done");
    } catch (error) {
      const message = error?.message || "The local transcript could not be created.";
      setStatus(message);
      setState("error");
      onNotice?.(message);
    }
  };

  if (state === "confirm") {
    return (
      <div className="message-offline-transcript consent">
        <strong>Set up private transcription?</strong>
        <p>
          CrewDeck downloads and caches an offline speech model. The voice
          message is processed on this device and is never sent to a
          transcription service.
        </p>
        <div>
          <button type="button" onClick={() => setState("idle")}>Cancel</button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              confirmOfflineTranscription();
              start();
            }}
          >
            Download model and transcribe
          </button>
        </div>
      </div>
    );
  }

  if (state === "done") {
    return (
      <div className="message-offline-transcript result">
        <strong>Local transcript</strong>
        <p>{transcript || "No speech was detected in this voice message."}</p>
        <small>Generated on this device · not uploaded or saved</small>
        <button type="button" onClick={start}>Transcribe again</button>
      </div>
    );
  }

  return (
    <div className={`message-offline-transcript ${state}`}>
      <button
        type="button"
        disabled={state === "working"}
        onClick={() => {
          if (hasConfirmedOfflineTranscription()) start();
          else setState("confirm");
        }}
      >
        {state === "working" ? status || "Transcribing locally…" : state === "error" ? "Try local transcription again" : "Transcribe offline"}
      </button>
      {state === "working" && progress > 0 && progress < 100 && (
        <progress max="100" value={progress} aria-label="Offline model download progress" />
      )}
      {state === "error" && <small>{status}</small>}
    </div>
  );
}

function MessageAttachment({ item, onNotice }) {
  const [url, setUrl] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [revealed, setRevealed] = useState(!item.is_spoiler);
  useEffect(() => {
    let current = true;
    getMessageAttachmentUrl(item.id)
      .then((value) => current && setUrl(value))
      .catch((error) => onNotice?.(error.message));
    return () => {
      current = false;
    };
  }, [item.id]);
  if (!url)
    return <div className="message-media-loading">Loading attachment…</div>;
  if (item.mime_type?.startsWith("image/")) {
    return (
      <div
        className={`message-media-preview image${revealed ? "" : " spoiler"}`}
      >
        <img src={url} alt="Shared image" loading="lazy" />
        {!revealed && (
          <button type="button" onClick={() => setRevealed(true)}>
            Reveal spoiler image
          </button>
        )}
      </div>
    );
  }
  if (item.mime_type?.startsWith("video/")) {
    return (
      <div
        className={`message-media-preview video${revealed ? "" : " spoiler"}`}
      >
        <video src={url} controls={revealed} preload="metadata" playsInline />
        {!revealed && (
          <button type="button" onClick={() => setRevealed(true)}>
            Reveal spoiler video
          </button>
        )}
      </div>
    );
  }
  if (item.mime_type?.startsWith("audio/") || item.duration_seconds) {
    return (
      <div className="message-media-preview audio">
        <VoiceMessagePlayer src={url} compact />
        <OfflineVoiceTranscript attachmentId={item.id} onNotice={onNotice} />
      </div>
    );
  }
  return (
    <div className="message-file-card">
      <div className="message-file-card-copy">
        <Paperclip />
        <span>
          <strong>{item.file_name || "Shared document"}</strong>
          <small>{Math.max(1, Math.ceil(item.byte_size / 1024))} KB</small>
        </span>
      </div>
      <button
        type="button"
        className="message-file-open"
        onClick={() => setPreviewOpen(true)}
      >
        Open content
      </button>
      {previewOpen && (
        <AttachmentPreviewDialog
          preview={{ url, mimeType: item.mime_type }}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </div>
  );
}

function AttachmentPreviewDialog({ preview, onClose }) {
  const [documentPreview, setDocumentPreview] = useState({
    loading: false,
    url: "",
    text: "",
    error: "",
  });
  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  const mimeType = String(preview?.mimeType || "");
  const isNativeMedia =
    mimeType.startsWith("image/") ||
    mimeType.startsWith("video/") ||
    mimeType.startsWith("audio/");
  useEffect(() => {
    if (isNativeMedia || !preview?.url) return undefined;
    let active = true;
    let localUrl = "";
    setDocumentPreview({ loading: true, url: "", text: "", error: "" });
    fetch(preview.url)
      .then((response) => {
        if (!response.ok) throw new Error("The document could not be loaded.");
        if (mimeType.startsWith("text/") || mimeType === "application/json") {
          return response.text().then((text) => ({ text }));
        }
        return response.blob().then((blob) => ({ blob }));
      })
      .then((result) => {
        if (!active) return;
        if (result.text !== undefined) {
          setDocumentPreview({
            loading: false,
            url: "",
            text: result.text,
            error: "",
          });
          return;
        }
        localUrl = URL.createObjectURL(result.blob);
        setDocumentPreview({
          loading: false,
          url: localUrl,
          text: "",
          error: "",
        });
      })
      .catch((error) => {
        if (active)
          setDocumentPreview({
            loading: false,
            url: "",
            text: "",
            error: error.message || "The document could not be loaded.",
          });
      });
    return () => {
      active = false;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [isNativeMedia, mimeType, preview?.url]);
  const title = mimeType.startsWith("image/")
    ? "Image preview"
    : mimeType.startsWith("video/")
      ? "Video preview"
      : mimeType.startsWith("audio/")
        ? "Voice message"
        : mimeType === "text/plain"
          ? "Text document"
          : "Document preview";
  return (
    <div
      className="modal-backdrop attachment-preview-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="modal attachment-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal-header">
          <div>
            <span>SHARED FILE</span>
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close preview"
            onClick={onClose}
          >
            <X />
          </button>
        </header>
        <div className="attachment-preview-body">
          {mimeType.startsWith("image/") ? (
            <img src={preview.url} alt="Shared image" />
          ) : mimeType.startsWith("video/") ? (
            <video src={preview.url} controls playsInline />
          ) : mimeType.startsWith("audio/") ? (
            <VoiceMessagePlayer src={preview.url} />
          ) : documentPreview.loading ? (
            <div className="attachment-preview-status">Loading document…</div>
          ) : documentPreview.error ? (
            <div className="attachment-preview-status error">
              {documentPreview.error}
            </div>
          ) : documentPreview.text !== "" ? (
            <pre className="attachment-text-preview">
              {documentPreview.text}
            </pre>
          ) : (
            <iframe src={documentPreview.url} title="Shared document preview" />
          )}
        </div>
      </section>
    </div>
  );
}

function SharedMediaAttachment({
  item,
  userId,
  onPreview,
  onDelete,
  onNotice,
  selected = false,
  onSelection,
}) {
  const [url, setUrl] = useState("");
  const [revealed, setRevealed] = useState(!item.is_spoiler);
  useEffect(() => {
    let current = true;
    getMessageAttachmentUrl(item.id)
      .then((value) => current && setUrl(value))
      .catch((error) => onNotice?.(error.message));
    return () => {
      current = false;
    };
  }, [item.id, onNotice]);
  if (!url)
    return <div className="conversation-media-card loading">Loading…</div>;
  const mimeType = String(item.mime_type || "");
  const removeButton = item.uploader_id === userId && (
    <button
      type="button"
      className="conversation-media-delete"
      aria-label="Remove shared media"
      title="Remove shared media"
      onClick={() => onDelete(item)}
    >
      <Trash2 />
      <span>Remove</span>
    </button>
  );
  const selectionControl = (
    <label className="conversation-media-select">
      <input
        type="checkbox"
        checked={selected}
        onChange={(event) =>
          onSelection?.({ item, url }, event.target.checked)
        }
      />
      <span className="sr-only">Select {item.file_name || "attachment"}</span>
    </label>
  );
  if (mimeType.startsWith("image/")) {
    return (
      <article
        className={`conversation-media-card image${revealed ? "" : " spoiler"}`}
      >
        <img src={url} alt="Shared image" loading="lazy" />
        {!revealed && (
          <button
            type="button"
            className="conversation-media-reveal"
            onClick={() => setRevealed(true)}
          >
            Reveal spoiler
          </button>
        )}
        <span className="conversation-media-type">IMAGE</span>
        {selectionControl}
        {removeButton}
      </article>
    );
  }
  if (mimeType.startsWith("video/")) {
    return (
      <article
        className={`conversation-media-card video${revealed ? "" : " spoiler"}`}
      >
        <video src={url} controls={revealed} preload="metadata" playsInline />
        {!revealed && (
          <button
            type="button"
            className="conversation-media-reveal"
            onClick={() => setRevealed(true)}
          >
            Reveal spoiler
          </button>
        )}
        <span className="conversation-media-type">VIDEO</span>
        {selectionControl}
        {removeButton}
      </article>
    );
  }
  if (mimeType.startsWith("audio/") || item.duration_seconds) {
    return (
      <article className="conversation-media-card audio">
        <span className="conversation-media-type">VOICE MESSAGE</span>
        <VoiceMessagePlayer src={url} />
        {selectionControl}
        {removeButton}
      </article>
    );
  }
  return (
    <article className="conversation-media-card document">
      <button
        type="button"
        className="conversation-media-open"
        onClick={() => onPreview({ url, mimeType })}
      >
        <Paperclip />
        <span className="conversation-media-type">OPEN DOCUMENT</span>
        <small>{Math.max(1, Math.ceil(item.byte_size / 1024))} KB</small>
      </button>
      {selectionControl}
      {removeButton}
    </article>
  );
}

function suspiciousLink(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol !== "https:" ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname) ||
      parsed.hostname.includes("xn--") ||
      parsed.username ||
      parsed.password ||
      parsed.hostname.split(".").length > 5
    );
  } catch {
    return true;
  }
}

export function useConversationFeatures(kind, conversationId, userId) {
  const [state, setState] = useState({
    preferences: null,
    pins: [],
    reactions: [],
    receipts: [],
    attachments: [],
  });
  const reload = async () =>
    setState(await getConversationFeatures(kind, conversationId, userId));
  useEffect(() => {
    if (!conversationId) return;
    reload().catch(() => {});
    const channel = supabase
      .channel(`features-${kind}-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "message_pins",
          filter: `conversation_id=eq.${conversationId}`,
        },
        reload,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "message_attachments",
          filter: `conversation_id=eq.${conversationId}`,
        },
        reload,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        reload,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "message_read_receipts",
          filter: `conversation_id=eq.${conversationId}`,
        },
        reload,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [kind, conversationId, userId]);
  return [state, reload];
}

export function PinnedMessages({ pins, canManage, onChanged }) {
  if (!pins.length) return null;
  return (
    <details className="conversation-pins">
      <summary>
        <Pin /> {pins.length} pinned{" "}
        {pins.length === 1 ? "message" : "messages"}
      </summary>
      <div>
        {pins.map((pin) => (
          <article key={pin.id}>
            <span>{pin.message_excerpt}</span>
            {canManage && (
              <button
                onClick={async () => {
                  await unpinGroupMessage(pin.id);
                  onChanged();
                }}
              >
                Unpin
              </button>
            )}
          </article>
        ))}
      </div>
    </details>
  );
}

export function MessageFeatureBar({
  kind,
  conversationId,
  message,
  userId,
  reactions,
  receipts = [],
  attachments = [],
  mentions = [],
  canPin,
  onChanged,
  onNotice,
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState(null);
  const pickerRef = useRef(null);
  const messageReactions = reactions.filter(
    (item) => item.message_id === message.id,
  );
  const messageAttachments = attachments.filter(
    (item) => item.message_id === message.id,
  );
  const reactionGroups = [
    ...new Set(messageReactions.map((item) => item.emoji)),
  ]
    .map((emoji) => ({
      emoji,
      rows: messageReactions.filter((item) => item.emoji === emoji),
    }))
    .filter(({ emoji }) => emoji);

  useEffect(() => {
    if (!pickerOpen) return;
    const close = (event) => {
      if (!pickerRef.current?.contains(event.target)) setPickerOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [pickerOpen]);

  async function toggleReaction(emoji, button) {
    const active = messageReactions.some(
      (item) => item.emoji === emoji && item.user_id === userId,
    );
    setPickerOpen(false);
    button?.blur();
    try {
      await toggleMessageReaction(
        kind,
        conversationId,
        message.id,
        userId,
        emoji,
        active,
      );
      onChanged();
    } catch (error) {
      onNotice?.(error.message);
    }
  }

  return (
    <>
      {messageAttachments.length > 0 && (
        <div className="message-attachment-list">
          {messageAttachments.map((item) => (
            <MessageAttachment key={item.id} item={item} onNotice={onNotice} />
          ))}
        </div>
      )}
      {reactionGroups.length > 0 && (
        <div
          className="message-reaction-summary"
          aria-label="Message reactions"
        >
          {reactionGroups.map(({ emoji, rows }) => (
            <button
              className={
                rows.some((item) => item.user_id === userId) ? "active" : ""
              }
              key={emoji}
              title={`${rows.length} ${rows.length === 1 ? "reaction" : "reactions"}`}
              onClick={(event) => toggleReaction(emoji, event.currentTarget)}
            >
              <span>{emoji}</span>
              <small>{rows.length}</small>
            </button>
          ))}
        </div>
      )}
      <div className="message-feature-bar">
        <div className="reaction-picker">
          <div className="emoji-picker-wrap" ref={pickerRef}>
            <button
              type="button"
              className={
                pickerOpen
                  ? "active emoji-picker-trigger"
                  : "emoji-picker-trigger"
              }
              title="Choose another reaction"
              aria-label="Choose another reaction"
              aria-expanded={pickerOpen}
              onClick={() => {
                if (pickerOpen) {
                  setPickerOpen(false);
                  return;
                }
                const rect = pickerRef.current?.getBoundingClientRect();
                const width = Math.min(286, window.innerWidth - 24);
                const height = 260;
                const below = window.innerHeight - (rect?.bottom || 0);
                setPickerPosition({
                  position: "fixed",
                  width,
                  maxHeight: height,
                  overflowY: "auto",
                  left: Math.max(
                    12,
                    Math.min(window.innerWidth - width - 12, rect?.left || 12),
                  ),
                  top:
                    below >= height + 20
                      ? (rect?.bottom || 12) + 8
                      : Math.max(12, (rect?.top || height + 20) - height - 8),
                  right: "auto",
                  bottom: "auto",
                  zIndex: 30000,
                });
                setPickerOpen(true);
              }}
            >
              <SmilePlus />
            </button>
            {pickerOpen && (
              <div
                className="emoji-picker-popover"
                style={pickerPosition || undefined}
                role="dialog"
                aria-label="Choose a reaction"
              >
                {MORE_EMOJIS.map((emoji) => (
                  <button
                    type="button"
                    key={emoji}
                    title={`React with ${emoji}`}
                    onClick={(event) =>
                      toggleReaction(emoji, event.currentTarget)
                    }
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
          {EMOJIS.map((emoji) => {
            const rows = messageReactions.filter(
              (item) => item.emoji === emoji,
            );
            const active = rows.some((item) => item.user_id === userId);
            return (
              <button
                className={active ? "active" : ""}
                key={emoji}
                onClick={(event) => toggleReaction(emoji, event.currentTarget)}
              >
                {emoji}
                {rows.length ? <small>{rows.length}</small> : null}
              </button>
            );
          })}
        </div>
        {canPin && (
          <button
            title="Pin message"
            onClick={async () => {
              try {
                await pinGroupMessage(conversationId, message, userId);
                onChanged();
              } catch (error) {
                onNotice?.(error.message);
              }
            }}
          >
            <Pin />
          </button>
        )}
        <button
          title="Remind me in one hour"
          onClick={async () => {
            await remindAboutMessage(
              userId,
              kind,
              conversationId,
              message,
              new Date(Date.now() + 3600000).toISOString(),
              mentions.filter((mention) => mention.message_id === message.id),
            );
            onNotice?.("Reminder set for one hour from now.");
          }}
        >
          <Timer />
        </button>
        <button
          title="Forward message"
          onClick={async () => {
            const target = await promptInApp(
              "Paste the destination conversation ID. Prefix group conversations with group:",
              "",
              {
                title: "Forward message",
                inputLabel: "Conversation ID",
                confirmLabel: "Forward",
              },
            );
            if (!target) return;
            const groupTarget = target.startsWith("group:");
            const result = await supabase.rpc("forward_crew_message", {
              target_kind: groupTarget ? "group" : "dm",
              target_id: target.replace(/^group:/, "").trim(),
              source_kind: kind,
              source_id: message.id,
            });
            onNotice?.(result.error?.message || "Message forwarded.");
          }}
        >
          <Forward />
        </button>
        <button
          title="Report with evidence"
          onClick={async () => {
            const reason = await promptInApp(
              "Tell the Captain what happened. A protected copy of this message will be saved with the report.",
              "",
              {
                title: "Report message",
                inputLabel: "Reason",
                confirmLabel: "Submit report",
              },
            );
            if (!reason?.trim()) return;
            const result = await supabase
              .from("moderation_evidence_snapshots")
              .insert({
                conversation_kind: kind,
                conversation_id: conversationId,
                reported_user_id: message.sender_id,
                submitted_by: userId,
                message_context: [
                  {
                    id: message.id,
                    sender_id: message.sender_id,
                    content: message.content,
                    created_at: message.created_at,
                    reason: reason.trim(),
                  },
                ],
              });
            onNotice?.(
              result.error?.message ||
                "Report submitted with a protected evidence copy.",
            );
          }}
        >
          <Flag />
        </button>
        {receipts.some(
          (item) => item.message_id === message.id && item.user_id !== userId,
        ) && (
          <small className="message-seen-count">
            Seen by{" "}
            {
              receipts.filter(
                (item) =>
                  item.message_id === message.id && item.user_id !== userId,
              ).length
            }
          </small>
        )}
      </div>
    </>
  );
}

export function ConversationDetails({
  kind,
  conversationId,
  userId,
  onNotice,
  archived = false,
  autoArchiveDays = "",
  onArchiveToggle,
  onAutoArchiveChange,
}) {
  const [reminders, setReminders] = useState([]);
  const [media, setMedia] = useState([]);
  const [links, setLinks] = useState([]);
  const [preview, setPreview] = useState(null);
  const [mediaFilter, setMediaFilter] = useState("all");
  const [selectedMedia, setSelectedMedia] = useState([]);
  const [personalSettings, setPersonalSettings] = useState({
    folder: "inbox",
    custom_label: "",
    custom_icon: "",
    personal_description: "",
    read_receipts_enabled: true,
    timestamp_style: "compact",
  });
  const [savedFolder, setSavedFolder] = useState("inbox");
  const [loading, setLoading] = useState(true);
  async function load() {
    try {
      const [
        nextReminders,
        attachmentsResult,
        messagesResult,
        preferenceResult,
      ] = await Promise.all([
        getMessageReminders(userId, kind, conversationId),
        supabase
          .from("message_attachments")
          .select("*")
          .eq("conversation_kind", kind)
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: false }),
        supabase
          .from(kind === "group" ? "group_messages" : "dm_messages")
          .select("id,content,created_at")
          .eq(kind === "group" ? "group_id" : "conversation_id", conversationId)
          .order("created_at", { ascending: false })
          .limit(250),
        supabase
          .from("conversation_preferences")
          .select(
            "folder,custom_label,custom_icon,personal_description,read_receipts_enabled,timestamp_style",
          )
          .eq("user_id", userId)
          .eq("conversation_kind", kind)
          .eq("conversation_id", conversationId)
          .maybeSingle(),
      ]);
      setReminders(nextReminders || []);
      setMedia(attachmentsResult.data || []);
      const foundLinks = [];
      for (const message of messagesResult.data || []) {
        for (const match of String(message.content || "").matchAll(
          /https?:\/\/[^\s<]+/gi,
        )) {
          foundLinks.push({
            messageId: message.id,
            url: match[0].replace(/[),.!?]+$/, ""),
            createdAt: message.created_at,
          });
        }
      }
      setLinks(foundLinks.slice(0, 60));
      if (preferenceResult.data) {
        setPersonalSettings((current) => ({
          ...current,
          ...preferenceResult.data,
        }));
        setSavedFolder(preferenceResult.data.folder || "inbox");
      }
    } catch (error) {
      onNotice?.(error.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [kind, conversationId, userId]);
  async function copyId() {
    try {
      await navigator.clipboard.writeText(conversationId);
      onNotice?.("Conversation ID copied.");
    } catch {
      onNotice?.(`Conversation ID: ${conversationId}`);
    }
  }
  async function deleteSharedMedia(item) {
    if (
      !(await confirmInApp(
        "Remove this shared item from the conversation? The stored file will also be deleted.",
        {
          title: "Remove shared media?",
          confirmLabel: "Remove",
          danger: true,
        },
      ))
    )
      return;
    try {
      await removeStagedMessageAttachment(item.id);
      setMedia((current) => current.filter((entry) => entry.id !== item.id));
      setPreview(null);
      onNotice?.("Shared media removed.");
    } catch (error) {
      onNotice?.(error.message || "The shared media could not be removed.");
    }
  }
  async function savePersonalSettings(event) {
    event.preventDefault();
    const changes = {
      ...personalSettings,
      custom_label: personalSettings.custom_label.trim() || null,
      custom_icon: personalSettings.custom_icon.trim() || null,
      personal_description:
        personalSettings.personal_description.trim() || null,
      folder: personalSettings.folder.trim() || "inbox",
      recently_viewed_at: new Date().toISOString(),
    };
    if (
      changes.folder !== savedFolder &&
      !(await confirmInApp(
        `Move this conversation from “${savedFolder}” to “${changes.folder}”?`,
        {
          title: "Move conversation?",
          confirmLabel: "Move conversation",
        },
      ))
    )
      return;
    const { error } = await supabase.from("conversation_preferences").upsert(
      {
        user_id: userId,
        conversation_kind: kind,
        conversation_id: conversationId,
        ...changes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,conversation_kind,conversation_id" },
    );
    onNotice?.(
      error ? error.message : "Your conversation organization is saved.",
    );
    if (!error) setSavedFolder(changes.folder);
  }
  return (
    <>
      <section className="conversation-details-panel">
        <div className="conversation-id-card">
          <span>
            <Hash />{" "}
            {kind === "group" ? "Group conversation ID" : "Conversation ID"}
          </span>
          <code>{conversationId}</code>
          <button type="button" onClick={copyId}>
            <Copy /> Copy ID
          </button>
        </div>
        {(onArchiveToggle || onAutoArchiveChange) && (
          <section className="conversation-detail-archive">
            <div>
              <strong>Archive settings</strong>
              <small>
                Keep inactive conversations out of your active list without
                deleting them.
              </small>
            </div>
            {onArchiveToggle && (
              <button type="button" onClick={onArchiveToggle}>
                {archived ? "Restore conversation" : "Archive conversation"}
              </button>
            )}
            {onAutoArchiveChange && (
              <label>
                <span>Auto archive</span>
                <select
                  value={autoArchiveDays || ""}
                  onChange={(event) =>
                    onAutoArchiveChange(
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                >
                  <option value="">Off</option>
                  <option value="7">7 days</option>
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                  <option value="60">60 days</option>
                  <option value="90">90 days</option>
                </select>
              </label>
            )}
          </section>
        )}
        <form
          className="conversation-personal-settings"
          onSubmit={savePersonalSettings}
        >
          <header>
            <Hash />
            <span>
              <strong>Your conversation organization</strong>
              <small>Only you can see these labels and notes.</small>
            </span>
          </header>
          <div className="conversation-personal-grid">
            <label>
              <span>Folder</span>
              <input
                value={personalSettings.folder}
                maxLength="40"
                list={`conversation-folders-${conversationId}`}
                onChange={(event) =>
                  setPersonalSettings((current) => ({
                    ...current,
                    folder: event.target.value,
                  }))
                }
              />
              <datalist id={`conversation-folders-${conversationId}`}>
                <option value="inbox" />
                <option value="friends" />
                <option value="meetups" />
                <option value="important" />
                <option value="muted" />
              </datalist>
            </label>
            <label>
              <span>Private label</span>
              <input
                value={personalSettings.custom_label || ""}
                maxLength="60"
                placeholder="Game night crew"
                onChange={(event) =>
                  setPersonalSettings((current) => ({
                    ...current,
                    custom_label: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              <span>Personal icon</span>
              <input
                value={personalSettings.custom_icon || ""}
                maxLength="16"
                placeholder="🎮"
                onChange={(event) =>
                  setPersonalSettings((current) => ({
                    ...current,
                    custom_icon: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              <span>Timestamps</span>
              <select
                value={personalSettings.timestamp_style}
                onChange={(event) =>
                  setPersonalSettings((current) => ({
                    ...current,
                    timestamp_style: event.target.value,
                  }))
                }
              >
                <option value="compact">Compact</option>
                <option value="local">Local time</option>
                <option value="full">Full date and time</option>
              </select>
            </label>
          </div>
          <label>
            <span>Private description</span>
            <textarea
              value={personalSettings.personal_description || ""}
              maxLength="300"
              rows="2"
              onChange={(event) =>
                setPersonalSettings((current) => ({
                  ...current,
                  personal_description: event.target.value,
                }))
              }
            />
          </label>
          <label className="conversation-private-toggle">
            <input
              type="checkbox"
              checked={personalSettings.read_receipts_enabled !== false}
              onChange={(event) =>
                setPersonalSettings((current) => ({
                  ...current,
                  read_receipts_enabled: event.target.checked,
                }))
              }
            />
            Share read receipts in this conversation
          </label>
          <button type="submit">Save organization</button>
        </form>
        <section className="conversation-detail-section">
          <header>
            <Timer />
            <span>
              <strong>Message reminders</strong>
              <small>Remove reminders you no longer need.</small>
            </span>
          </header>
          {loading ? (
            <p className="micro-copy">Loading reminders…</p>
          ) : reminders.length ? (
            <div className="message-reminder-list">
              {reminders.map((reminder) => (
                <article key={reminder.id}>
                  <div>
                    <strong>
                      <FormattedMessage
                        mentions={reminder.mention_snapshot || []}
                      >
                        {reminder.message_excerpt || "Message reminder"}
                      </FormattedMessage>
                    </strong>
                    <small>
                      {reminder.delivered_at ? "Delivered " : "Due "}
                      {new Date(
                        reminder.delivered_at || reminder.remind_at,
                      ).toLocaleString()}
                    </small>
                  </div>
                  <button
                    type="button"
                    title="Remove reminder"
                    onClick={async () => {
                      await deleteMessageReminder(reminder.id, userId);
                      await load();
                      onNotice?.("Message reminder removed.");
                    }}
                  >
                    <Trash2 /> Remove
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <p className="micro-copy">
              No message reminders for this conversation.
            </p>
          )}
        </section>
        <section className="conversation-detail-section conversation-media-section">
          <header className="conversation-media-heading">
            <Paperclip />
            <span>
              <strong>Shared media</strong>
              <small>
                Images, files, voice messages, and links from this conversation.
              </small>
            </span>
          </header>
          <div className="conversation-media-gallery">
            <div className="conversation-media-filters" role="tablist">
              {["all", "image", "video", "audio", "document", "link"].map(
                (value) => (
                  <button
                    type="button"
                    role="tab"
                    key={value}
                    aria-selected={mediaFilter === value}
                    className={mediaFilter === value ? "active" : ""}
                    onClick={() => setMediaFilter(value)}
                  >
                    {value[0].toUpperCase() + value.slice(1)}
                  </button>
                ),
              )}
              {selectedMedia.length > 0 && (
                <button
                  type="button"
                  className="conversation-media-download"
                  onClick={() => {
                    selectedMedia.forEach(({ item, url }, index) => {
                      window.setTimeout(() => {
                        const anchor = document.createElement("a");
                        anchor.href = url;
                        anchor.download = item.file_name || `attachment-${index + 1}`;
                        anchor.rel = "noopener";
                        document.body.append(anchor);
                        anchor.click();
                        anchor.remove();
                      }, index * 120);
                    });
                    onNotice?.(
                      `Downloading ${selectedMedia.length} selected attachment${selectedMedia.length === 1 ? "" : "s"}.`,
                    );
                  }}
                >
                  Download selected ({selectedMedia.length})
                </button>
              )}
            </div>
            {media
              .filter((item) => {
                if (mediaFilter === "all") return true;
                if (mediaFilter === "image")
                  return item.mime_type?.startsWith("image/");
                if (mediaFilter === "video")
                  return item.mime_type?.startsWith("video/");
                if (mediaFilter === "audio")
                  return (
                    item.mime_type?.startsWith("audio/") ||
                    item.duration_seconds
                  );
                if (mediaFilter === "document")
                  return !/^(image|video|audio)\//.test(item.mime_type || "");
                return false;
              })
              .map((item) => (
                <SharedMediaAttachment
                  key={item.id}
                  item={item}
                  userId={userId}
                  onPreview={setPreview}
                  onDelete={deleteSharedMedia}
                  onNotice={onNotice}
                  selected={selectedMedia.some(
                    (entry) => entry.item.id === item.id,
                  )}
                  onSelection={(entry, checked) =>
                    setSelectedMedia((current) =>
                      checked
                        ? [...current.filter((value) => value.item.id !== item.id), entry]
                        : current.filter((value) => value.item.id !== item.id),
                    )
                  }
                />
              ))}
            {(mediaFilter === "all" || mediaFilter === "link") &&
              links.map((item) => (
                <button
                  type="button"
                  key={`${item.messageId}-${item.url}`}
                  onClick={async () => {
                    if (
                      suspiciousLink(item.url) &&
                      !(await confirmInApp(
                        `This link uses an unusual address:\n${item.url}`,
                        {
                          title: "Open suspicious link?",
                          confirmLabel: "Open link",
                        },
                      ))
                    )
                      return;
                    window.desktop?.openExternal
                      ? window.desktop.openExternal(item.url)
                      : window.open(item.url, "_blank", "noopener,noreferrer");
                  }}
                >
                  <span className="conversation-media-type">LINK</span>
                  <strong>{new URL(item.url).hostname}</strong>
                  <small>{item.url}</small>
                </button>
              ))}
            {!media.length && !links.length && (
              <p className="micro-copy">Nothing has been shared here yet.</p>
            )}
          </div>
        </section>
      </section>
      {preview && (
        <AttachmentPreviewDialog
          preview={preview}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}

export function ConversationNotificationControl({
  kind,
  conversationId,
  userId,
  preference,
  onChanged,
  expanded = false,
}) {
  const level = preference?.notification_level || "all";
  const mutedUntil = preference?.muted_until
    ? new Date(preference.muted_until)
    : null;
  const muteActive = mutedUntil && mutedUntil > new Date();
  async function save(changes) {
    await saveConversationPreference(userId, kind, conversationId, changes);
    onChanged();
  }
  return (
    <div
      className={`conversation-preference-controls${expanded ? " expanded" : ""}`}
    >
      <header>
        <span className="conversation-preference-icon">
          {level === "none" ? <BellOff /> : <BellRing />}
        </span>
        <div>
          <strong>Choose your alerts</strong>
          <p>
            These settings only affect this{" "}
            {kind === "group" ? "group" : "conversation"}.
          </p>
        </div>
      </header>
      <fieldset className="notification-level-options">
        <legend>Notify me for</legend>
        {[
          ["all", "All messages", "Get an alert for every new message."],
          [
            "mentions",
            "Mentions only",
            "Alert me when someone uses my name or @everyone.",
          ],
          ["none", "Nothing", "Keep this conversation quiet."],
        ].map(([value, title, detail]) => (
          <label className={level === value ? "active" : ""} key={value}>
            <input
              type="radio"
              name={`notification-level-${kind}-${conversationId}`}
              checked={level === value}
              onChange={() =>
                save({
                  notification_level: value,
                  folder:
                    value === "none" ? "muted" : preference?.folder || "inbox",
                })
              }
            />
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <section className="conversation-temporary-mute">
        <div>
          <strong>Temporary mute</strong>
          <small>
            {muteActive
              ? `Quiet until ${mutedUntil.toLocaleString()}`
              : "Pause optional alerts for an exact amount of time."}
          </small>
        </div>
        <select
          aria-label="Temporary mute duration"
          value=""
          onChange={(event) => {
            const minutes = Number(event.target.value || 0);
            if (!minutes) return;
            save({
              muted_until: new Date(Date.now() + minutes * 60000).toISOString(),
            });
          }}
        >
          <option value="">Choose duration</option>
          <option value="15">15 minutes</option>
          <option value="60">1 hour</option>
          <option value="480">8 hours</option>
          <option value="1440">24 hours</option>
          <option value="10080">7 days</option>
        </select>
        {muteActive && (
          <button type="button" onClick={() => save({ muted_until: null })}>
            End mute now
          </button>
        )}
      </section>
      <label className="conversation-first-mention">
        <input
          type="checkbox"
          checked={Boolean(preference?.first_mention_only)}
          onChange={(event) =>
            save({ first_mention_only: event.target.checked })
          }
        />
        <span>
          <strong>First mention only</strong>
          <small>
            During a burst of repeated mentions, alert once and keep the rest
            in the conversation.
          </small>
        </span>
      </label>
    </div>
  );
}
