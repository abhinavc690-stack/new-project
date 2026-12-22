// Public setting, NOT a secret. After deploying the Netlify proxy, put its URL here, e.g.
// export const PROXY_URL = "https://your-site.netlify.app/api/groq";
// Never put an API key in this file.
export const PROXY_URL = "https://talkinghead-abhi.netlify.app/api/groq";

// Inside the Android app, Android does the listening and speaking instead of Chrome.
// app.js imports this file first, so these are ready before it looks for them.
const native = globalThis.AndroidSpeech;
if (native) {
  let current = null;
  const spoken = new Map();
  let nextId = 0;

  class Recognition extends EventTarget {
    lang = "en-US";
    start() { current = this; native.listen(this.lang); }
    stop() { native.stopListening(); }
    abort() { native.abortListening(); }
  }
  const fire = (target, type, data = {}) => {
    const event = Object.assign(new Event(type), data);
    target["on" + type]?.(event);
    target.dispatchEvent(event);
  };
  window.onAndroidSpeech = (type, text) => {
    if (!current) return;
    if (type === "partial" || type === "final") {
      const result = Object.assign([{ transcript: text }], { isFinal: type === "final" });
      fire(current, "result", { resultIndex: 0, results: [result] });
    } else if (type === "error") fire(current, "error", { error: text });
    else fire(current, type);
  };

  window.onAndroidVoice = (type, id) => {
    const utterance = spoken.get(id);
    if (!utterance) return;
    if (type === "end") spoken.delete(id);
    utterance["on" + type]?.();
  };
  const synthesis = {
    getVoices: () => [],
    speak(utterance) {
      const id = String(++nextId);
      spoken.set(id, utterance);
      native.speak(utterance.text, id, utterance.volume ?? 1);
    },
    cancel() {
      native.stopSpeaking();
      for (const id of [...spoken.keys()]) window.onAndroidVoice("end", id);
    }
  };

  window.SpeechRecognition = window.webkitSpeechRecognition = Recognition;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.volume = 1; } };
  Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
}
