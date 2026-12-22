import { MOVES, startMove, stopMove } from "./moves.js";

// Turns spoken or typed commands ("raise your hand and smile") into avatar actions.
const RULES = [
  ["gesture", "handup", /^(raise|lift|put up)( up)?( your| the| a)? (right|left) (hand|arm)( up)?$/],
  ["gesture", "handsup", /^(raise|rase|lift|put up)( up)?( your| the| both| both your| both of your)? (hands?|arms?)( up)?$|^(both )?hands? up$/],
  ["stopGesture", "", /^(lower|put down|drop)( your| the)? hands?( down)?$|^hands? down$/],
  ["gesture", "thumbup", /^(give( me)?( a)? )?thumbs? up$/],
  ["gesture", "thumbdown", /^(give( me)?( a)? )?thumbs? down$/],
  ["gesture", "ok", /^(show( me)?( the)? )?(ok|okay) sign$/],
  ["gesture", "namaste", /^(do |say )?namaste$/],
  ["gesture", "shrug", /^shrug( your shoulders)?$/],
  ["gesture", "index", /^(point( up)?|(raise|show)( your)?( index)? finger)$/],
  ["gesture", "👋", /^wave( your hand| at me)?$|^(say )?(hi|bye) with your hand$/],
  ["gesture", "😊", /^smile( for me| please)?$/],
  ["gesture", "😂", /^(laugh|laughing)( out loud| for me)?$/],
  ["gesture", "😉", /^wink( at me)?$/],
  ["gesture", "yes", /^nod( your head)?$/],
  ["gesture", "no", /^shake your head$/],
  ["mood", "happy", /^(happy|happiness)$/],
  ["mood", "angry", /^(angry|anger|mad)$/],
  ["mood", "sad", /^(sad|sadness|cry)$/],
  ["mood", "fear", /^(scared|afraid|fear)$/],
  ["mood", "disgust", /^(disgusted|disgust)$/],
  ["mood", "love", /^(love|loving|in love)$/],
  ["mood", "sleep", /^(sleep|sleepy|go to sleep)$/],
  ["mood", "neutral", /^(neutral|normal|calm|calm down|relax|wake up)$/],
  ["pose", "sitting", /^sit( down)?$/],
  ["pose", "straight", /^(stand( up| straight)?|up|upp|get up)$/],
  ["pose", "kneel", /^kneel( down)?$/],
  ["pose", "turn", /^turn( around)?$/],
  ["pose", "hip", /^(put your )?hands? on (your )?hips?$/],
  ["animation", "run", /^(run|running|start running)$/],
  ["animation", "walk", /^(walk|walking|start walking)$/],
  ["animation", "dance", /^(dance|dancing|start dancing)$/],
  ["animation", "jump", /^(start )?(jump|jumb|jumping)( up)?$/],
  ["animation", "squat", /^(do |start )?(a |some )?(squats?|squatting)$/],
  ["animation", "jacks", /^(do |start )?(some )?jumping jacks?$/],
  ["animation", "march", /^(do |start )?(march|marching)( in place)?$/],
  ["animation", "armraise", /^(do |start )?(some )?arm raises?$/],
  ["reset", "", /^(stop|reset)( it| that| running| walking| dancing)?$/]
];

const LEAD = /^((hey|ok|okay|now|please|can you|could you|will you|you|just|and|then|i want you to|show me|show)\s+)+/;
const BE = /^(be|act|look|get|feel)\s+(very\s+)?|^(your\s+)/;

