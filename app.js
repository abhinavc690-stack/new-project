import { Voice, splitSentences } from "./voice.js";
import { checkAvatar } from "./avatar-check.js";
import { PROXY_URL } from "./config.js";
import { parseActions, parseReply, runActions } from "./actions.js";

const SAMPLE_AVATAR = "https://cdn.jsdelivr.net/gh/met4citizen/TalkingHead@v1.7.0/avatars/brunette.glb";
const $ = (id) => document.getElementById(id);
const state = { head: null, avatarReady: false, loadingAvatar: false, avatarUrl: null, provider: "groq", history: [], busy: false, muted: false, turn: 0, chatId: 0, recognition: null, listening: false, voiceChat: false, turns: 0, micFails: 0, heard: "", sources: [], audioEnd: 0 };

// Older versions saved the Groq key in the browser. Remove it.
try { localStorage.removeItem("talkinghead_groq_key"); } catch {}

const log = (message, type = "info") => {
  const row = document.createElement("div");
  row.className = type;
  const dot = document.createElement("i");
  dot.textContent = "●";
  row.append(dot, document.createTextNode(" " + new Date().toLocaleTimeString() + "  " + message));
  $("terminal").append(row);
  $("terminal").scrollTop = $("terminal").scrollHeight;
};
const setStatus = (text) => { $("runtime-status").textContent = text.toUpperCase(); };
const showError = (message) => {
  $("error-banner").textContent = message;
  $("error-banner").classList.toggle("hidden", !message);
  if (message) log(message, "error");
};

// ---------- Audio and voice ----------
let audioCtx;
let gain;
const getAudio = () => {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    gain = audioCtx.createGain();
    gain.connect(audioCtx.destination);
  }
  return audioCtx;
};
// Browsers only allow sound after a click or key press.
const unlockAudio = () => { const ctx = getAudio(); if (ctx.state !== "running") ctx.resume().catch(() => {}); };
addEventListener("pointerdown", unlockAudio);
addEventListener("keydown", unlockAudio);

const voice = new Voice(({ loaded, total }) => {
  if (total) $("voice-status").textContent = "Downloading " + Math.round(loaded / total * 100) + "%";
});
const chosenDevice = () => $("voice-device").value;

const loadVoice = async () => {
  const device = chosenDevice();
  if (device === "browser") { $("voice-status").textContent = "Instant (browser)"; return; }
  if (!voice.ready || voice.device !== device) {
    $("voice-status").textContent = "Loading…";
    log("Loading the free Kokoro voice (" + (device === "webgpu" ? "about 330 MB, GPU" : "about 92 MB, CPU") + "). The first time takes a while.");
  }
  try {
    await voice.load(device);
  } catch (error) {
    if (device !== "webgpu") { $("voice-status").textContent = "Failed"; throw error; }
    log("WebGPU voice failed (" + error.message + "). Switching to CPU.", "warn");
    $("voice-device").value = "wasm";
    return loadVoice();
  }
  $("voice-status").textContent = "Kokoro ready (" + (device === "webgpu" ? "GPU" : "CPU") + ")";
};

const prepareVoice = () => {
  if ($("tts-enabled").checked && !voice.ready) loadVoice().catch((error) => log("Voice failed to load: " + error.message, "warn"));
};

const stopSpeaking = () => {
  state.turn++;
  state.head?.stopSpeaking();
  for (const source of state.sources) { try { source.stop(); } catch {} }
  state.sources = [];
  state.audioEnd = 0;
  window.speechSynthesis?.cancel();
};

