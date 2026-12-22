import { useEffect, useRef, useState } from "react";
import {
  AtSign,
  BellOff,
  CalendarClock,
  History,
  Mic,
  Paperclip,
  Plus,
  Send,
  Square,
  Timer,
  Trash2,
} from "lucide-react";
import { confirmInApp } from "./InAppDialog";
import { supabase } from "../lib/supabase";
import { shouldSendOnEnter } from "../lib/messageBehavior.mjs";
import {
  getPreferences,
  loadDraft,
  markConversationRead,
  saveDraft,
} from "../lib/preferences";
import {
  cancelScheduledConversationMessage,
  getScheduledConversationMessages,
} from "../lib/crewFeatures";

export const activeConversation = { current: null };

function audioBufferToWav(buffer, startSeconds, endSeconds) {
  const start = Math.max(0, Math.floor(startSeconds * buffer.sampleRate));
  const end = Math.min(
    buffer.length,
    Math.max(start + 1, Math.ceil(endSeconds * buffer.sampleRate)),
  );
  const frames = end - start;
  const channels = Math.min(2, buffer.numberOfChannels);
  const output = new ArrayBuffer(44 + frames * channels * 2);
  const view = new DataView(output);
  const write = (offset, value) =>
    [...value].forEach((character, index) =>
      view.setUint8(offset + index, character.charCodeAt(0)),
    );
  write(0, "RIFF");
  view.setUint32(4, 36 + frames * channels * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, frames * channels * 2, true);
  const source = Array.from({ length: channels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
  let offset = 44;
  for (let frame = start; frame < end; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, source[channel][frame] || 0));
      view.setInt16(
        offset,
        sample < 0 ? sample * 0x8000 : sample * 0x7fff,
        true,
      );
      offset += 2;
    }
  }
  return new Blob([output], { type: "audio/wav" });
}

function VoiceAttachmentEditor({ attachment, disabled, onUpdate, onNotice }) {
  const audioRef = useRef(null);
  const [buffer, setBuffer] = useState(null);
  const [peaks, setPeaks] = useState([]);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Number(attachment.durationSeconds || 0));
  const [processing, setProcessing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);

  useEffect(() => {
    let active = true;
    const context = new AudioContext();
    attachment.file
      .arrayBuffer()
      .then((bytes) => context.decodeAudioData(bytes))
      .then((decoded) => {
        if (!active) return;
        setBuffer(decoded);
        setStart(0);
        setEnd(decoded.duration);
        const samples = decoded.getChannelData(0);
        const bars = 56;
        const block = Math.max(1, Math.floor(samples.length / bars));
        setPeaks(
          Array.from({ length: bars }, (_, index) => {
            let peak = 0;
            const limit = Math.min(samples.length, (index + 1) * block);
            for (let cursor = index * block; cursor < limit; cursor += 1)
              peak = Math.max(peak, Math.abs(samples[cursor] || 0));
            return peak;
          }),
        );
      })
      .catch(() => onNotice?.("This recording could not be prepared for trimming."))
      .finally(() => context.close());
    return () => {
      active = false;
    };
  }, [attachment.file, onNotice]);

  if (!buffer) return <small>Preparing waveform…</small>;
  const duration = buffer.duration;
  return (
    <div className="voice-waveform-editor">
      <audio
        ref={audioRef}
        preload="metadata"
        src={attachment.previewUrl}
        onTimeUpdate={(event) => setPlayhead(event.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setPlayhead(0);
        }}
      />
      <div className="voice-preview-controls">
        <button
          type="button"
          disabled={disabled}
          aria-label={playing ? "Pause voice-message preview" : "Play voice-message preview"}
          onClick={async () => {
            const audio = audioRef.current;
            if (!audio) return;
            if (audio.paused) {
              await audio.play();
              setPlaying(true);
            } else {
              audio.pause();
              setPlaying(false);
            }
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          min="0"
          max={Math.max(0.1, duration)}
          step="0.05"
          value={Math.min(playhead, duration)}
          aria-label="Voice-message preview position"
          onChange={(event) => {
            const next = Number(event.target.value);
            if (audioRef.current) audioRef.current.currentTime = next;
            setPlayhead(next);
          }}
        />
        <span>{playhead.toFixed(1)}s / {duration.toFixed(1)}s</span>
      </div>
      <div className="voice-waveform" aria-label="Voice recording waveform">
        {peaks.map((peak, index) => {
          const position = (index / Math.max(1, peaks.length - 1)) * duration;
          const selected = position >= start && position <= end;
          return (
            <i
              key={index}
              className={selected ? "selected" : ""}
              style={{ height: `${Math.max(12, peak * 100)}%` }}
            />
          );
        })}
      </div>
      <div className="voice-trim-controls">
        <label>
          Start {start.toFixed(1)}s
          <input
            type="range"
            min="0"
            max={Math.max(0.1, duration - 0.1)}
            step="0.1"
            value={start}
            disabled={disabled || processing}
            onChange={(event) =>
              setStart(Math.min(Number(event.target.value), end - 0.1))
            }
          />
        </label>
        <label>
          End {end.toFixed(1)}s
          <input
            type="range"
            min="0.1"
            max={duration}
            step="0.1"
            value={end}
            disabled={disabled || processing}
            onChange={(event) =>
              setEnd(Math.max(Number(event.target.value), start + 0.1))
            }
          />
        </label>
        <button
          type="button"
          disabled={disabled || processing || end - start < 0.1}
          onClick={async () => {
            setProcessing(true);
            try {
              const blob = audioBufferToWav(buffer, start, end);
              const file = new File(
                [blob],
                `voice-message-${Date.now()}-trimmed.wav`,
                { type: "audio/wav" },
              );
              onUpdate(file, end - start);
              onNotice?.("Voice-message trim applied. Preview it before sending.");
            } finally {
              setProcessing(false);
            }
          }}
        >
          {processing ? "Trimming…" : "Apply trim"}
        </button>
      </div>
    </div>
  );
}

function ImageAnnotationEditor({ attachment, onClose, onSave, onNotice }) {
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const actionsRef = useRef([]);
  const dragRef = useRef(null);
  const [mode, setMode] = useState("arrow");
  const [note, setNote] = useState("");
  const [revision, setRevision] = useState(0);

  const draw = () => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const action of actionsRef.current) {
      if (action.kind === "highlight") {
        context.fillStyle = "rgba(255, 225, 77, 0.34)";
        context.strokeStyle = "#ffe14d";
        context.lineWidth = Math.max(3, canvas.width / 220);
        context.fillRect(action.x, action.y, action.w, action.h);
        context.strokeRect(action.x, action.y, action.w, action.h);
      } else if (action.kind === "note") {
        context.font = `700 ${Math.max(16, canvas.width / 32)}px sans-serif`;
        context.lineWidth = Math.max(3, canvas.width / 260);
        context.strokeStyle = "#07101f";
        context.fillStyle = "#ffffff";
        context.strokeText(action.text, action.x, action.y);
        context.fillText(action.text, action.x, action.y);
      } else {
        const angle = Math.atan2(action.y2 - action.y1, action.x2 - action.x1);
        const head = Math.max(14, canvas.width / 28);
        context.strokeStyle = "#ff5577";
        context.fillStyle = "#ff5577";
        context.lineWidth = Math.max(4, canvas.width / 180);
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(action.x1, action.y1);
        context.lineTo(action.x2, action.y2);
        context.stroke();
        context.beginPath();
        context.moveTo(action.x2, action.y2);
        context.lineTo(
          action.x2 - head * Math.cos(angle - Math.PI / 6),
          action.y2 - head * Math.sin(angle - Math.PI / 6),
        );
        context.lineTo(
          action.x2 - head * Math.cos(angle + Math.PI / 6),
          action.y2 - head * Math.sin(angle + Math.PI / 6),
        );
        context.closePath();
        context.fill();
      }
    }
  };

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      imageRef.current = image;
      draw();
    };
    image.onerror = () => onNotice?.("This image could not be opened for markup.");
    image.src = attachment.previewUrl;
  }, [attachment.previewUrl]);

  useEffect(draw, [revision]);

  const point = (event) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  return (
    <div className="image-annotation-backdrop" role="dialog" aria-modal="true" aria-label="Annotate image">
      <section className="image-annotation-dialog">
        <header>
          <div>
            <span>IMAGE REPLY</span>
            <h2>Annotate before sending</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close annotation editor">×</button>
        </header>
        <div className="image-annotation-toolbar" role="toolbar" aria-label="Image markup tools">
          {[["arrow", "Arrow"], ["highlight", "Highlight"], ["note", "Note"]].map(([value, label]) => (
            <button type="button" key={value} className={mode === value ? "active" : ""} onClick={() => setMode(value)}>{label}</button>
          ))}
          <label>
            Note text
            <input value={note} maxLength="80" onChange={(event) => setNote(event.target.value)} disabled={mode !== "note"} />
          </label>
          <button
            type="button"
            disabled={!actionsRef.current.length}
            onClick={() => { actionsRef.current.pop(); setRevision((value) => value + 1); }}
          >
            Undo
          </button>
        </div>
        <div className="image-annotation-canvas-wrap">
          <canvas
            ref={canvasRef}
            tabIndex="0"
            aria-label="Image annotation canvas"
            onPointerDown={(event) => {
              const start = point(event);
              if (mode === "note") {
                if (!note.trim()) return onNotice?.("Enter a short note first.");
                actionsRef.current.push({ kind: "note", ...start, text: note.trim() });
                setRevision((value) => value + 1);
                return;
              }
              dragRef.current = start;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={(event) => {
              const start = dragRef.current;
              if (!start) return;
              const end = point(event);
              dragRef.current = null;
              actionsRef.current.push(
                mode === "highlight"
                  ? { kind: "highlight", x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) }
                  : { kind: "arrow", x1: start.x, y1: start.y, x2: end.x, y2: end.y },
              );
              setRevision((value) => value + 1);
            }}
          />
        </div>
        <footer>
          <button type="button" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="primary"
            onClick={() =>
              canvasRef.current?.toBlob((blob) => {
                if (!blob) return onNotice?.("The annotated image could not be prepared.");
                onSave(new File([blob], `annotated-${Date.now()}.png`, { type: "image/png" }));
              }, "image/png")
            }
          >
            Use annotated image
          </button>
        </footer>
      </section>
    </div>
  );
}

