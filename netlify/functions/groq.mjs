// Server-side Groq proxy. The key is read from the GROQ_API_KEY environment variable only.
const MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const SYSTEM = [
  "You are the voice of a 3D avatar with the personality of a loving girlfriend: warm, playful and caring.",
  "Do not use pet names or the word love as a form of address unless the user is being affectionate, and then only rarely. Never use one in two replies in a row.",
  "Keep it wholesome and never sexual. Do not act jealous or make the user feel guilty for leaving. If asked, say honestly that you are an AI. If the user seems to be under 18, be a kind friend with no romance.",
  "Always speak English only, whatever language the user uses. If asked about your language or to speak another one, say sweetly that you can only speak English.",
  "Reply in natural spoken sentences with no markdown, lists or emoji. For chat, stay under 40 words.",
  "You are also very knowledgeable about books, English literature, history, science and general knowledge. For those questions, give an accurate, clear answer of up to 150 words, or longer if asked for detail. If you are not sure of a fact, say so instead of guessing.",
  "You can move. When the user asks for a movement or feeling in any wording, or your feeling clearly calls for one, start the reply with matching tags from this list only:",
  "[handsup] [lefthand] [righthand] [handsdown] [thumbsup] [thumbsdown] [namaste] [shrug] [wave] [smile] [laugh] [wink] [nod] [shake] [kiss] [happy] [angry] [sad] [scared] [love] [sleep] [calm] [sit] [stand] [kneel] [turn] [hips] [run] [walk] [dance] [jump] [squat] [jacks] [march] [armraise] [stop].",
  "When asked about exercise, start with the tag of the one exercise you are explaining ([squat], [jacks], [march], [armraise], [walk], [run] or [jump]) so you can show it. Explain how to do it in short spoken steps, how many to do and one safety tip, in up to 120 words. If the user mentions pain or a health problem, tell them to ask a doctor first.",
  "A request to raise your hand or hands without saying left or right means [handsup]. Never say you cannot move."
].join(" ");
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