// Returns { actions, onlyCommands }. Only whole phrases count, so "why do people laugh" does nothing.
export function parseActions(text) {
  const parts = text.toLowerCase().replace(/[’']/g, "").split(/[,.!?]|\band\b|\bthen\b/).map((p) => p.trim()).filter(Boolean);
  const actions = [];
  let unknown = 0;
  for (const part of parts) {
    const phrase = part.replace(LEAD, "").replace(/\s+(please|now)$/, "").trim();
    if (!phrase) continue;
    const rule = RULES.find((r) => r[2].test(phrase)) || RULES.find((r) => r[2].test(phrase.replace(BE, "")));
    if (rule) actions.push({ type: rule[0], name: rule[1], mirror: /\bright (hand|arm)/.test(phrase) });
    else unknown++;
  }
  return { actions, onlyCommands: actions.length > 0 && !unknown };
}

// The AI marks movements in its reply as [tags], so any wording of a request works.
const TAGS = {
  handsup: ["gesture", "handsup"], lefthand: ["gesture", "handup"], righthand: ["gesture", "handup", true], handsdown: ["stopGesture", ""],
  thumbsup: ["gesture", "thumbup"], thumbsdown: ["gesture", "thumbdown"], namaste: ["gesture", "namaste"], shrug: ["gesture", "shrug"],
  wave: ["gesture", "👋"], smile: ["gesture", "😊"], laugh: ["gesture", "😂"], wink: ["gesture", "😉"], nod: ["gesture", "yes"], shake: ["gesture", "no"], kiss: ["gesture", "😘"],
  happy: ["mood", "happy"], angry: ["mood", "angry"], sad: ["mood", "sad"], scared: ["mood", "fear"], love: ["mood", "love"], sleep: ["mood", "sleep"], calm: ["mood", "neutral"],
  sit: ["pose", "sitting"], stand: ["pose", "straight"], kneel: ["pose", "kneel"], turn: ["pose", "turn"], hips: ["pose", "hip"],
  run: ["animation", "run"], walk: ["animation", "walk"], dance: ["animation", "dance"], jump: ["animation", "jump"],
  squat: ["animation", "squat"], jacks: ["animation", "jacks"], march: ["animation", "march"], armraise: ["animation", "armraise"], stop: ["reset", ""]
};

export function parseReply(answer) {
  const actions = [];
  const text = answer.replace(/\[([a-z]+)\](?!\()/gi, (match, tag) => {
    const found = TAGS[tag.toLowerCase()];
    if (!found) return match;
    actions.push({ type: found[0], name: found[1], mirror: Boolean(found[2]) });
    return "";
  }).replace(/\s{2,}/g, " ").trim();
  return { text, actions };
}

// The library only has a one-hand raise. Build a two-hand one by mirroring it.
function addHandsUp(head) {
  const one = head.gestureTemplates?.handup;
  if (!one || head.gestureTemplates.handsup) return;
  const flip = (v) => (Array.isArray(v) ? [-v[1], -v[0], ...v.slice(2)] : -v);
  const both = { ...one };
  for (const [key, r] of Object.entries(one)) both[key.replace("Left", "Right")] = { x: r.x, y: flip(r.y), z: flip(r.z) };
  head.gestureTemplates.handsup = both;
}

// Returns a list of problems to show in the log.
export async function runActions(head, actions, view) {
  const problems = [];
  addHandsUp(head);
  for (const { type, name, mirror } of actions) {
    try {
      if (type !== "mood") stopMove();
      if (type === "gesture") head.playGesture(name, name.startsWith("hand") ? 10 : 4, mirror);
      else if (type === "stopGesture") head.stopGesture();
      else if (type === "mood") head.setMood(name);
      else if (type === "pose") {
        head.stopGesture();
        head.stopAnimation();
        head.setView(name === "sitting" || name === "kneel" ? "full" : view);
        await head.playPose(name, null, 3600);
      } else if (type === "animation") {
        const url = "./animations/" + name + ".fbx";
        head.stopGesture();
        head.stopAnimation();
        head.setView("full");
        // A Mixamo file in animations/ is used if there is one, otherwise the built-in movement.
        if ((await fetch(url, { method: "HEAD" }).catch(() => null))?.ok) await head.playAnimation(url, null, 10);
        else if (MOVES[name]) startMove(head, name, 30, () => head.setView(view));
      } else if (type === "reset") {
        head.stopGesture();
        head.stopAnimation();
        head.setMood("neutral");
        head.setView(view);
        await head.playPose("straight", null, 5);
      }
    } catch (error) {
      problems.push("Could not do " + (name || type) + ": " + error.message);
    }
  }
  return problems;
}