function formattedParts(source, prefix = "format") {
  const parts = [];
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\|\|([^|\n]+)\|\|/g;
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    parts.push(source.slice(cursor, match.index));
    parts.push(
      match[1] !== undefined ? (
        <strong key={`${prefix}-${match.index}`}>
          <em>{match[1]}</em>
        </strong>
      ) : match[2] !== undefined ? (
        <em key={`${prefix}-${match.index}`}>{match[2]}</em>
      ) : (
        <strong key={`${prefix}-${match.index}`}>{match[3]}</strong>
      ),
    );
    cursor = match.index + match[0].length;
  }
  parts.push(source.slice(cursor));
  return parts;
}

export function FormattedMessage({ children, mentions = [] }) {
  const source = String(children ?? "");
  if (!mentions.length)
    return <span className="formatted-message">{formattedParts(source)}</span>;
  const tokens = mentions
    .map((mention) => ({
      ...mention,
      token:
        mention.mention_kind === "user"
          ? `@${mention.username_snapshot}`
          : `@${mention.mention_kind}`,
    }))
    .sort((a, b) => b.token.length - a.token.length);
  const pattern = new RegExp(
    tokens
      .map((item) => item.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|"),
    "gi",
  );
  const parts = [];
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    parts.push(
      ...formattedParts(
        source.slice(cursor, match.index),
        `before-${match.index}`,
      ),
    );
    const mention = tokens.find(
      (item) => item.token.toLowerCase() === match[0].toLowerCase(),
    );
    const label =
      mention?.mention_kind === "user"
        ? mention.username_snapshot
        : mention?.mention_kind;
    parts.push(
      mention?.account_deleted ? (
        <span
          key={`mention-${match.index}`}
          className="message-mention deleted"
          aria-label="Mentioned former member"
        >
          <AtSign />
          Former member
        </span>
      ) : (
        <a
          key={`mention-${match.index}`}
          className="message-mention"
          href={`Profile.html?id=${encodeURIComponent(mention?.mentioned_user_id || "")}`}
          aria-label={`Mentioned ${label || "former member"}`}
        >
          <AtSign />
          {label}
        </a>
      ),
    );
    cursor = match.index + match[0].length;
  }
  parts.push(...formattedParts(source.slice(cursor), "after"));
  return <span className="formatted-message">{parts}</span>;
}

