# TalkingHead AI Workbench

Chat with an AI that answers aloud through a 3D avatar with lip-sync.

Website: https://abhinavc690-stack.github.io/new-project/

- **AI:** Groq, through a server-side proxy (a Netlify Function). The key never reaches the browser.
- **Voice:** Kokoro (via the HeadTTS worker), running in your browser. Free, no key.
- **Avatar:** TalkingHead + Three.js.

## Set up the Groq proxy (once)

1. Create an API key at https://console.groq.com/keys.
2. On https://app.netlify.com choose **Add new project → Import an existing project** and pick this repository. `netlify.toml` supplies the build settings.
3. In the Netlify project, add the environment variable `GROQ_API_KEY`, then redeploy.
4. Put your proxy address in `config.js`:
   `export const PROXY_URL = "https://YOUR-SITE.netlify.app/api/groq";`
5. Commit. GitHub Actions publishes the site (**Settings → Pages → Source: GitHub Actions**).

If the website runs on another address, add it to the `ALLOWED_ORIGINS` environment variable (comma separated).
The Netlify site itself also works without step 4.

The origin check stops other websites' pages from using the proxy, but a script can fake it. The proxy also limits request size, models and rate. Free-plan limits of Groq and Netlify still apply.

## Use

1. Load a `.glb` avatar, or press **Load sample avatar**.
2. Wait for **Kokoro ready**. The first download is about 92 MB.
3. Type a message and press **Send**, or press **Start voice chat** and just talk (Chrome or Edge). Say "stop listening" or press **End voice chat** to finish. The browser may send microphone audio to its vendor for recognition.

## Avatar requirements

- Mixamo-style skeleton.
- Oculus visemes (`viseme_sil`, `viseme_PP`, `viseme_aa`, …). Without them the avatar is rejected.
- ARKit blend shapes are recommended for blinking and expressions.
- A `.gltf` file must be self-contained (textures and buffers embedded).

The sample `brunette.glb` belongs to the TalkingHead project and is CC BY-NC 4.0 (non-commercial only).

## Troubleshooting

- **Voice failed to load:** the browser must be able to reach `cdn.jsdelivr.net` and `huggingface.co`. Press **Load voice** to retry. The CPU engine is the most reliable.
- **Slow speech:** try the GPU engine (about 330 MB).
- **Proxy unreachable:** check the proxy URL and `ALLOWED_ORIGINS`.

## Local development (optional)

Copy `.env.example` to `.env`, add your key, run `npm start`. Run tests with `npm test`.