// Queues the clip and returns at once.
const play = async (clip, turn) => {
  const ctx = getAudio();
  if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1000))]);
  if (ctx.state !== "running") throw new Error("The browser blocked sound. Click anywhere on the page and send again.");
  const audio = await ctx.decodeAudioData(clip.audio);
  if (turn !== state.turn) return;
  const samples = audio.getChannelData(0);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  log("Audio: " + audio.duration.toFixed(1) + " s, loudness " + peak.toFixed(2) + ", " + (clip.visemes?.length || 0) + " mouth shapes, sound system " + ctx.state + (state.muted ? ", MUTED" : "") + ".");
  if (!(peak > 0.001)) throw new Error("The voice model produced silent audio. Try the other voice engine under Voice & Lip-sync.");
  if (state.avatarReady) {
    state.head.speakAudio({ ...clip, audio }, { lipsyncLang: "en" });
  } else {
    const source = ctx.createBufferSource();
    source.buffer = audio;
    source.connect(gain);
    const startAt = Math.max(ctx.currentTime, state.audioEnd);
    source.start(startAt);
    state.audioEnd = startAt + audio.duration;
    state.sources.push(source);
  }
};

const browserSpeak = (text) => new Promise((resolve) => {
  if (!window.speechSynthesis || state.muted) return resolve();
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.onend = utterance.onerror = () => resolve();
  speechSynthesis.speak(utterance);
});

// The browser's own voice starts at once. It gives no audio data, so the mouth
// movement is estimated from the words and driven by a silent clip.
const instantSpeak = async (text, turn) => {
  const voices = speechSynthesis.getVoices();
  const english = voices.filter((v) => v.lang.startsWith("en"));
  // Male voices by name (\b keeps "female" from matching "male").
  const male = english.filter((v) => /\b(male|david|mark|ravi|prabhat|guy|george|ryan|daniel|alex|aaron|arthur|james|andrew|brian|christopher|eric)\b/i.test(v.name));
  const picked = male.find((v) => v.localService) || male[0] || english.find((v) => v.localService) || english[0];
  for (const sentence of splitSentences(text)) {
    if (turn !== state.turn) return;
    await new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(sentence);
      if (picked) utterance.voice = picked;
      // Phones often do not name their voices: lower the pitch so it still sounds male.
      if (!male.length) utterance.pitch = 0.75;
      utterance.volume = state.muted ? 0 : 1;
      const words = sentence.split(" ");
      const wdurations = words.map((w) => 90 + w.length * 55);
      const wtimes = wdurations.map((_, i) => wdurations.slice(0, i).reduce((x, y) => x + y, 0));
      // Never wait forever: some browsers do not report the end of speech.
      const guard = setTimeout(resolve, 4000 + sentence.length * 120);
      utterance.onstart = () => {
        setStatus("Speaking");
        if (!state.avatarReady || turn !== state.turn) return;
        const ctx = getAudio();
        const length = wtimes.at(-1) + wdurations.at(-1);
        const audio = ctx.createBuffer(1, Math.ceil(length / 1000 * ctx.sampleRate), ctx.sampleRate);
        state.head.speakAudio({ audio, words, wtimes, wdurations }, { lipsyncLang: "en" });
      };
      utterance.onend = utterance.onerror = () => { clearTimeout(guard); state.head?.stopSpeaking(); resolve(); };
      speechSynthesis.speak(utterance);
    });
  }
  if (turn === state.turn) setStatus("Ready");
};

const speak = async (text) => {
  stopSpeaking();
  const turn = state.turn;
  if (!$("tts-enabled").checked) { log("Not speaking: the Speak responses switch is off.", "warn"); return; }
  if (chosenDevice() === "browser" && window.speechSynthesis) return instantSpeak(text, turn);
  try {
    setStatus("Preparing voice");
    await loadVoice();
    if (!state.avatarReady) log("No avatar loaded: playing audio without lip-sync.", "warn");
    // Sentence by sentence: the first one plays while the next is generated.
    for (const sentence of splitSentences(text)) {
      if (turn !== state.turn) return;
      setStatus("Generating speech");
      log("Generating speech (" + sentence.length + " characters)…");
      const started = performance.now();
      const clip = await voice.synthesize(sentence, $("voice-select").value);
      log("Speech generated in " + ((performance.now() - started) / 1000).toFixed(1) + " s.");
      if (turn !== state.turn) return;
      setStatus("Speaking");
      await play(clip, turn);
    }
    while (turn === state.turn && (state.head?.isSpeaking || audioCtx?.currentTime < state.audioEnd)) await new Promise((r) => setTimeout(r, 200));
    if (turn === state.turn) setStatus("Ready");
  } catch (error) {
    if (turn !== state.turn) return;
    showError("Voice failed: " + error.message + " Using the browser voice without lip-sync.");
    setStatus("Voice error");
    await browserSpeak(text);
  }
};

