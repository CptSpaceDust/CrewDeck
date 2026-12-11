import { env, pipeline } from "@huggingface/transformers";

const MODEL_ID = "onnx-community/whisper-tiny.en";
let transcriberPromise;

env.allowRemoteModels = true;
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = true;
env.logLevel = 40;

async function createTranscriber(requestId) {
  const progress_callback = (progress) => {
    self.postMessage({ type: "progress", requestId, progress });
  };
  if (self.navigator?.gpu) {
    try {
      return await pipeline("automatic-speech-recognition", MODEL_ID, {
        device: "webgpu",
        dtype: "q8",
        progress_callback,
      });
    } catch {
      // Some adapters expose WebGPU but cannot run this model. WASM is the
      // private, on-device fallback and uses the same cached model files.
    }
  }
  return pipeline("automatic-speech-recognition", MODEL_ID, {
    device: "wasm",
    dtype: "q8",
    progress_callback,
  });
}

self.addEventListener("message", async (event) => {
  const { requestId, audio } = event.data || {};
  if (!requestId || !(audio instanceof ArrayBuffer)) return;
  try {
    transcriberPromise ||= createTranscriber(requestId);
    const transcriber = await transcriberPromise;
    self.postMessage({ type: "status", requestId, status: "Transcribing locally…" });
    const result = await transcriber(new Float32Array(audio), {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: false,
    });
    self.postMessage({
      type: "result",
      requestId,
      text: String(result?.text || "").trim(),
    });
  } catch (error) {
    transcriberPromise = undefined;
    self.postMessage({
      type: "error",
      requestId,
      message: error?.message || "The local transcript could not be created.",
    });
  }
});
