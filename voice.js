// Free in-browser TTS: talks directly to the HeadTTS (Kokoro) web worker.
// HeadTTS's own client gives up after 10 s without download progress, which
// happens while a large model is still being prepared. Here we own the timeouts.
const HEADTTS = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4.0";
const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3/dist/transformers.min.js";
const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
const VOICES = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices";

const LOAD_STALL_MS = 180000;
const SYNTH_TIMEOUT_MS = 120000;

// The worker script lives on another origin, so it is imported from a same-origin blob.
// The wrapper also forwards errors that would otherwise stay hidden inside the worker.
const workerSource = `
const send = (error) => self.postMessage({ type: "fatal", error: String(error?.message || error) });
let detail = "";
const original = console.error.bind(console);
console.error = (...args) => {
  const cause = args.find((a) => a instanceof Error);
  if (cause) detail = cause.message;
  original(...args);
};
self.addEventListener("unhandledrejection", (e) => send((e.reason?.message || e.reason) + (detail ? " (" + detail + ")" : "")));
try {
  await import("${HEADTTS}/modules/worker-tts.mjs");
  self.postMessage({ type: "booted" });
} catch (error) { send(error); }
`;

export class Voice {
  constructor(onProgress = () => {}) {
    this.onProgress = onProgress;
    this.worker = null;
    this.ready = null;
    this.pending = new Map();
    this.nextId = 0;
    this.device = "wasm";
  }

  load(device = this.device) {
    if (this.ready && device === this.device) return this.ready;
    this.reset();
    this.device = device;
    this.ready = this.start(device).then(() => this.warmUp()).catch((error) => { this.reset(); throw error; });
    return this.ready;
  }

  start(device) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
      const worker = new Worker(url, { type: "module" });
      this.worker = worker;
      let timer;
      const stop = (error) => { clearTimeout(timer); URL.revokeObjectURL(url); reject(error); };
      this.cancelLoad = stop;
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => stop(new Error("Voice model download stalled. Check your connection and press Load voice again.")), LOAD_STALL_MS);
      };
      arm();
      worker.onerror = (e) => { e.preventDefault(); stop(new Error(e.message || "The voice worker could not start (network or browser block).")); };
      worker.onmessage = ({ data }) => {
        if (data.type === "booted") {
          arm();
          worker.postMessage({ type: "connect", data: {
            transformersModule: TRANSFORMERS, model: MODEL, voiceURL: VOICES,
            dictionaryURL: HEADTTS + "/dictionaries/",
            device, dtype: device === "webgpu" ? "fp32" : "q8",
            styleDim: 256, frameRate: 40, audioSampleRate: 24000,
            deltaStart: -10, deltaEnd: 10, languages: ["en-us"], voices: [], trace: 0
          } });
        } else if (data.type === "progress") {
          arm();
          this.onProgress(data.data);
        } else if (data.type === "ready") {
          clearTimeout(timer);
          URL.revokeObjectURL(url);
          worker.onmessage = (event) => this.receive(event.data);
          resolve();
        } else if (data.type === "fatal") {
          stop(new Error(data.error));
        }
      };
    });
  }

  receive(message) {
    if (message.type === "fatal") {
      const error = new Error(message.error);
      this.reset(error);
      return;
    }
    const job = this.pending.get(message.ref);
    if (!job) return;
    this.pending.delete(message.ref);
    clearTimeout(job.timer);
    if (message.type === "audio") job.resolve(message.data);
    else job.reject(new Error(message.data?.error || "Speech synthesis failed."));
  }

  // Returns {audio: ArrayBuffer (WAV), words, wtimes, wdurations, visemes, vtimes, vdurations}
  async synthesize(text, voice = "am_michael") {
    await this.load();
    return this.request(text, voice);
  }

  // The first synthesis is much slower than later ones, so do it before it is needed.
  async warmUp() {
    await this.request("Hello.", "am_michael").catch(() => {});
    if (!this.worker) throw new Error("Voice engine stopped while warming up.");
  }

  request(text, voice) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => this.reset(new Error("Speech synthesis timed out.")), SYNTH_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.worker.postMessage({ type: "synthesize", id, data: { input: [text], voice, language: "en-us", speed: 1, audioEncoding: "wav" } });
    });
  }

  reset(error = new Error("Voice engine restarted.")) {
    this.cancelLoad?.(error);
    this.cancelLoad = null;
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
    for (const job of this.pending.values()) { clearTimeout(job.timer); job.reject(error); }
    this.pending.clear();
  }
}

// Short chunks start playing sooner and stay within the model's input limit.
export function splitSentences(text, max = 220) {
  const clean = text
    .replace(/```[\s\S]*?```/g, " (code shown in the chat) ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " a link ")
    .replace(/[*_`#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chunks = [];
  for (let part of clean.split(/(?<=[.!?;:])\s+/)) {
    while (part.length > max) {
      let cut = part.lastIndexOf(" ", max);
      if (cut < 1) cut = max;
      chunks.push(part.slice(0, cut));
      part = part.slice(cut).trim();
    }
    if (part) chunks.push(part);
  }
  // Cut a long opening sentence at a comma so the avatar starts talking sooner.
  const comma = chunks[0]?.length > 70 && chunks[0].slice(20, 100).match(/[,—]\s/);
  if (comma) {
    const cut = 20 + comma.index + 1;
    chunks.splice(0, 1, chunks[0].slice(0, cut), chunks[0].slice(cut).trim());
  }
  return chunks;
}