// ---------- Avatar ----------
const createHead = async () => {
  if (state.head) return state.head;
  const { TalkingHead } = await import("talkinghead");
  state.head = new TalkingHead($("avatar"), { cameraView: $("camera-view").value, lipsyncModules: ["en"], audioCtx: getAudio() });
  state.head.setMixerGain(state.muted ? 0 : 1);
  // Keep talking-hand movements from cancelling a requested gesture.
  const talkingHands = state.head.speakWithHands.bind(state.head);
  state.head.speakWithHands = (...args) => { if (!state.head.gesture) talkingHands(...args); };
  return state.head;
};

const loadAvatar = async (url, name) => {
  if (state.loadingAvatar) return;
  state.loadingAvatar = true;
  showError("");
  try {
    stopSpeaking();
    setStatus("Loading avatar");
    const head = await createHead();
    let warnings = [];
    $("stage-hint").classList.add("hidden");
    // The bundled avatar keeps its arms relaxed: hand-on-hip and hands-behind-back poses tear its clothes.
    state.poses = state.poses || { ...head.poseTemplates };
    for (const key of ["side", "hip", "turn", "back", "wide", "bend", "oneknee"])
      head.poseTemplates[key] = url === "./avatar.glb" ? state.poses.straight : state.poses[key];
    await head.showAvatar(
      { url, body: "M", avatarMood: "neutral", lipsyncLang: "en" },
      (e) => { if (e.lengthComputable) setStatus("Loading avatar " + Math.round(e.loaded / e.total * 100) + "%"); },
      (gltf) => { warnings = checkAvatar(gltf, head.posePropNames); }
    );
    head.setView($("camera-view").value);
    state.avatarReady = true;
    $("avatar-state").textContent = "AVATAR READY";
    $("fps-label").textContent = "3D SCENE ACTIVE";
    log("Avatar loaded: " + name);
    warnings.forEach((w) => log(w, "warn"));
    setStatus("Ready");
    loadVoice().catch((error) => showError("Voice failed to load: " + error.message));
  } catch (error) {
    if (!state.avatarReady) {
      $("stage-hint").classList.remove("hidden");
      $("avatar-state").textContent = "LOAD ERROR";
    }
    showError("Could not load " + name + ". " + error.message);
    setStatus("Avatar error");
  } finally {
    state.loadingAvatar = false;
  }
};

$("avatar-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  if (state.avatarUrl) URL.revokeObjectURL(state.avatarUrl);
  state.avatarUrl = URL.createObjectURL(file);
  $("file-name").textContent = file.name;
  await loadAvatar(state.avatarUrl, file.name);
});
$("sample-avatar").addEventListener("click", () => loadAvatar(SAMPLE_AVATAR, "sample avatar"));
$("camera-view").addEventListener("change", (e) => { if (state.avatarReady) state.head.setView(e.target.value); });

// ---------- AI providers ----------
const isLocalOrNetlify = () => ["localhost", "127.0.0.1"].includes(location.hostname) || location.hostname.endsWith(".netlify.app");
const proxyUrl = () => {
  const value = $("proxy-url").value.trim();
  if (!validProxy(value)) rejectProxy();
  return $("proxy-url").value.trim() || (isLocalOrNetlify() ? "/api/groq" : "");
};

const checkProxy = async () => {
  if (state.provider !== "groq") return;
  const url = proxyUrl();
  const status = (text) => { $("ai-status").textContent = text; $("proxy-status").textContent = text; };
  if (!url) return status("Groq proxy not set up");
  status("Checking proxy…");
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const data = await response.json();
    status(!response.ok ? "Proxy error " + response.status : data.configured ? "Groq connected" : "Proxy has no API key");
  } catch {
    status("Proxy unreachable");
  }
};