export function OnDemandTranslation({ text, mentions = [], onNotice }) {
  const [translation, setTranslation] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  async function translate() {
    if (translation) return setExpanded((value) => !value);
    const TranslatorApi = window.Translator;
    const DetectorApi = window.LanguageDetector;
    if (!TranslatorApi?.create || !DetectorApi?.create) {
      onNotice?.(
        "On-device translation is not available in this version of Windows or CrewDeck yet.",
      );
      return;
    }
    setBusy(true);
    try {
      const detector = await DetectorApi.create();
      const detected = await detector.detect(String(text || ""));
      detector.destroy?.();
      const sourceLanguage = detected?.[0]?.detectedLanguage;
      const targetLanguage = (navigator.language || "en").split("-")[0];
      if (!sourceLanguage || sourceLanguage === targetLanguage) {
        onNotice?.("This message already appears to use your device language.");
        return;
      }
      const availability = await TranslatorApi.availability?.({
        sourceLanguage,
        targetLanguage,
      });
      if (availability === "unavailable") {
        onNotice?.("That language pair is not available for on-device translation.");
        return;
      }
      if (availability === "downloadable") {
        const accepted = await confirmInApp({
          title: "Download translation language files?",
          message:
            "CrewDeck will ask the browser to download its language model. The message itself stays on this device and is not sent to a translation service.",
          confirmText: "Download and translate",
        });
        if (!accepted) return;
      }
      const translator = await TranslatorApi.create({
        sourceLanguage,
        targetLanguage,
      });
      setTranslation(await translator.translate(String(text || "")));
      translator.destroy?.();
      setExpanded(true);
    } catch (error) {
      onNotice?.(error?.message || "This message could not be translated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="message-translation-wrap">
      <FormattedMessage mentions={mentions}>{text}</FormattedMessage>
      <button
        type="button"
        className="message-translate-button"
        disabled={busy || String(text || "").trim().length < 2}
        onClick={translate}
      >
        {busy ? "Translating…" : translation && expanded ? "Hide translation" : translation ? "Show translation" : "Translate"}
      </button>
      {translation && expanded && (
        <span className="message-translation-result">
          <strong>On-device translation</strong>
          <span>{translation}</span>
        </span>
      )}
    </span>
  );
}

export function MessageReplyQuote({
  message,
  messages,
  people,
  className = "message-reply-quote",
  mentions = [],
}) {
  if (!message.is_reply && !message.reply_to_id) return null;
  const original = messages.find((item) => item.id === message.reply_to_id);
  const author =
    original && people.find((person) => person.id === original.sender_id);
  return (
    <blockquote className={className}>
      <strong>
        {original
          ? `Replying to ${author?.username || "Former member"}`
          : "Original message unavailable"}
      </strong>
      <span>
        {original ? (
          <FormattedMessage
            mentions={mentions.filter(
              (mention) => mention.message_id === original.id,
            )}
          >
            {original.content}
          </FormattedMessage>
        ) : (
          "Deleted or expired"
        )}
      </span>
    </blockquote>
  );
}

export function MessageNotices() {
  return (
    <aside className="message-notices">
      <p>
        <strong>Message Retention</strong> Messages are automatically deleted
        after 5 days due to storage limits. This applies to all conversations.
      </p>
      <p>
        <strong>Auto deleted messages cannot be recovered</strong> After the
        retention period, the Captain cannot restore deleted messages.
      </p>
    </aside>
  );
}

export default function MessageComposer({
  id,
  group = false,
  user,
  people,
  placeholder,
  onSend,
  onSendAttachment,
  onNotice,
  blockedUntil = 0,
  canBroadcast = false,
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [enterToSend, setEnterToSend] = useState(
    getPreferences().enterToSend !== false,
  );
  const [typers, setTypers] = useState({});
  const [clock, setClock] = useState(Date.now());
  const [silent, setSilent] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [expiresInMinutes, setExpiresInMinutes] = useState("");
  const [scheduled, setScheduled] = useState([]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [nativeShareFile, setNativeShareFile] = useState(null);
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [annotationAttachmentId, setAnnotationAttachmentId] = useState("");
  const [selectedMentions, setSelectedMentions] = useState([]);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [broadcastKind, setBroadcastKind] = useState(null);
  const [shareTyping, setShareTyping] = useState(true);
  const [spellcheckLanguage, setSpellcheckLanguage] = useState("en-US");
  const [undoSendSeconds, setUndoSendSeconds] = useState(5);
  const [queuedDelivery, setQueuedDelivery] = useState(null);
  const [deliveryState, setDeliveryState] = useState(null);
  const [formattingPreview, setFormattingPreview] = useState(false);
  const [maxAttachmentBytes, setMaxAttachmentBytes] = useState(
    10 * 1024 * 1024,
  );
  const recorderRef = useRef(null);
  const recordingStartedRef = useRef(0);
  const pendingAttachmentsRef = useRef([]);
  const channelRef = useRef(null);
  const inputRef = useRef(null);
  const sendingRef = useRef(false);
  const lastInput = useRef(0);
  const draftRef = useRef("");
  const draftSyncTimerRef = useRef(null);
  const undoSendTimerRef = useRef(null);
  useEffect(() => {
    const sync = (event) =>
      setEnterToSend((event.detail || getPreferences()).enterToSend !== false);
    window.addEventListener("desktop-preferences", sync);
    return () => window.removeEventListener("desktop-preferences", sync);
  }, []);
  useEffect(() => {
    window.desktop?.shareTarget?.get?.().then((target) => {
      if (!target?.base64 || !target?.mimeType) return;
      const bytes = Uint8Array.from(atob(target.base64), (character) =>
        character.charCodeAt(0),
      );
      setNativeShareFile(
        new File([bytes], target.name || "shared-file", {
          type: target.mimeType,
        }),
      );
    });
  }, [id]);
  useEffect(() => {
    setPendingAttachments((current) => {
      current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
  }, [id, group]);
  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments;
    const uploading = pendingAttachments.filter((item) => item.uploading);
    if (!uploading.length) {
      window.desktop?.badges?.setTaskbarProgress?.(-1);
      return;
    }
    const average =
      uploading.reduce((sum, item) => sum + Number(item.progress || 0), 0) /
      uploading.length;
    window.desktop?.badges?.setTaskbarProgress?.(average / 100);
  }, [pendingAttachments]);
  useEffect(
    () => () => {
      pendingAttachmentsRef.current.forEach((item) =>
        URL.revokeObjectURL(item.previewUrl),
      );
      window.desktop?.badges?.setTaskbarProgress?.(-1);
    },
    [],
  );
  useEffect(() => {
    let alive = true,
      ready = false;
    const context = { id, group };
    activeConversation.current = context;
    const savedDraft = loadDraft(user.id, id, group);
    setDraft(savedDraft);
    draftRef.current = savedDraft;
    markConversationRead(id, group);
    setTypers({});
    setSelectedMentions([]);
    setMentionQuery(null);
    setBroadcastKind(null);
    Promise.all([
      supabase
        .from("message_drafts")
        .select("content,updated_at")
        .eq("user_id", user.id)
        .eq("conversation_kind", group ? "group" : "dm")
        .eq("conversation_id", id)
        .maybeSingle(),
      supabase
        .from("conversation_preferences")
        .select(
          "typing_indicators_enabled,spellcheck_language,undo_send_seconds",
        )
        .eq("user_id", user.id)
        .eq("conversation_kind", group ? "group" : "dm")
        .eq("conversation_id", id)
        .maybeSingle(),
      supabase.rpc("current_attachment_limit_bytes"),
    ]).then(([remoteDraft, preference, attachmentLimit]) => {
      if (!alive) return;
      const syncedDraft = remoteDraft.data?.content || "";
      if (syncedDraft && !savedDraft) {
        setDraft(syncedDraft);
        draftRef.current = syncedDraft;
        saveDraft(user.id, id, group, syncedDraft);
      }
      setShareTyping(preference.data?.typing_indicators_enabled !== false);
      setSpellcheckLanguage(preference.data?.spellcheck_language || "en-US");
      setUndoSendSeconds(
        Math.max(0, Math.min(10, Number(preference.data?.undo_send_seconds ?? 5))),
      );
      const nextLimit = Number(attachmentLimit.data);
      if (Number.isFinite(nextLimit) && nextLimit > 0)
        setMaxAttachmentBytes(nextLimit);
    });
    const channel = supabase.channel(
      group ? `group-chat-${id}` : `conversation-${id}`,
      { config: { private: true } },
    );
    channel.on("broadcast", { event: "typing" }, ({ payload }) => {
      const sender = group ? payload?.userId : payload?.user_id;
      if (!alive || !sender || sender === user.id) return;
      setTypers((previous) => ({
        ...previous,
        [sender]: payload.typing ? Date.now() + 3000 : 0,
      }));
    });
    let lastSent = 0,
      wasTyping = false;
    const sendTyping = (typing) => {
      if (
        !shareTyping ||
        !ready ||
        (typing && wasTyping && Date.now() - lastSent < 700) ||
        (!typing && !wasTyping)
      )
        return;
      lastSent = Date.now();
      wasTyping = typing;
      channel
        .send({
          type: "broadcast",
          event: "typing",
          payload: group
            ? { userId: user.id, typing }
            : { user_id: user.id, typing },
        })
        .catch(() => {});
    };
    channelRef.current = sendTyping;
    supabase.realtime
      .setAuth()
      .then(() => {
        if (alive)
          channel.subscribe((status) => {
            ready = status === "SUBSCRIBED";
          });
      })
      .catch(() => {});
    const timer = setInterval(() => {
      sendTyping(
        Boolean(draftRef.current.trim()) &&
          Date.now() - lastInput.current < 2500,
      );
      setTypers((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(([, expiry]) => expiry > Date.now()),
        ),
      );
    }, 1000);
    return () => {
      sendTyping(false);
      alive = false;
      clearInterval(timer);
      clearTimeout(draftSyncTimerRef.current);
      channelRef.current = null;
      if (activeConversation.current === context)
        activeConversation.current = null;
      supabase.removeChannel(channel);
    };
  }, [id, group, user.id, shareTyping]);
  function persistDraft(value) {
    saveDraft(user.id, id, group, value);
    clearTimeout(draftSyncTimerRef.current);
    draftSyncTimerRef.current = window.setTimeout(async () => {
      if (value.trim()) {
        await supabase.from("message_drafts").upsert(
          {
            user_id: user.id,
            conversation_kind: group ? "group" : "dm",
            conversation_id: id,
            content: value,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,conversation_kind,conversation_id" },
        );
      } else {
        await supabase
          .from("message_drafts")
          .delete()
          .eq("user_id", user.id)
          .eq("conversation_kind", group ? "group" : "dm")
          .eq("conversation_id", id);
      }
    }, 650);
  }
  async function loadComposerHistory() {
    const kind = group ? "group" : "dm";
    const scheduledRows = await getScheduledConversationMessages(
      user.id,
      kind,
      id,
    );
    setScheduled(scheduledRows || []);
  }
  useEffect(() => {
    if (!toolsOpen) return;
    loadComposerHistory().catch(() => {});
  }, [toolsOpen, id, group, user.id]);
  useEffect(() => {
    setClock(Date.now());
    if (blockedUntil <= Date.now()) return undefined;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= blockedUntil) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [blockedUntil]);
  useEffect(() => {
    const markReadWhenVisible = () => {
      if (!document.hidden && document.hasFocus())
        markConversationRead(id, group);
    };
    window.addEventListener("focus", markReadWhenVisible);
    document.addEventListener("visibilitychange", markReadWhenVisible);
    return () => {
      window.removeEventListener("focus", markReadWhenVisible);
      document.removeEventListener("visibilitychange", markReadWhenVisible);
    };
  }, [id, group]);
  const names = Object.keys(typers)
    .filter(
      (key) =>
        typers[key] > Date.now() && people.some((person) => person.id === key),
    )
    .map(
      (key) =>
        people.find((person) => person.id === key)?.username || "Someone",
    );
  const slowModeSeconds = Math.max(
    0,
    Math.ceil((Number(blockedUntil) - clock) / 1000),
  );
  async function deliverQueuedMessage(queued) {
    clearTimeout(undoSendTimerRef.current);
    setQueuedDelivery(null);
    setDeliveryState({ kind: "sending", queued });
    try {
      const sent = await queued.send(
        {
          preventDefault() {},
          currentTarget: { elements: { message: { value: queued.content } } },
        },
        queued.delivery,
      );
      setDeliveryState(
        sent === false
          ? { kind: "failed", queued }
          : { kind: "sent", queued: null },
      );
      if (sent !== false)
        window.setTimeout(
          () =>
            setDeliveryState((current) =>
              current?.kind === "sent" ? null : current,
            ),
          2400,
        );
    } catch (error) {
      setDeliveryState({
        kind: "failed",
        queued,
        message: error?.message || "Message could not be sent.",
      });
    }
  }
  function undoQueuedMessage() {
    if (!queuedDelivery) return;
    clearTimeout(undoSendTimerRef.current);
    setDraft(queuedDelivery.content);
    draftRef.current = queuedDelivery.content;
    saveDraft(user.id, id, group, queuedDelivery.content);
    persistDraft(queuedDelivery.content);
    setQueuedDelivery(null);
    setDeliveryState(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  async function submit(event) {
    event.preventDefault();
    if (
      sendingRef.current ||
      queuedDelivery ||
      (!draft.trim() && !pendingAttachments.length) ||
      slowModeSeconds > 0
    )
      return;
    if (pendingAttachments.length && sendAt) {
      onNotice?.(
        "Attachments cannot be scheduled. Clear the schedule or send the attachment now.",
      );
      return;
    }
    if (
      broadcastKind &&
      people.filter((person) => person.id !== user.id).length > 4 &&
      !(await confirmInApp(
        `This will notify ${people.filter((person) => person.id !== user.id).length} people. Send it?`,
        {
          title: "Notify the whole conversation?",
          confirmLabel: "Send message",
        },
      ))
    )
      return;
    const content = draft.trim();
    const delivery = {
      silent,
      sendAt,
      content,
      mentionIds: selectedMentions.map((item) => item.id),
      broadcastKind,
      expiresInMinutes: expiresInMinutes ? Number(expiresInMinutes) : null,
    };
    if (undoSendSeconds > 0 && !pendingAttachments.length && !sendAt) {
      const queued = {
        id: crypto.randomUUID(),
        content,
        delivery,
        send: onSend,
        expiresAt: Date.now() + undoSendSeconds * 1000,
      };
      clearTimeout(undoSendTimerRef.current);
      setQueuedDelivery(queued);
      setDeliveryState({ kind: "queued", queued });
      setDraft("");
      draftRef.current = "";
      saveDraft(user.id, id, group, "");
      clearTimeout(draftSyncTimerRef.current);
      void supabase
        .from("message_drafts")
        .delete()
        .eq("user_id", user.id)
        .eq("conversation_kind", group ? "group" : "dm")
        .eq("conversation_id", id);
      channelRef.current?.(false);
      setSelectedMentions([]);
      setBroadcastKind(null);
      setMentionQuery(null);
      undoSendTimerRef.current = window.setTimeout(
        () => deliverQueuedMessage(queued),
        undoSendSeconds * 1000,
      );
      return;
    }
    sendingRef.current = true;
    setBusy(true);
    try {
      const sent = pendingAttachments.length
        ? await onSendAttachment?.(
            pendingAttachments.map(
              ({ file, durationSeconds, id: uploadId, isSpoiler }) => ({
                file,
                durationSeconds,
                uploadId,
                isSpoiler,
              }),
            ),
            {
              silent,
              content,
              mentionIds: selectedMentions.map((item) => item.id),
              broadcastKind,
              expiresInMinutes: expiresInMinutes
                ? Number(expiresInMinutes)
                : null,
              onProgress: (uploadId, progress, uploading = true) =>
                setPendingAttachments((current) =>
                  current.map((item) =>
                    item.id === uploadId
                      ? { ...item, uploading, progress }
                      : item,
                  ),
                ),
            },
          )
        : await onSend(event, delivery);
      if (sent !== false) {
        setDraft("");
        draftRef.current = "";
        saveDraft(user.id, id, group, "");
        clearTimeout(draftSyncTimerRef.current);
        await supabase
          .from("message_drafts")
          .delete()
          .eq("user_id", user.id)
          .eq("conversation_kind", group ? "group" : "dm")
          .eq("conversation_id", id);
        setPendingAttachments((current) => {
          current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
          return [];
        });
        channelRef.current?.(false);
        setSilent(false);
        setSendAt("");
        setExpiresInMinutes("");
        setSelectedMentions([]);
        setBroadcastKind(null);
        setMentionQuery(null);
        if (toolsOpen) await loadComposerHistory().catch(() => {});
      }
    } finally {
      sendingRef.current = false;
      setBusy(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }
  function queueAttachment(file, durationSeconds = null) {
    if (!file || !onSendAttachment) return;
    if (file.size > maxAttachmentBytes) {
      onNotice?.(
        `Choose a file that is ${Math.round(maxAttachmentBytes / 1024 / 1024)} MB or smaller for your current tier.`,
      );
      return;
    }
    setPendingAttachments((current) => {
      if (current.length >= 10) {
        onNotice?.("You can attach up to 10 files to one message.");
        return current;
      }
      return [
        ...current,
        {
          id: crypto.randomUUID(),
          file,
          durationSeconds,
          previewUrl: URL.createObjectURL(file),
          progress: 0,
          uploading: false,
          isSpoiler: false,
        },
      ];
    });
    setDeliveryOpen(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  async function pastePlainText() {
    try {
      const text = await navigator.clipboard.readText();
      const textarea = inputRef.current;
      const start = textarea?.selectionStart ?? draft.length;
      const end = textarea?.selectionEnd ?? start;
      const next = `${draft.slice(0, start)}${text}${draft.slice(end)}`.slice(
        0,
        900,
      );
      setDraft(next);
      draftRef.current = next;
      persistDraft(next);
      requestAnimationFrame(() => textarea?.focus());
    } catch {
      onNotice?.(
        "Clipboard access is unavailable. Use Ctrl+Shift+V to paste plain text.",
      );
    }
  }
  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onNotice?.("Voice recording is unavailable on this device.");
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const chunks = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "",
    });
    recorderRef.current = recorder;
    recordingStartedRef.current = Date.now();
    setRecording(true);
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      setRecording(false);
      recorderRef.current = null;
      const blob = new Blob(chunks, {
        type: recorder.mimeType || "audio/webm",
      });
      const file = new File([blob], `voice-message-${Date.now()}.webm`, {
        type: blob.type,
      });
      queueAttachment(file, (Date.now() - recordingStartedRef.current) / 1000);
    };
    recorder.start();
  }
  const mentionSuggestions =
    mentionQuery === null
      ? []
      : [
          ...(canBroadcast
            ? [
                { id: "everyone", username: "everyone", broadcast: true },
                { id: "here", username: "here", broadcast: true },
              ]
            : []),
          ...people.filter((person) => person.id !== user.id),
        ]
          .filter((person) =>
            person.username
              ?.toLowerCase()
              .startsWith(mentionQuery.toLowerCase()),
          )
          .slice(0, 8);
  function chooseMention(person) {
    const textarea = inputRef.current;
    const cursor = textarea?.selectionStart ?? draft.length;
    const before = draft
      .slice(0, cursor)
      .replace(/@[a-zA-Z0-9_]*$/, `@${person.username} `);
    const next = before + draft.slice(cursor);
    setDraft(next);
    draftRef.current = next;
    persistDraft(next);
    if (person.broadcast) setBroadcastKind(person.id);
    else
      setSelectedMentions((current) =>
        current.some((item) => item.id === person.id)
          ? current
          : [...current, person],
      );
    setMentionQuery(null);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(before.length, before.length);
    });
  }
  return (
    <>
      <div className="desktop-typing" role="status" aria-live="polite">
        {slowModeSeconds > 0
          ? `Slow mode · send again in ${slowModeSeconds}s`
          : names.length > 1
            ? "Many people typing…"
            : names.length
              ? `${names[0]} is typing…`
              : ""}
      </div>
      <form className="composer" onSubmit={submit}>
        {(selectedMentions.length > 0 || broadcastKind) && (
          <div
            className="composer-mention-chips"
            aria-label="Mentions in this message"
          >
            {broadcastKind && (
              <button
                type="button"
                onClick={() => setBroadcastKind(null)}
                aria-label={`Remove ${broadcastKind} mention`}
              >
                <AtSign />
                {broadcastKind} ·{" "}
                {people.filter((person) => person.id !== user.id).length}{" "}
                eligible ×
              </button>
            )}
            {selectedMentions.map((person) => (
              <button
                type="button"
                key={person.id}
                onClick={() =>
                  setSelectedMentions((current) =>
                    current.filter((item) => item.id !== person.id),
                  )
                }
                aria-label={`Remove mention for ${person.username}`}
              >
                <AtSign />
                {person.username} ×
              </button>
            ))}
          </div>
        )}
        {pendingAttachments.length > 0 && (
          <div
            className="pending-message-attachments"
            aria-label="Attachments waiting to send"
          >
            {pendingAttachments.map((pendingAttachment) => (
              <div
                className="pending-message-attachment"
                key={pendingAttachment.id}
              >
                <div className="pending-message-attachment-preview">
                  {pendingAttachment.file.type.startsWith("image/") ? (
                    <img
                      src={pendingAttachment.previewUrl}
                      alt="Attachment preview"
                    />
                  ) : pendingAttachment.file.type.startsWith("video/") ? (
                    <video
                      src={pendingAttachment.previewUrl}
                      muted
                      playsInline
                    />
                  ) : pendingAttachment.file.type.startsWith("audio/") ? (
                    <Mic />
                  ) : (
                    <Paperclip />
                  )}
                </div>
                <span>
                  <strong>
                    {pendingAttachment.durationSeconds
                      ? "Voice message ready"
                      : "Attachment ready"}
                  </strong>
                  <small>{pendingAttachment.file.name}</small>
                  {pendingAttachment.file.type.startsWith("image/") && (
                    <button
                      type="button"
                      className="pending-attachment-annotate"
                      disabled={busy || pendingAttachment.uploading}
                      onClick={() => setAnnotationAttachmentId(pendingAttachment.id)}
                    >
                      Annotate image
                    </button>
                  )}
                  {pendingAttachment.durationSeconds &&
                    pendingAttachment.file.type.startsWith("audio/") && (
                      <VoiceAttachmentEditor
                        attachment={pendingAttachment}
                        disabled={busy || pendingAttachment.uploading}
                        onNotice={onNotice}
                        onUpdate={(file, durationSeconds) =>
                          setPendingAttachments((current) =>
                            current.map((item) => {
                              if (item.id !== pendingAttachment.id) return item;
                              URL.revokeObjectURL(item.previewUrl);
                              return {
                                ...item,
                                file,
                                durationSeconds,
                                previewUrl: URL.createObjectURL(file),
                              };
                            }),
                          )
                        }
                      />
                    )}
                  {pendingAttachment.uploading && (
                    <>
                      <progress
                        max="100"
                        value={pendingAttachment.progress}
                        aria-label={`Upload progress for ${pendingAttachment.file.name}`}
                      />
                      <small className="message-upload-progress-label">
                        {Math.round(pendingAttachment.progress)}%
                      </small>
                    </>
                  )}
                  {(pendingAttachment.file.type.startsWith("image/") ||
                    pendingAttachment.file.type.startsWith("video/")) && (
                    <label className="pending-attachment-spoiler">
                      <input
                        type="checkbox"
                        checked={pendingAttachment.isSpoiler}
                        disabled={busy}
                        onChange={(event) =>
                          setPendingAttachments((current) =>
                            current.map((item) =>
                              item.id === pendingAttachment.id
                                ? { ...item, isSpoiler: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      <span>Hide as spoiler until opened</span>
                    </label>
                  )}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Remove ${pendingAttachment.file.name}`}
                  title="Remove attachment"
                  onClick={() =>
                    setPendingAttachments((current) => {
                      const match = current.find(
                        (item) => item.id === pendingAttachment.id,
                      );
                      if (match) URL.revokeObjectURL(match.previewUrl);
                      return current.filter(
                        (item) => item.id !== pendingAttachment.id,
                      );
                    })
                  }
                >
                  <Trash2 />
                </button>
                {pendingAttachments.length > 1 && (
                  <span className="pending-attachment-order">
                    <button
                      type="button"
                      disabled={
                        pendingAttachments[0]?.id === pendingAttachment.id
                      }
                      aria-label={`Move ${pendingAttachment.file.name} earlier`}
                      onClick={() =>
                        setPendingAttachments((current) => {
                          const index = current.findIndex(
                            (item) => item.id === pendingAttachment.id,
                          );
                          if (index <= 0) return current;
                          const next = [...current];
                          [next[index - 1], next[index]] = [
                            next[index],
                            next[index - 1],
                          ];
                          return next;
                        })
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={
                        pendingAttachments.at(-1)?.id === pendingAttachment.id
                      }
                      aria-label={`Move ${pendingAttachment.file.name} later`}
                      onClick={() =>
                        setPendingAttachments((current) => {
                          const index = current.findIndex(
                            (item) => item.id === pendingAttachment.id,
                          );
                          if (index < 0 || index >= current.length - 1)
                            return current;
                          const next = [...current];
                          [next[index], next[index + 1]] = [
                            next[index + 1],
                            next[index],
                          ];
                          return next;
                        })
                      }
                    >
                      ↓
                    </button>
                  </span>
                )}
              </div>
            ))}
            {pendingAttachments.some((item) => item.uploading) && (
              <div
                className="message-upload-total"
                role="status"
                aria-live="polite"
              >
                <span>
                  Uploading {pendingAttachments.length} attachment
                  {pendingAttachments.length === 1 ? "" : "s"}
                </span>
                <progress
                  max="100"
                  value={
                    pendingAttachments.reduce(
                      (sum, item) => sum + item.progress,
                      0,
                    ) / pendingAttachments.length
                  }
                />
              </div>
            )}
          </div>
        )}
        <div className="composer-input-row">
          <button
            type="button"
            className={`composer-tools-toggle${deliveryOpen ? " active" : ""}`}
            aria-label="Message tools"
            aria-expanded={deliveryOpen}
            onClick={() => setDeliveryOpen((value) => !value)}
          >
            <Plus />
          </button>
          <textarea
            ref={inputRef}
            name="message"
            rows="1"
            maxLength="900"
            lang={spellcheckLanguage}
            spellCheck
            value={draft}
            disabled={busy}
            placeholder={placeholder}
            onChange={(event) => {
              setDraft(event.target.value);
              const nextValue = event.target.value.toLowerCase();
              setSelectedMentions((current) =>
                current.filter((person) =>
                  nextValue.includes(`@${person.username}`.toLowerCase()),
                ),
              );
              if (
                broadcastKind &&
                !nextValue.includes(`@${broadcastKind}`.toLowerCase())
              )
                setBroadcastKind(null);
              draftRef.current = event.target.value;
              persistDraft(event.target.value);
              lastInput.current = Date.now();
              if (shareTyping)
                channelRef.current?.(Boolean(event.target.value.trim()));
              const cursor = event.target.selectionStart;
              const match = event.target.value
                .slice(0, cursor)
                .match(/@([a-zA-Z0-9_]*)$/);
              setMentionQuery(match ? match[1] : null);
            }}
            onBlur={() => {
              lastInput.current = 0;
              channelRef.current?.(false);
            }}
            onKeyDown={(event) => {
              const send = enterToSend
                ? shouldSendOnEnter(event.nativeEvent)
                : event.key === "Enter" &&
                  event.ctrlKey &&
                  !event.nativeEvent.isComposing;
              if (send) {
                event.preventDefault();
                event.currentTarget.form.requestSubmit();
              }
            }}
          />
          <button
            type="submit"
            className="send-button"
            disabled={
              busy ||
              Boolean(queuedDelivery) ||
              (!draft.trim() && !pendingAttachments.length) ||
              slowModeSeconds > 0
            }
            aria-label="Send message"
          >
            <Send /><span>Send</span>
          </button>
        </div>
        <div className="composer-draft-metrics" aria-live="polite">
          <span>
            {draft.trim() ? draft.trim().split(/\s+/).length : 0} words ·{" "}
            {draft.length}/900 characters
          </span>
          <button
            type="button"
            onClick={() => setFormattingPreview((value) => !value)}
            aria-pressed={formattingPreview}
            title="Preview message formatting"
          >
            {formattingPreview ? "Hide preview" : "Preview"}
          </button>
        </div>
        {formattingPreview && draft && (
          <div
            className="composer-format-preview"
            aria-label="Formatting preview"
          >
            <FormattedMessage>{draft}</FormattedMessage>
          </div>
        )}
        {mentionSuggestions.length > 0 && (
          <div
            className="mention-suggestion-menu"
            role="listbox"
            aria-label="Mention a conversation member"
          >
            {mentionSuggestions.map((person) => (
              <button
                type="button"
                role="option"
                key={person.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseMention(person)}
                aria-label={
                  person.broadcast
                    ? `Mention ${person.username}; ${people.filter((item) => item.id !== user.id).length} eligible recipients`
                    : `Mention ${person.username}`
                }
              >
                <AtSign />
                <span>
                  <strong>@{person.username}</strong>
                  <small>
                    {person.broadcast
                      ? `${people.filter((item) => item.id !== user.id).length} eligible recipients`
                      : "Mention this member"}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
        {annotationAttachmentId &&
          (() => {
            const attachment = pendingAttachments.find(
              (item) => item.id === annotationAttachmentId,
            );
            return attachment ? (
              <ImageAnnotationEditor
                attachment={attachment}
                onNotice={onNotice}
                onClose={() => setAnnotationAttachmentId("")}
                onSave={(file) => {
                  setPendingAttachments((current) =>
                    current.map((item) => {
                      if (item.id !== annotationAttachmentId) return item;
                      URL.revokeObjectURL(item.previewUrl);
                      return {
                        ...item,
                        file,
                        previewUrl: URL.createObjectURL(file),
                      };
                    }),
                  );
                  setAnnotationAttachmentId("");
                  onNotice?.("Annotated image ready to send.");
                }}
              />
            ) : null;
          })()}
        {deliveryOpen && (
          <div
            className="composer-delivery-controls"
            role="group"
            aria-label="Message tools"
          >
            {nativeShareFile && (
              <button
                type="button"
                className="native-share-target"
                disabled={busy}
                onClick={async () => {
                  queueAttachment(nativeShareFile);
                  setNativeShareFile(null);
                }}
              >
                <Paperclip /> Send {nativeShareFile.name}
              </button>
            )}
            <label className="composer-file-button">
              <Paperclip />
              <span>Attach file</span>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/*,application/pdf,text/plain"
                disabled={busy}
                onChange={(event) => {
                  const files = [...(event.target.files || [])];
                  event.target.value = "";
                  files.forEach((file) => queueAttachment(file));
                }}
              />
            </label>
            <button type="button" onClick={pastePlainText}>
              Paste as plain text
            </button>
            <label>
              <span>Spelling language</span>
              <select
                value={spellcheckLanguage}
                onChange={async (event) => {
                  const value = event.target.value;
                  setSpellcheckLanguage(value);
                  await supabase.from("conversation_preferences").upsert(
                    {
                      user_id: user.id,
                      conversation_kind: group ? "group" : "dm",
                      conversation_id: id,
                      spellcheck_language: value,
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: "user_id,conversation_kind,conversation_id" },
                  );
                }}
              >
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
              </select>
            </label>
            <label>
              <Timer />
              <span>Undo send</span>
              <select
                value={undoSendSeconds}
                onChange={async (event) => {
                  const value = Number(event.target.value);
                  setUndoSendSeconds(value);
                  await supabase.from("conversation_preferences").upsert(
                    {
                      user_id: user.id,
                      conversation_kind: group ? "group" : "dm",
                      conversation_id: id,
                      undo_send_seconds: value,
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: "user_id,conversation_kind,conversation_id" },
                  );
                }}
              >
                <option value={0}>Off</option>
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds</option>
                <option value={10}>10 seconds</option>
              </select>
            </label>
            <label className="composer-inline-toggle">
              <input
                type="checkbox"
                checked={shareTyping}
                onChange={async (event) => {
                  const value = event.target.checked;
                  setShareTyping(value);
                  await supabase.from("conversation_preferences").upsert(
                    {
                      user_id: user.id,
                      conversation_kind: group ? "group" : "dm",
                      conversation_id: id,
                      typing_indicators_enabled: value,
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: "user_id,conversation_kind,conversation_id" },
                  );
                }}
              />
              Share when I’m typing
            </label>
            <button
              type="button"
              className={recording ? "active" : ""}
              onClick={() =>
                toggleRecording().catch((error) =>
                  onNotice?.(error.message || "Unable to start recording."),
                )
              }
            >
              {recording ? <Square /> : <Mic />}
              {recording ? "Stop recording" : "Voice message"}
            </button>
            <button
              type="button"
              className={silent ? "active" : ""}
              aria-pressed={silent}
              onClick={() => setSilent((value) => !value)}
            >
              <BellOff /> {silent ? "Sending silently" : "Send silently"}
            </button>
            <label>
              <CalendarClock />
              <span>Schedule</span>
              <input
                type="datetime-local"
                value={sendAt}
                min={new Date(Date.now() + 60000).toISOString().slice(0, 16)}
                onChange={(event) => setSendAt(event.target.value)}
              />
            </label>
            <label>
              <Timer />
              <span>Expires</span>
              <select
                value={expiresInMinutes}
                onChange={(event) => setExpiresInMinutes(event.target.value)}
              >
                <option value="">After 5 days</option>
                <option value="15">After 15 minutes</option>
                <option value="60">After 1 hour</option>
                <option value="360">After 6 hours</option>
                <option value="1440">After 1 day</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setToolsOpen((value) => !value);
                setDeliveryOpen(false);
              }}
            >
              <History /> Scheduled messages
            </button>
          </div>
        )}
      </form>
      {deliveryState && (
        <div
          className={`composer-delivery-state ${deliveryState.kind}`}
          role="status"
          aria-live="polite"
        >
          <span>
            {deliveryState.kind === "queued" && "Message ready to send."}
            {deliveryState.kind === "sending" && "Sending message…"}
            {deliveryState.kind === "sent" && "Message sent."}
            {deliveryState.kind === "failed" &&
              (deliveryState.message || "Message could not be sent.")}
          </span>
          {deliveryState.kind === "queued" && (
            <button type="button" onClick={undoQueuedMessage}>
              Undo
            </button>
          )}
          {deliveryState.kind === "failed" && deliveryState.queued && (
            <button
              type="button"
              onClick={() => deliverQueuedMessage(deliveryState.queued)}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {toolsOpen && (
        <section className="composer-history-panel">
          <div>
            <h4>Scheduled messages</h4>
            {scheduled.length ? (
              scheduled.map((item) => (
                <article key={item.id}>
                  <span>
                    <strong>{item.content}</strong>
                    <small>{new Date(item.send_at).toLocaleString()}</small>
                  </span>
                  <button
                    type="button"
                    title="Cancel scheduled message"
                    onClick={async () => {
                      await cancelScheduledConversationMessage(
                        item.id,
                        user.id,
                      );
                      await loadComposerHistory();
                    }}
                  >
                    <Trash2 />
                  </button>
                </article>
              ))
            ) : (
              <p>No scheduled messages.</p>
            )}
          </div>
        </section>
      )}
      <details className="message-format-help">
        <summary>Formatting shortcuts</summary>
        <p>
          <code>*italic*</code> · <code>||bold||</code> ·{" "}
          <code>**bold italic**</code>
        </p>
        <p>
          {enterToSend
            ? "Enter to send · Shift+Enter for a new line"
            : "Ctrl+Enter to send · Enter for a new line"}
        </p>
      </details>
    </>
  );
}
