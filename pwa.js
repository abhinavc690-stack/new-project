if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

// Android and desktop Chrome: show an Install button when the browser allows it.
let ask;
const button = document.getElementById("install-app");
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; button.hidden = false; });
button.addEventListener("click", async () => { button.hidden = true; await ask?.prompt(); });
addEventListener("appinstalled", () => { button.hidden = true; });

// Keep the screen on while the app is visible.
let lock;
async function stayAwake() {
  if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock?.request("screen"); } catch {}
}
stayAwake();
document.addEventListener("visibilitychange", stayAwake);
document.addEventListener("pointerdown", stayAwake);

// Ask for the microphone as soon as the app opens, if it has not been decided yet.
async function askForMic() {
  try {
    const { state } = await navigator.permissions.query({ name: "microphone" });
    if (state !== "prompt") return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
  } catch {}
}
askForMic();