const requestAnswer = async (prompt, context) => {
  const messages = [...context, { role: "user", content: prompt }];
  if (state.provider === "echo") return "Test mode. You said: " + prompt;
  if (state.provider === "ollama") {
    const base = $("ollama-url").value.trim().replace(/\/$/, "");
    const response = await fetch(base + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: $("ollama-model").value.trim() || "llama3.2", messages, stream: false }), signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error("Ollama HTTP " + response.status + ". Check that Ollama is running and the model is installed.");
    const answer = (await response.json()).message?.content;
    if (!answer) throw new Error("Ollama returned an empty answer.");
    return answer;
  }
  const url = proxyUrl();
  if (!url) throw new Error("Set the Groq proxy URL under Configuration → AI Provider (see the README).");
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: $("groq-model").value, messages }), signal: AbortSignal.timeout(40000) });
  const data = await response.json().catch(() => ({}));
  if (response.status === 429) throw new Error("Free rate limit reached. Wait a minute and try again.");
  if (!response.ok || !data.answer) throw new Error(data.error || "Proxy HTTP " + response.status + ".");
  return data.answer;
};

// ---------- Chat ----------
const welcomeHtml = $("messages").innerHTML;
const addMessage = (role, text) => {
  $("messages").querySelector(".welcome")?.remove();
  const item = document.createElement("div");
  item.className = "message " + role;
  const label = document.createElement("span");
  label.className = "role";
  label.textContent = role === "user" ? "YOU" : "ASSISTANT";
  const p = document.createElement("p");
  p.textContent = text;
  item.append(label, p);
  $("messages").append(item);
  $("messages").scrollTop = $("messages").scrollHeight;
};

const submitPrompt = async (text) => {
  if (!text.trim() || state.busy) return;
  state.turns++;
  if (state.listening) { state.heard = ""; state.recognition.abort(); }
  try {
    await runTurn(text);
  } finally {
    state.turns--;
    listenAgain();
  }
};

const SHUTDOWN = /^\s*((hey|ok|okay|please|now|can you|could you)[,\s]+)*(shut ?down|turn (yourself )?off|switch off|go offline|(stop|end|close|turn off|switch off|shut down)( the| your)? (voice( chat)?|mic(rophone)?|listening))(\s+(now|please))*[.!?]*\s*$/i;

const runTurn = async (text) => {
  const prompt = text.trim();
  if (!prompt || state.busy) return;
  // "Shut down" ends voice chat and puts the avatar to sleep, without asking the AI.
  if (SHUTDOWN.test(prompt)) {
    if (state.voiceChat) setVoiceChat(false);
    stopSpeaking();
    $("prompt").value = "";
    addMessage("user", prompt);
    addMessage("assistant", "Okay, voice chat is off.");
    if (state.avatarReady) { state.head.stopGesture(); state.head.setMood("sleep"); }
    setStatus("Ready");
    return;
  }
  if (state.avatarReady && state.head.moodName === "sleep") state.head.setMood("neutral");
  state.busy = true;
  unlockAudio();
  stopSpeaking();
  showError("");
  const chatId = state.chatId;
  $("prompt").value = "";
  addMessage("user", prompt);

  // Commands are done right away, without waiting for the AI.
  const { actions, onlyCommands } = parseActions(prompt);
  if (actions.length && state.avatarReady) {
    const problems = await runActions(state.head, actions, $("camera-view").value);
    problems.forEach((p) => log(p, "warn"));
    if (onlyCommands) {
      state.busy = false;
      addMessage("assistant", problems[0] || "Okay.");
      setStatus("Ready");
      if (actions.some((x) => x.name === "😂")) await speak("Ha ha ha ha!");
      return;
    }
  }
  setStatus("Thinking");
  prepareVoice(); // load while the AI is thinking, not after
  let answer;
  try {
    answer = await requestAnswer(prompt, $("history-enabled").checked ? state.history.slice(-10) : []);
  } catch (error) {
    if (chatId === state.chatId) {
      showError(error.message);
      setStatus("Provider error");
    }
  } finally {
    // Unlock input before speaking, so a new message can interrupt the voice.
    state.busy = false;
  }
  if (!answer || chatId !== state.chatId) return;
  const reply = parseReply(answer);
  addMessage("assistant", reply.text || "Okay.");
  // Skip the AI's tags if the request was already carried out above.
  if (!actions.length && reply.actions.length && state.avatarReady) {
    (await runActions(state.head, reply.actions, $("camera-view").value)).forEach((p) => log(p, "warn"));
  }
  if ($("history-enabled").checked) {
    state.history.push({ role: "user", content: prompt }, { role: "assistant", content: answer });
    state.history = state.history.slice(-16);
  }
  await speak(reply.text);
};

