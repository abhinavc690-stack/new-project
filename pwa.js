if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

// Android and desktop Chrome: show an Install button when the browser allows it.
let ask;
const button = document.getElementById("install-app");
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; button.hidden = false; });
button.addEventListener("click", async () => { button.hidden = true; await ask?.prompt(); });
addEventListener("appinstalled", () => { button.hidden = true; });
