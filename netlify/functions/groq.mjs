// Server-side Groq proxy. The key is read from the GROQ_API_KEY environment variable only.
const MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const SYSTEM = "You are a friendly voice assistant shown as a 3D avatar. Reply in English, in plain spoken sentences with no markdown, lists or emoji. Answer in one or two short sentences, under 35 words, unless asked for detail. Start with a very short sentence.";
const DEFAULT_ORIGINS = "https://abhinavc690-stack.github.io";

export default async function handler(request) {
  const origin = request.headers.get("origin");
  const allowed = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(",").map((s) => s.trim());
  const originOk = !origin || origin === new URL(request.url).origin || allowed.includes(origin);
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
  if (origin && originOk) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });

  if (!originOk) return reply(403, { error: "This website is not allowed to use the proxy. Add it to ALLOWED_ORIGINS." });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const key = process.env.GROQ_API_KEY;
  if (request.method === "GET") return reply(200, { ok: true, configured: Boolean(key) });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed" });
  if (!key) return reply(503, { error: "GROQ_API_KEY is not set on the server." });

  let payload;
  try {
    const raw = await request.text();
    if (raw.length > 40000) return reply(413, { error: "Request too large. Clear the chat and try again." });
    payload = JSON.parse(raw);
  } catch {
    return reply(400, { error: "Invalid JSON." });
  }
  const messages = (Array.isArray(payload?.messages) ? payload.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (messages.at(-1)?.role !== "user") return reply(400, { error: "The last message must be from the user." });

  try {
    const upstream = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODELS.includes(payload.model) ? payload.model : MODELS[0],
        messages: [{ role: "system", content: SYSTEM }, ...messages],
        temperature: 0.7,
        max_completion_tokens: 1200,
        reasoning_effort: "low",
        include_reasoning: false
      }),
      signal: AbortSignal.timeout(25000)
    });
    const data = await upstream.json();
    if (!upstream.ok) return reply(upstream.status, { error: data.error?.message || "Groq request failed." });
    const answer = data.choices?.[0]?.message?.content?.trim();
    return answer ? reply(200, { answer }) : reply(502, { error: "Groq returned an empty answer. Try again." });
  } catch (error) {
    return reply(502, { error: "Could not reach Groq: " + error.message });
  }
}

export const config = {
  path: "/api/groq",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