$("prompt").addEventListener("focus", prepareVoice);
$("chat-form").addEventListener("submit", (e) => { e.preventDefault(); submitPrompt($("prompt").value); });
$("clear-chat").addEventListener("click", () => {
  stopSpeaking();
  state.chatId++;
  state.history = [];
  $("messages").innerHTML = welcomeHtml;
  setStatus("Ready");
});
$("clear-logs").addEventListener("click", () => { $("terminal").innerHTML = ""; });
$("stop-btn").addEventListener("click", () => { stopSpeaking(); setStatus("Ready"); });
$("mute-btn").addEventListener("click", () => {
  state.muted = !state.muted;
  getAudio();
  gain.gain.value = state.muted ? 0 : 1;
  state.head?.setMixerGain(state.muted ? 0 : 1);
  if (state.muted) window.speechSynthesis?.cancel();
  $("mute-btn").textContent = state.muted ? "UNMUTE" : "MUTE";
  $("mute-btn").setAttribute("aria-pressed", String(state.muted));
});
$("load-voice").addEventListener("click", () => { showError(""); loadVoice().catch((error) => showError("Voice failed to load: " + error.message)); });
$("test-voice").addEventListener("click", () => speak("Hello! My voice and lip movements are working."));

document.querySelectorAll("[data-provider]").forEach((button) => button.addEventListener("click", () => {
  state.provider = button.dataset.provider;
  document.querySelectorAll("[data-provider]").forEach((b) => b.classList.toggle("active", b === button));
  $("ollama-options").classList.toggle("hidden", state.provider !== "ollama");
  $("groq-options").classList.toggle("hidden", state.provider !== "groq");
  $("ai-status").textContent = state.provider === "echo" ? "Echo (test only)" : "Ollama (local)";
  checkProxy();
}));
// Only a web address may be used or stored here. A pasted API key must never
// be requested as a URL, because that would send it to another server.
const validProxy = (value) => !value || (!/gsk_/i.test(value) && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:\/]|\/api\/)/i.test(value));
const rejectProxy = () => {
  $("proxy-url").value = PROXY_URL;
  try { localStorage.removeItem("talkinghead_proxy_url"); } catch {}
  showError("That is not a proxy address, so it was removed. Never paste an API key into this page: put it in Netlify as GROQ_API_KEY. If you pasted a key, delete it in the Groq console and create a new one.");
};
try { $("proxy-url").value = localStorage.getItem("talkinghead_proxy_url") || PROXY_URL; } catch { $("proxy-url").value = PROXY_URL; }
if (!validProxy($("proxy-url").value.trim())) rejectProxy();
$("proxy-url").addEventListener("change", () => {
  const value = $("proxy-url").value.trim();
  if (!validProxy(value)) rejectProxy();
  else try { localStorage.setItem("talkinghead_proxy_url", value); } catch {}
  checkProxy();
});
$("inspector-toggle").addEventListener("click", () => document.querySelector(".layout").classList.toggle("inspector-hidden"));

