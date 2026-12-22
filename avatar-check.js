// Run on the parsed glTF before TalkingHead uses it, so errors are readable
// and the previously loaded avatar stays on screen.
const VISEMES = ["aa", "E", "I", "O", "U", "PP", "SS", "TH", "DD", "FF", "kk", "nn", "RR", "CH", "sil"];
const FACE = ["eyeBlinkLeft", "eyeBlinkRight", "jawOpen"];

export function checkAvatar(gltf, poseProps) {
  const nodes = new Set();
  const morphs = new Set();
  gltf.scene.traverse((o) => {
    nodes.add(o.isBone ? o.name.replaceAll("mixamorig", "") : o.name);
    Object.keys(o.morphTargetDictionary || {}).forEach((name) => morphs.add(name));
  });
  const bones = [...new Set(poseProps.map((p) => p.split(".")[0]))].filter((n) => !nodes.has(n));
  if (bones.length) {
    throw new Error("Incompatible avatar: needs a Mixamo-style skeleton. Missing bones: " + bones.slice(0, 5).join(", ") + (bones.length > 5 ? " and " + (bones.length - 5) + " more." : "."));
  }
  const visemes = VISEMES.map((v) => "viseme_" + v).filter((n) => !morphs.has(n));
  if (visemes.length) {
    throw new Error("Incompatible avatar: no lip-sync possible without Oculus visemes. Missing " + visemes.length + " of 15 (" + visemes.slice(0, 4).join(", ") + "…).");
  }
  const warnings = [];
  const face = FACE.filter((n) => !morphs.has(n));
  if (face.length) warnings.push("Avatar is missing ARKit shapes (" + face.join(", ") + "); blinking or expressions may be limited.");
  return warnings;
}
