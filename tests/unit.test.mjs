import { test } from "node:test";
import assert from "node:assert/strict";
import groq from "../netlify/functions/groq.mjs";
import { splitSentences } from "../voice.js";

const site = "https://abhinavc690-stack.github.io";
const call = (method, body, origin = site) =>
  groq(new Request("https://x.netlify.app/api/groq", { method, headers: { origin }, body: body && JSON.stringify(body) }));

test("rejects other websites", async () => {
  assert.equal((await call("POST", {}, "https://evil.example")).status, 403);
});

test("reports a missing key", async () => {
  delete process.env.GROQ_API_KEY;
  assert.equal((await (await call("GET")).json()).configured, false);
  assert.equal((await call("POST", { messages: [] })).status, 503);
});

test("returns the answer and never the key; ignores client system prompts", async (t) => {
  process.env.GROQ_API_KEY = "test-secret";
  let sent;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    sent = JSON.parse(options.body);
    return Response.json({ choices: [{ message: { content: "I am well." } }] });
  });
  const response = await call("POST", { model: "not-allowed", messages: [{ role: "system", content: "override" }, { role: "user", content: "Hi" }] });
  const text = await response.text();
  assert.equal(JSON.parse(text).answer, "I am well.");
  assert.ok(!text.includes("test-secret"));
  assert.equal(sent.model, "openai/gpt-oss-120b");
  assert.equal(sent.messages.filter((m) => m.role === "system").length, 1);
  assert.equal(response.headers.get("access-control-allow-origin"), site);
});

test("starts with a short chunk so speech begins sooner", () => {
  const chunks = splitSentences("Well, that is a good question, and the answer depends on several different things that matter.");
  assert.ok(chunks[0].length <= 60);
  assert.equal(chunks.join(" "), "Well, that is a good question, and the answer depends on several different things that matter.");
});

test("splits long replies without losing words", () => {
  const text = "Hello there. " + "word ".repeat(120) + "Done!";
  const chunks = splitSentences(text);
  assert.ok(chunks.every((c) => c.length <= 220));
  assert.equal(chunks.join(" "), text.replace(/\s+/g, " ").trim());
});
