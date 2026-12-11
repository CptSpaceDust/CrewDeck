const CONFIRMATION_KEY = "crewdeck.offline-transcription.confirmed.v1";
const TARGET_SAMPLE_RATE = 16000;
let worker;
const requests = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(
    new URL("../workers/offlineTranscription.worker.js", import.meta.url),
    { type: "module", name: "crewdeck-offline-transcription" },
  );
  worker.addEventListener("message", (event) => {
    const request = requests.get(event.data?.requestId);
    if (!request) return;
    if (event.data.type === "progress") {
      request.onProgress?.(event.data.progress);
      return;
    }
    if (event.data.type === "status") {
      request.onStatus?.(event.data.status);
      return;
    }
    requests.delete(event.data.requestId);
    if (event.data.type === "result") request.resolve(event.data.text);
    else request.reject(new Error(event.data.message || "Local transcription failed."));
  });
  worker.addEventListener("error", (event) => {
    for (const request of requests.values())
      request.reject(new Error(event.message || "The offline model stopped unexpectedly."));
    requests.clear();
    worker?.terminate();
    worker = undefined;
  });
  return worker;
}

function resampleToMono(buffer) {
  const outputLength = Math.max(
    1,
    Math.round(buffer.duration * TARGET_SAMPLE_RATE),
  );
  const output = new Float32Array(outputLength);
  const ratio = buffer.sampleRate / TARGET_SAMPLE_RATE;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
    buffer.getChannelData(index),
  );
  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, buffer.length - 1);
    const blend = position - left;
    let sample = 0;
    for (const channel of channels)
      sample += (channel[left] || 0) * (1 - blend) + (channel[right] || 0) * blend;
    output[index] = sample / channels.length;
  }
  return output;
}

async function decodeAudio(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("The voice message could not be opened for transcription.");
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) throw new Error("Audio decoding is not available on this device.");
  const context = new Context();
  try {
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    return resampleToMono(decoded);
  } finally {
    await context.close();
  }
}

export function hasConfirmedOfflineTranscription() {
  return localStorage.getItem(CONFIRMATION_KEY) === "yes";
}

export function confirmOfflineTranscription() {
  localStorage.setItem(CONFIRMATION_KEY, "yes");
}

export async function transcribeVoiceMessage(url, callbacks = {}) {
  callbacks.onStatus?.("Preparing voice message locally…");
  const audio = await decodeAudio(url);
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    requests.set(requestId, { resolve, reject, ...callbacks });
    getWorker().postMessage({ requestId, audio: audio.buffer }, [audio.buffer]);
  });
}
