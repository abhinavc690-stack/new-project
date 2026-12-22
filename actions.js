// Turns spoken or typed commands ("raise your hand and smile") into avatar actions.
const RULES = [
  ["gesture", "handup", /^(raise|lift|put up)( up)?( your| the| a)?( right| left)? hands?( up)?$|^hands? up$/],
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
  ["animation", "jump", /^jump( up)?$/],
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
    if (rule) actions.push({ type: rule[0], name: rule[1], mirror: /\bright hand/.test(phrase) });
    else unknown++;
  }
  return { actions, onlyCommands: actions.length > 0 && !unknown };
}

// Returns a list of problems to show in the log.
export async function runActions(head, actions, view) {
  const problems = [];
  for (const { type, name, mirror } of actions) {
    try {
      if (type === "gesture") head.playGesture(name, name === "handup" ? 10 : 4, mirror);
      else if (type === "stopGesture") head.stopGesture();
      else if (type === "mood") head.setMood(name);
      else if (type === "pose") {
        head.stopGesture();
        head.stopAnimation();
        head.setView(name === "sitting" || name === "kneel" ? "full" : view);
        await head.playPose(name, null, 3600);
      } else if (type === "animation") {
        const url = "./animations/" + name + ".fbx";
        if (!(await fetch(url, { method: "HEAD" })).ok) {
          problems.push('To "' + name + '", add a Mixamo animation as animations/' + name + ".fbx.");
          continue;
        }
        head.setView("full");
        await head.playAnimation(url, null, 10);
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