// ---------- Microphone ----------
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const startListening = () => {
  if (!state.recognition || state.listening) return;
  state.recognition.lang = $("mic-lang").value;
  try { state.recognition.start(); state.listening = true; } catch (e) { log(e.message, "warn"); }
};
// Hands-free mode: listen whenever nobody else is talking.
function listenAgain() {
  setTimeout(() => { if (state.voiceChat && !state.turns) startListening(); }, 500);
}
const setVoiceChat = (on) => {
  state.voiceChat = on;
  state.micFails = 0;
  $("voice-chat").textContent = on ? "END VOICE CHAT" : "START VOICE CHAT";
  $("voice-chat").setAttribute("aria-pressed", String(on));
  if (on) {
    showError("");
    stopSpeaking();
    if (state.avatarReady && state.head.moodName === "sleep") state.head.setMood("neutral");
    loadVoice().catch((error) => showError("Voice failed to load: " + error.message));
    log("Voice chat on. Speak after the status shows LISTENING.");
    startListening();
  } else {
    state.heard = "";
    state.recognition?.abort();
    if ($("runtime-status").textContent === "LISTENING") setStatus("Ready");
    log("Voice chat off.");
  }
};

if (SpeechRecognition) {
  state.recognition = new SpeechRecognition();
  state.recognition.interimResults = true;
  state.recognition.onstart = () => { state.heard = ""; $("mic-btn").classList.add("recording"); $("mic-btn").textContent = "■"; setStatus("Listening"); };
  // Tell the user when the microphone delivers no sound at all.
  let micTimer;
  state.recognition.onsoundstart = () => clearTimeout(micTimer);
  state.recognition.addEventListener("end", () => clearTimeout(micTimer));
  state.recognition.addEventListener("start", () => {
    clearTimeout(micTimer);
    micTimer = setTimeout(() => showError("The microphone is on but no sound is reaching it. Check the selected microphone in the browser's site settings and in your computer's sound input."), 7000);
  });
  state.recognition.onresult = (e) => {
    clearTimeout(micTimer);
    let finalText = "", interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    $("prompt").value = finalText || interim;
    state.heard = finalText ? "" : interim;
    if (!finalText) return;
    state.micFails = 0;
    submitPrompt(finalText);
  };
  state.recognition.onerror = (e) => {
    if (e.error !== "no-speech") state.heard = "";
    if (e.error === "no-speech" || e.error === "aborted") return;
    log("Speech recognition: " + e.error, "warn");
    const blocked = ["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported"].includes(e.error);
    if (blocked || ++state.micFails >= 3) {
      if (state.voiceChat) setVoiceChat(false);
      showError(e.error === "not-allowed" ? "Microphone blocked. Click the icon next to the address bar, allow the microphone, then try again." : "Voice input failed (" + e.error + "). Check your microphone and internet connection.");
    }
  };
  state.recognition.onend = () => {
    state.listening = false;
    $("mic-btn").classList.remove("recording");
    $("mic-btn").textContent = "♩";
    if ($("runtime-status").textContent === "LISTENING") setStatus("Ready");
    // Some browsers (often on Android) stop without marking the words as final. Send them anyway.
    const heard = state.heard.trim();
    state.heard = "";
    if (heard) { state.micFails = 0; submitPrompt(heard); }
    else listenAgain();
  };
  if (["en-IN", "en-GB"].includes(navigator.language)) $("mic-lang").value = navigator.language;
  else if (navigator.language.endsWith("-IN") || Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Kolkata") $("mic-lang").value = "en-IN";
} else {
  $("mic-btn").disabled = true;
  $("voice-chat").disabled = true;
  $("mic-btn").title = $("voice-chat").title = "Speech recognition is not supported in this browser. Use Chrome or Edge.";
}
$("mic-btn").addEventListener("click", () => {
  if (state.listening) {
    if (state.voiceChat) return setVoiceChat(false);
    return state.recognition.stop();
  }
  stopSpeaking();
  startListening();
});
$("voice-chat").addEventListener("click", () => setVoiceChat(!state.voiceChat));

checkProxy();
log("Workbench ready. Load an avatar to begin.");
// Load the site's own avatar automatically when avatar.glb is in the repository.
fetch("./avatar.glb", { method: "HEAD" }).then((r) => { if (r.ok && !state.avatarReady) loadAvatar("./avatar.glb", "avatar.glb"); }).catch(() => {});
