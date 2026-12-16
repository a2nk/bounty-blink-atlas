import { scenes } from "./scenes.js";
import { shotFoundCount } from "./shot-config.js";

const canvas = document.querySelector("#atlas");
const ctx = canvas.getContext("2d", { alpha: false });
const $ = (selector) => document.querySelector(selector);
const shell = $("#game-shell");
const mapOverlay = $("#map-overlay");
const winOverlay = $("#win-overlay");
const hintToast = $("#hint-toast");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const W = 576;
const H = 360;
const TOTAL_TIME = 120;
const url = new URL(location.href);
const shot = url.searchParams.get("shot");
const shotFound = shotFoundCount(url.searchParams, shot);
const seededFromUrl = url.searchParams.get("seed");
const dayStamp = new Date().toISOString().slice(0, 10);
const dailySeed = hashString(dayStamp);
let seed = seededFromUrl === null ? dailySeed : hashString(seededFromUrl);
let sceneIndex = 0;
let found = new Set();
let mode = "map";
let score = 0;
let combo = 0;
let comboAge = 0;
let seconds = TOTAL_TIME;
let blinkEnergy = 100;
let blinking = false;
let cursor = { x: W * .5, y: H * .72, panel: 0 };
let keyboardMode = false;
let hintsLeft = 3;
let hintTarget = null;
let hintUntil = 0;
let timerLast = performance.now();
let audioContext = null;
let ambientNodes = [];
let muted = false;
let best = readBest();
let unlocks = Math.max(1, readNumber("blink-atlas-unlocks", 1));
let sceneStars = readStars();
let lastTick = 0;
let activeSeed = seed;
let freePlay = false;
const panels = [document.createElement("canvas"), document.createElement("canvas")];
for (const panel of panels) {
  panel.width = W;
  panel.height = H;
}
const panelContexts = panels.map((panel) => panel.getContext("2d"));

function hashString(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}
function randomFor(seedValue) {
  let n = seedValue >>> 0;
  return () => {
    n += 0x6d2b79f5;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function readNumber(key, fallback = 0) {
  const parsed = Number.parseInt(localStorage.getItem(key) || "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function readBest() { return readNumber("blink-atlas-best", 0); }
function readStars() {
  try { return JSON.parse(localStorage.getItem("blink-atlas-stars") || "[]"); }
  catch { return []; }
}
function saveProgress() {
  localStorage.setItem("blink-atlas-best", String(Math.max(best, score)));
  localStorage.setItem("blink-atlas-stars", JSON.stringify(sceneStars));
  localStorage.setItem("blink-atlas-unlocks", String(unlocks));
}
function currentScene() { return scenes[sceneIndex]; }
function announce(message) { $("#screen-reader-status").textContent = message; }
function starText(value) { return "★".repeat(value || 0) + "☆".repeat(3 - (value || 0)); }
function setMode(next) {
  mode = next;
  mapOverlay.hidden = next !== "map";
  winOverlay.hidden = next !== "win";
  $("#atlas-button").textContent = next === "map" ? "RETURN TO POSTCARD" : "ATLAS MAP";
  if (next === "map") drawMapPreview();
  render();
}
function resetScene(index, options = {}) {
  sceneIndex = index;
  found = new Set();
  score = options.keepScore ? score : 0;
  combo = 0;
  comboAge = 0;
  seconds = TOTAL_TIME;
  blinkEnergy = 100;
  hintsLeft = 3;
  hintTarget = null;
  activeSeed = options.seed ?? seed;
  cursor = { x: W * .5, y: H * .72, panel: 0 };
  $("#scene-title").textContent = currentScene().name;
  $("#scene-region").textContent = currentScene().region;
  $("#scene-index").innerHTML = `POSTCARD ${String(sceneIndex + 1).padStart(2, "0")} <i>/ 08</i>`;
  $("#scene-stars").textContent = starText(sceneStars[sceneIndex]);
  $("#scene-stars").setAttribute("aria-label", `${sceneStars[sceneIndex] || 0} stars earned`);
  $("#board-note").textContent = "TAP A DETAIL TO MARK IT";
  $("#hint-count").textContent = "3 REMAINING";
  updateHud();
  if (options.foundCount) {
    found = new Set(currentScene().differences.slice(0, options.foundCount).map((_, i) => i));
    score = options.foundCount * 100;
  }
  if (options.complete) found = new Set(currentScene().differences.map((_, i) => i));
  updateHud();
  setMode("play");
  if (options.complete) {
    seconds = 82;
    score = 2400;
    finishScene(true);
  }
}
function startDaily() {
  seed = dailySeed;
  freePlay = true;
  resetScene(Math.floor(randomFor(dailySeed)() * scenes.length), { seed: dailySeed });
}
function updateHud() {
  const left = currentScene().differences.length - found.size;
  $("#counter").textContent = `Differences remaining: ${left}`;
  $("#remaining-stat").textContent = String(left).padStart(2, "0");
  $("#score").textContent = String(score).padStart(4, "0");
  $("#combo").textContent = combo > 1 ? `×${combo}` : "—";
  $("#timer").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  $("#energy-value").textContent = `${Math.round(blinkEnergy)}%`;
  $("#energy-fill").style.width = `${blinkEnergy}%`;
  $("#timer-fill").style.transform = `scaleX(${Math.max(0, seconds / TOTAL_TIME)})`;
  $("#hint-count").textContent = `${hintsLeft} REMAINING`;
  $("#hint-button").disabled = hintsLeft <= 0 || mode !== "play";
  $("#scene-stars").textContent = starText(sceneStars[sceneIndex]);
}
function finishScene(shotMode = false) {
  mode = "win";
  blinking = false;
  releaseBlink();
  const stars = seconds > 75 && combo >= 4 ? 3 : seconds > 40 ? 2 : 1;
  if (!shotMode) {
    sceneStars[sceneIndex] = Math.max(sceneStars[sceneIndex] || 0, stars);
    unlocks = Math.max(unlocks, Math.min(scenes.length, sceneIndex + 2));
    best = Math.max(best, score);
    saveProgress();
  }
  $("#win-stars").textContent = `${"✦ ".repeat(stars).trim()}${" ☆".repeat(3 - stars)}`;
  $("#win-stars").setAttribute("aria-label", `${stars} stars earned`);
  $("#win-title").textContent = stars === 3 ? "A keen eye, indeed." : "A lovely little discovery.";
  $("#win-copy").textContent = `All eight differences found · ${score.toLocaleString()} field points`;
  $("#next-button").textContent = sceneIndex < scenes.length - 1 ? "Next postcard →" : "Replay journey →";
  winOverlay.hidden = false;
  updateHud();
  chime(true);
  announce(`Postcard complete. ${stars} stars earned.`);
}

function color(hex, alpha = 1) {
  if (alpha >= 1) return hex;
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}
function roundRect(c, x, y, w, h, r, fill, stroke) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.stroke(); }
}
function path(c, points, fill, stroke, width = 1) {
  c.beginPath();
  points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}
function drawBackground(c, scene, variant, random) {
  const [skyTop, skyBottom, land, detail] = scene.palette;
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, skyTop);
  sky.addColorStop(.63, skyBottom);
  sky.addColorStop(1, scene.style === "venice" ? "#29464b" : "#182c30");
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);

  if (["kyoto", "santorini", "marrakech", "venice"].includes(scene.style)) {
    const sunY = scene.style === "kyoto" ? 112 : 94;
    c.fillStyle = color(scene.style === "venice" ? "#f5d399" : "#efb96f", .9);
    c.beginPath(); c.arc(scene.style === "santorini" ? 492 : 445, sunY, scene.style === "venice" ? 30 : 21, 0, Math.PI * 2); c.fill();
    c.fillStyle = color("#fff0c8", .17);
    c.beginPath(); c.arc(scene.style === "santorini" ? 492 : 445, sunY, 35, 0, Math.PI * 2); c.fill();
  }
  if (scene.style === "reykjavik") {
    for (let ribbon = 0; ribbon < 3; ribbon++) {
      c.beginPath();
      for (let x = 70; x <= 520; x += 14) {
        const y = 52 + ribbon * 17 + Math.sin(x * .018 + ribbon + activeSeed % 13) * 12 + Math.cos(x * .009) * 8;
        if (x === 70) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.strokeStyle = color(["#6cd4b1", "#72aabd", "#bc88b1"][ribbon], .47 - ribbon * .08);
      c.lineWidth = 9 - ribbon * 2; c.shadowColor = "#64d7b4"; c.shadowBlur = 13; c.stroke(); c.shadowBlur = 0;
    }
    c.fillStyle = "#f4e3ba"; c.beginPath(); c.arc(450, 76, 19, 0, Math.PI * 2); c.fill();
    c.fillStyle = skyTop; c.beginPath(); c.arc(458, 69, 17, 0, Math.PI * 2); c.fill();
  }
  if (scene.style === "sahara") {
    c.fillStyle = "#fae3aa"; c.beginPath(); c.arc(448, 96, 27, 0, Math.PI * 2); c.fill();
    c.fillStyle = color("#fff4d0", .22); c.beginPath(); c.arc(448, 96, 37, 0, Math.PI * 2); c.fill();
  }
  if (scene.style === "alpine" || scene.style === "bali") {
    c.fillStyle = color("#fff0ba", .9); c.beginPath(); c.arc(468, 78, 20, 0, Math.PI * 2); c.fill();
  }

  for (let i = 0; i < 38; i++) {
    const x = random() * W;
    const y = random() * 153;
    if (scene.style === "reykjavik" || scene.style === "sahara") {
      c.fillStyle = color("#fff4d4", .36 + random() * .45);
      c.fillRect(x, y, random() * 1.6 + .5, random() * 1.6 + .5);
    } else {
      c.strokeStyle = color("#f6d5aa", .08);
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 12 + random() * 22, y - 2 + random() * 5); c.stroke();
    }
  }

  switch (scene.style) {
    case "kyoto": drawKyoto(c, land, detail, random); break;
    case "santorini": drawSantorini(c, land, detail, random); break;
    case "marrakech": drawMarrakech(c, land, detail, random); break;
    case "reykjavik": drawReykjavik(c, land, detail, random); break;
    case "venice": drawVenice(c, land, detail, random); break;
    case "sahara": drawSahara(c, land, detail, random); break;
    case "alpine": drawAlpine(c, land, detail, random); break;
    case "bali": drawBali(c, land, detail, random); break;
  }
  c.fillStyle = color("#f3d9a8", .09);
  for (let i = 0; i < 180; i++) {
    const x = random() * W, y = random() * H;
    c.fillRect(x, y, random() * 1.2 + .3, random() * 1.2 + .3);
  }
  const vignette = c.createRadialGradient(W / 2, H / 2, 75, W / 2, H / 2, 410);
  vignette.addColorStop(.52, "rgba(10,15,16,0)");
  vignette.addColorStop(1, "rgba(8,13,14,.48)");
  c.fillStyle = vignette;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = "rgba(242,211,154,.25)";
  c.lineWidth = 1;
  c.strokeRect(7.5, 7.5, W - 15, H - 15);
}

function drawKyoto(c, land, detail, random) {
  path(c, [[0,145],[70,125],[143,143],[208,121],[280,148],[354,124],[435,141],[576,119],[576,270],[0,270]], "#28474b");
  for (let i = 0; i < 10; i++) {
    const x = i * 64 - 17, h = 70 + random() * 50;
    c.fillStyle = i % 2 ? "#243b3d" : "#304746"; c.fillRect(x, 183 - h / 3, 52, h + 45);
    c.fillStyle = "#263c3a"; c.fillRect(x - 6, 181 - h / 3, 64, 8);
    for (let row = 0; row < 3; row++) for (let col = 0; col < 2; col++) {
      c.fillStyle = color("#e8ad66", random() > .35 ? .65 : .16);
      c.fillRect(x + 10 + col * 23, 194 - h / 3 + row * 22, 8, 11);
    }
  }
  path(c, [[0,220],[170,181],[329,214],[576,165],[576,360],[0,360]], "#1d3030");
  c.fillStyle = "#382c27"; c.fillRect(0, 242, 576, 118);
  path(c, [[220,360],[295,248],[336,248],[415,360]], "#4c3b32");
  for (let i = 0; i < 11; i++) {
    const x = 18 + i * 53;
    c.fillStyle = i % 2 ? "#5d3930" : "#694338"; c.fillRect(x, 225 - (i % 3) * 12, 41, 101 + (i % 3) * 12);
    c.fillStyle = "#9c6545"; c.fillRect(x - 4, 222 - (i % 3) * 12, 49, 5);
    c.fillStyle = "#262b27"; c.fillRect(x + 10, 248 - (i % 3) * 12, 19, 30);
  }
  for (let i = 0; i < 14; i++) {
    const x = 21 + i * 41;
    const y = 154 + Math.sin(i) * 9;
    drawStringLantern(c, x, y, i % 3 === 0 ? "#d6784f" : "#c85e46", 1.05);
    c.strokeStyle = "rgba(228,179,111,.5)";
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y + 11); c.lineTo(x, y + 17); c.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const x = 16 + i * 49;
    c.fillStyle = i % 2 ? "#d6a86b" : "#b87d51";
    c.fillRect(x, 217 + (i % 3) * 7, 3, 10);
    c.fillStyle = "#293b35";
    c.fillRect(x - 2, 215 + (i % 3) * 7, 7, 2);
  }
  drawPerson(c, 134, 284, "#192222", .85); drawPerson(c, 463, 281, "#202625", .7);
  for (let i = 0; i < 18; i++) { c.fillStyle = color("#efad67", random() * .48); c.fillRect(random() * W, 242 + random() * 118, 2, 1); }
}
function drawSantorini(c, land, detail, random) {
  path(c, [[0,160],[85,140],[150,157],[250,132],[328,151],[415,125],[576,147],[576,235],[0,235]], "#356980");
  path(c, [[0,200],[90,172],[168,191],[261,159],[332,175],[414,150],[576,172],[576,360],[0,360]], "#e8d8ba");
  for (let i = 0; i < 13; i++) {
    const x = 14 + i * 44, y = 158 + (i % 4) * 19;
    c.fillStyle = ["#f1e7d0","#e7dbc2","#faf0d8"][i % 3];
    c.beginPath(); c.roundRect(x, y, 56, 103 + (i % 3) * 11, [13,13,0,0]); c.fill();
    c.fillStyle = "#407f98"; c.fillRect(x + 8, y + 23, 12, 18);
    c.fillStyle = "#326c83"; c.fillRect(x + 33, y + 22, 11, 17);
    c.fillStyle = "#2b6079"; c.fillRect(x + 21, y + 57, 14, 33);
    c.fillStyle = "#fff1d2"; c.fillRect(x - 3, y - 5, 62, 7);
  }
  path(c, [[0,292],[108,278],[181,296],[238,287],[310,310],[395,286],[487,309],[576,288],[576,360],[0,360]], "#d8c29d");
  for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? "#e5d6b8" : "#eee1c5"; c.fillRect(42 + i * 59, 285 + (i % 2) * 24, 46, 8); }
  for (let i = 0; i < 16; i++) drawFlower(c, random() * W, 260 + random() * 76, i % 2 ? "#d76966" : "#c95673", random() * 4 + 2);
  for (let i = 0; i < 15; i++) {
    const x = random() * W, y = 242 + random() * 104;
    c.strokeStyle = color(i % 2 ? "#b9956c" : "#fff3d4", .36);
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 12 + random() * 17, y - 2); c.stroke();
  }
  c.fillStyle = "#193b43"; c.fillRect(0, 225, W, 13);
}
function drawMarrakech(c, land, detail, random) {
  path(c, [[0,136],[70,119],[148,142],[225,115],[310,143],[399,122],[490,145],[576,119],[576,267],[0,267]], "#955943");
  c.fillStyle = "#75483a"; c.fillRect(0, 191, W, 169);
  for (let i = 0; i < 9; i++) {
    const x = i * 67 - 9;
    c.fillStyle = i % 2 ? "#a66248" : "#81503e"; c.fillRect(x, 164, 64, 135);
    c.fillStyle = "#bc7954"; c.fillRect(x - 4, 159, 72, 10);
    c.fillStyle = "#392e2a"; c.beginPath(); c.arc(x + 31, 228, 18, Math.PI, 0); c.lineTo(x + 49, 289); c.lineTo(x + 13, 289); c.fill();
    c.fillStyle = color("#e7bd77", .5); c.fillRect(x + 5, 178, 7, 11);
  }
  c.fillStyle = "#543c32"; c.fillRect(0, 280, W, 80);
  for (let i = 0; i < 7; i++) {
    const x = 18 + i * 85;
    c.fillStyle = i % 2 ? "#4c5c4d" : "#775745";
    c.beginPath(); c.moveTo(x, 213); c.lineTo(x + 39, 177); c.lineTo(x + 79, 213); c.fill();
    c.fillStyle = "#c18a51"; c.fillRect(x + 8, 211, 62, 63);
    c.fillStyle = "#624535"; c.fillRect(x + 15, 225, 18, 30); c.fillRect(x + 44, 225, 17, 30);
    c.strokeStyle = color("#e8bf7b", .55); c.lineWidth = 1;
    for (let stripe = 0; stripe < 5; stripe++) {
      c.beginPath(); c.moveTo(x + 10 + stripe * 12, 214); c.lineTo(x + 10 + stripe * 12, 270); c.stroke();
    }
  }
  for (let i = 0; i < 13; i++) {
    const x = 20 + i * 45, y = 326 + Math.sin(i * 3) * 14;
    c.fillStyle = ["#dba554","#648a69","#bb6950"][i % 3];
    c.beginPath(); c.ellipse(x, y, 14, 8, 0, 0, 7); c.fill();
    c.fillStyle = "#d9c18c";
    for (let seed = 0; seed < 3; seed++) c.fillRect(x - 6 + seed * 6, y - 2 + (seed % 2) * 3, 2, 2);
  }
  drawPerson(c, 277, 286, "#252a26", 1.05); drawPerson(c, 449, 292, "#302821", .8);
}
function drawReykjavik(c, land, detail, random) {
  path(c, [[0,185],[74,115],[143,177],[239,93],[309,169],[401,83],[475,161],[541,103],[576,131],[576,287],[0,287]], "#304853");
  for (const [x,y,w,h] of [[0,178,132,90],[110,183,120,87],[249,172,140,96],[393,179,128,88],[493,187,83,82]]) {
    c.fillStyle = "#233e49"; c.fillRect(x,y,w,h);
    path(c, [[x-7,y],[x+w/2,y-35],[x+w+8,y]], "#304f57");
    for (let wx = x + 17; wx < x + w - 10; wx += 32) {
      c.fillStyle = color("#f0bc72", random() > .3 ? .85 : .16); c.fillRect(wx, y + 22, 12, 16); c.fillRect(wx, y + 52, 12, 16);
    }
    c.strokeStyle = color("#9ab6ae", .32); c.lineWidth = 1;
    c.beginPath(); c.moveTo(x + 5, y + 12); c.lineTo(x + w - 5, y + 12); c.stroke();
  }
  path(c, [[0,272],[122,260],[208,272],[302,254],[398,274],[502,260],[576,271],[576,360],[0,360]], "#d0dad1");
  c.fillStyle = "#6b9b8e"; c.fillRect(0, 318, W, 42);
  for (let i = 0; i < 22; i++) {
    c.strokeStyle = color("#d6e8df", .22 + random() * .32); c.lineWidth = 1;
    c.beginPath(); c.moveTo(random() * W, 322 + random() * 30); c.lineTo(random() * W, 322 + random() * 30); c.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const x = 16 + i * 49, y = 308 + (i % 3) * 13;
    c.strokeStyle = color("#e4d7b4", .46); c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 13, y); c.moveTo(x + 4, y + 4); c.lineTo(x + 17, y + 4); c.stroke();
  }
  drawPerson(c, 329, 289, "#1c3339", .9);
}
function drawVenice(c, land, detail, random) {
  path(c, [[0,170],[104,149],[180,165],[275,130],[357,160],[443,139],[576,160],[576,277],[0,277]], "#5a7976");
  for (let i = 0; i < 8; i++) {
    const x = i * 76 - 13, h = 74 + random() * 50;
    c.fillStyle = ["#a95847","#bd7555","#d49a69","#815248"][i % 4];
    c.fillRect(x, 199 - h, 75, h + 88);
    c.fillStyle = "#dcb781"; c.fillRect(x - 3, 194 - h, 81, 5);
    c.fillStyle = "#e8c38b"; c.fillRect(x + 10, 214 - h, 12, 20); c.fillRect(x + 49, 214 - h, 12, 20);
    c.fillStyle = "#425251"; c.fillRect(x + 30, 246 - h, 15, 38);
    c.fillStyle = "#875844"; c.fillRect(x + 6, 257 - h, 11, 19); c.fillRect(x + 54, 257 - h, 11, 19);
  }
  c.fillStyle = "#324e52"; c.fillRect(0, 279, W, 81);
  for (let i = 0; i < 26; i++) { c.strokeStyle = color("#aad0c5", random() * .4); c.lineWidth = 1; c.beginPath(); c.moveTo(random() * W, 294 + random() * 55); c.lineTo(random() * W, 294 + random() * 55); c.stroke(); }
  path(c, [[211,325],[260,306],[390,306],[429,325],[398,339],[260,339]], "#171f20");
  c.strokeStyle = "#bd9b64"; c.lineWidth = 2; c.beginPath(); c.moveTo(329,306); c.lineTo(342,251); c.stroke();
  c.fillStyle = "#d6b370"; c.fillRect(0, 275, W, 4);
  drawPerson(c, 102, 275, "#25302c", .7);
}
function drawSahara(c, land, detail, random) {
  path(c, [[0,212],[88,171],[185,205],[266,151],[356,199],[462,155],[576,198],[576,360],[0,360]], "#a95843");
  path(c, [[0,249],[81,222],[190,243],[307,204],[398,236],[504,207],[576,226],[576,360],[0,360]], "#d6874e");
  path(c, [[0,306],[93,269],[206,302],[319,256],[421,294],[530,258],[576,278],[576,360],[0,360]], "#e8b866");
  for (let i = 0; i < 60; i++) {
    c.strokeStyle = color("#6e4937", random() * .18); c.lineWidth = 1;
    const x = random() * W, y = 245 + random() * 110;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 13, y - 3, x + 29, y); c.stroke();
  }
  for (let i = 0; i < 20; i++) {
    const x = random() * W, y = 239 + random() * 110;
    c.fillStyle = color(i % 3 ? "#f5d493" : "#bd6546", .52);
    c.fillRect(x, y, 1 + random() * 2, 1 + random() * 2);
  }
  for (let i = 0; i < 6; i++) {
    const x = 106 + i * 57, y = 272 + (i % 2) * 5;
    drawCamel(c, x, y, "#42382d", .62 + (i % 2) * .12);
    drawPerson(c, x - 8, y + 5, "#312b26", .68);
  }
}
function drawAlpine(c, land, detail, random) {
  path(c, [[0,215],[83,101],[151,181],[252,66],[333,178],[430,72],[511,180],[576,99],[576,291],[0,291]], "#617a72");
  path(c, [[0,203],[80,102],[112,145],[143,178],[252,66],[291,121],[333,178],[430,72],[461,123],[511,180],[576,99],[576,280],[0,280]], "#d9dfcf");
  path(c, [[222,99],[252,66],[276,111],[258,102],[247,113]], "#fbf0d7");
  path(c, [[401,103],[430,72],[455,118],[437,108],[427,121]], "#fbf0d7");
  path(c, [[0,267],[108,225],[186,272],[275,224],[375,278],[465,234],[576,264],[576,360],[0,360]], "#4f765b");
  for (let i = 0; i < 32; i++) {
    const x = random() * W, y = 258 + random() * 92, h = 13 + random() * 23;
    path(c, [[x,y-h],[x-h*.36,y],[x+h*.36,y]], i % 2 ? "#294e3e" : "#345b45");
    c.fillStyle = "#263e34"; c.fillRect(x - 1, y - 4, 2, 7);
  }
  for (let i = 0; i < 10; i++) {
    const x = 18 + i * 59, y = 300 + (i % 3) * 12;
    c.strokeStyle = color("#e4d38c", .64); c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 10, y - 3); c.moveTo(x + 4, y + 4); c.lineTo(x + 15, y + 1); c.stroke();
  }
  c.strokeStyle = "#3e4541"; c.lineWidth = 2; c.beginPath(); c.moveTo(64,99); c.lineTo(528,130); c.stroke();
  c.strokeStyle = "#d5d0ba"; c.lineWidth = 1; c.beginPath(); c.moveTo(68,96); c.lineTo(528,127); c.stroke();
  c.fillStyle = "#8b7557"; c.fillRect(465, 221, 52, 36);
  path(c, [[458,222],[490,197],[524,222]], "#594c3d");
  c.fillStyle = "#273a35"; c.fillRect(476, 233, 11, 14); c.fillRect(497, 233, 11, 14);
  drawCablecar(c, 346, 119, .72);
  for (let i = 0; i < 12; i++) drawFlower(c, random() * W, 330 + random() * 29, ["#d98d76","#f0cf75","#e9ede0"][i % 3], 3);
}
function drawBali(c, land, detail, random) {
  path(c, [[0,199],[91,126],[159,169],[246,99],[327,158],[401,108],[496,169],[576,127],[576,286],[0,286]], "#315d52");
  c.fillStyle = "#254d43";
  for (let i = 0; i < 7; i++) {
    const x = i * 90 - 22, y = 187 - (i % 3) * 20;
    c.beginPath(); c.arc(x + 39, y, 29, Math.PI, Math.PI * 2); c.fill(); c.fillRect(x + 10, y, 58, 23);
  }
  for (let layer = 0; layer < 5; layer++) {
    const y = 216 + layer * 29;
    c.beginPath();
    c.moveTo(0, y + 8);
    for (let x = 0; x <= W; x += 16) c.lineTo(x, y + Math.sin(x * .025 + layer) * 8 + Math.sin(x * .011) * 8);
    c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fillStyle = ["#49836b","#61906c","#78a46c","#4e8060","#365f4f"][layer]; c.fill();
    c.strokeStyle = color("#d5c983", .55); c.lineWidth = 2; c.stroke();
  }
  c.fillStyle = "#3d4740"; c.fillRect(404, 199, 31, 42);
  path(c, [[398,198],[419,175],[440,198]], "#654f3b");
  c.fillStyle = "#e2b76c"; c.fillRect(414, 214, 10, 27);
  drawPerson(c, 241, 291, "#243a31", .8); drawPerson(c, 273, 298, "#354c3c", .7);
  for (let i = 0; i < 20; i++) drawFlower(c, random() * W, 326 + random() * 31, i % 2 ? "#f2e5b3" : "#dc9270", 2 + random() * 2);
  for (let i = 0; i < 12; i++) {
    const x = 12 + i * 49, y = 305 + (i % 3) * 10;
    c.strokeStyle = color("#c9d88b", .48); c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 22, y - 5); c.moveTo(x + 4, y + 3); c.lineTo(x + 26, y - 2); c.stroke();
  }
}

function drawStringLantern(c, x, y, fill, scale = 1) {
  c.strokeStyle = "#282b26"; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y - 15 * scale); c.lineTo(x, y - 6 * scale); c.stroke();
  c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, 6 * scale, 9 * scale, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#f2cb82"; c.fillRect(x - 1.2 * scale, y - 8 * scale, 2.4 * scale, 16 * scale);
  c.fillStyle = "#292723"; c.fillRect(x - 4 * scale, y - 10 * scale, 8 * scale, 2 * scale); c.fillRect(x - 4 * scale, y + 8 * scale, 8 * scale, 2 * scale);
}
function drawPerson(c, x, y, fill, scale = 1) {
  c.fillStyle = fill;
  c.beginPath(); c.arc(x, y - 25 * scale, 4 * scale, 0, Math.PI * 2); c.fill();
  path(c, [[x - 6 * scale,y - 19 * scale],[x + 6 * scale,y - 19 * scale],[x + 8 * scale,y],[x - 8 * scale,y]], fill);
  c.strokeStyle = fill; c.lineWidth = 3 * scale; c.beginPath(); c.moveTo(x - 3 * scale,y); c.lineTo(x - 6 * scale,y + 12 * scale); c.moveTo(x + 3 * scale,y); c.lineTo(x + 6 * scale,y + 12 * scale); c.stroke();
}
function drawFlower(c, x, y, fill, radius) {
  c.fillStyle = fill;
  for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + Math.cos(i * 1.256) * radius * .7, y + Math.sin(i * 1.256) * radius * .7, radius * .48, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = "#e5ce73"; c.beginPath(); c.arc(x, y, radius * .3, 0, Math.PI * 2); c.fill();
}
function drawCamel(c, x, y, fill, scale = 1) {
  c.fillStyle = fill;
  c.beginPath(); c.ellipse(x, y - 8 * scale, 22 * scale, 9 * scale, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(x - 7 * scale, y - 18 * scale, 8 * scale, Math.PI, 0); c.fill();
  c.beginPath(); c.arc(x + 7 * scale, y - 18 * scale, 8 * scale, Math.PI, 0); c.fill();
  c.beginPath(); c.moveTo(x + 16 * scale,y - 12 * scale); c.lineTo(x + 25 * scale,y - 26 * scale); c.lineTo(x + 30 * scale,y - 27 * scale); c.lineTo(x + 28 * scale,y - 7 * scale); c.fill();
  c.fillRect(x - 15 * scale, y - 4 * scale, 4 * scale, 15 * scale); c.fillRect(x + 9 * scale, y - 4 * scale, 4 * scale, 15 * scale);
}
function drawCablecar(c, x, y, scale = 1) {
  c.strokeStyle = "#4b5048"; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y - 25 * scale); c.lineTo(x, y - 6 * scale); c.stroke();
  roundRect(c, x - 13 * scale, y - 8 * scale, 26 * scale, 25 * scale, 5 * scale, "#c44f3d", "#e5bb77");
  c.fillStyle = "#9ac0b4"; c.fillRect(x - 8 * scale, y - 3 * scale, 16 * scale, 8 * scale);
}

function drawProp(c, diff, variant, random) {
  const x = diff.x * W, y = diff.y * H;
  let px = x, py = y, size = 1;
  const changed = variant === 1;
  if (diff.change === "move" && changed) { px += 23; py -= 10; }
  if (diff.change === "size" && changed) size = 1.65;
  if (diff.change === "missing" && changed) return;
  if (diff.change === "extra" && !changed) return;
  c.save();
  c.translate(px, py); c.scale(size, size);
  const warm = diff.change === "color" && changed;
  const lit = diff.change === "light" ? changed : true;
  const main = warm ? "#49abc0" : "#d5774c";
  const ink = "#252a25";
  switch (diff.kind) {
    case "lantern": case "lamp":
      drawStringLantern(c, 0, -2, lit ? main : "#4a4b41", 1.25);
      if (lit) { c.fillStyle = color("#ffcf77", .22); c.beginPath(); c.arc(0, -2, 17, 0, Math.PI * 2); c.fill(); }
      break;
    case "plant":
      c.fillStyle = warm ? "#57aeba" : "#bf695a"; c.beginPath(); c.moveTo(-11,1); c.lineTo(-8,14); c.lineTo(8,14); c.lineTo(11,1); c.fill();
      for (let i = 0; i < 5; i++) { c.fillStyle = i % 2 ? "#558762" : "#719365"; c.beginPath(); c.ellipse((i - 2) * 4,-6 - (i % 2) * 5,4,8,-.4,0,Math.PI * 2); c.fill(); }
      break;
    case "bird":
      c.strokeStyle = "#202d2a"; c.lineWidth = 2.5; c.beginPath(); c.arc(-5, 0, 6, Math.PI, 4.8); c.arc(5, 0, 6, 4.7, Math.PI * 2); c.stroke();
      c.fillStyle = "#e7c787"; c.beginPath(); c.arc(0, -1, 2, 0, Math.PI * 2); c.fill();
      break;
    case "sign":
      roundRect(c, -14, -10, 28, 19, 2, "#c58d50", "#463a2e");
      c.fillStyle = "#362e25"; c.font = "bold 9px Georgia"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(diff.change === "text" && changed ? "✿" : "茶", 0, 0);
      c.strokeStyle = "#513a2c"; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 9); c.lineTo(0, 17); c.stroke();
      break;
    case "umbrella":
      c.fillStyle = "#ba5747"; c.beginPath(); c.arc(0, 1, 15, Math.PI, Math.PI * 2); c.lineTo(0, 2); c.fill();
      c.strokeStyle = "#342d28"; c.lineWidth = 1; c.beginPath(); c.moveTo(0, 1); c.lineTo(0, 17); c.stroke();
      if (diff.change === "pattern" && changed) { c.strokeStyle = "#f0d495"; c.beginPath(); c.moveTo(-10,-8); c.lineTo(-2,0); c.moveTo(9,-9); c.lineTo(2,0); c.stroke(); }
      break;
    case "cat":
      c.fillStyle = "#d7c28f"; c.beginPath(); c.ellipse(0, 0, 11, 6, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(-6,-6,5,0,Math.PI*2); c.fill(); c.beginPath(); c.moveTo(-10,-9); c.lineTo(-12,-16); c.lineTo(-5,-12); c.fill(); c.beginPath(); c.moveTo(-3,-10); c.lineTo(1,-15); c.lineTo(1,-8); c.fill();
      c.strokeStyle = "#d7c28f"; c.lineWidth = 2; c.beginPath(); c.moveTo(8,0); c.quadraticCurveTo(16,-9,12,-13); c.stroke();
      break;
    case "window":
      roundRect(c,-9,-13,18,25,2,warm ? "#53a8b7" : "#d6a461","#332e28");
      c.fillStyle = "#293735"; c.fillRect(-6,-10,12,19); c.fillStyle = lit ? "#f7cb75" : "#52615b"; c.fillRect(-4,-8,8,15);
      c.strokeStyle = "#563a2c"; c.lineWidth = 2; c.beginPath(); c.moveTo(0,-10); c.lineTo(0,9); c.stroke();
      break;
    case "flag":
      c.strokeStyle = "#4a3d32"; c.lineWidth = 2; c.beginPath(); c.moveTo(-4,-14); c.lineTo(-4,15); c.stroke();
      c.fillStyle = warm ? "#56aabb" : "#cc5647"; c.beginPath(); c.moveTo(-3,-13); c.lineTo(13,-9); c.lineTo(-3,-4); c.fill();
      break;
    case "door":
      roundRect(c,-10,-15,20,30,7,warm ? "#5898a0" : "#8e5541","#392f28");
      c.fillStyle = "#302e28"; c.beginPath(); c.arc(5,2,1.3,0,Math.PI*2); c.fill();
      break;
    case "pot":
      c.fillStyle = warm ? "#4a9fb0" : "#c37d50"; c.beginPath(); c.moveTo(-10,-5); c.lineTo(-7,10); c.lineTo(7,10); c.lineTo(10,-5); c.fill(); c.fillStyle = "#433b2b"; c.fillRect(-12,-7,24,4);
      if (diff.change === "pattern" && changed) { c.strokeStyle = "#f0d088"; c.lineWidth=2; c.beginPath(); c.moveTo(-7,0); c.lineTo(7,0); c.stroke(); }
      break;
    case "spice":
      c.fillStyle = warm ? "#48a9b5" : "#d2a04f"; c.beginPath(); c.ellipse(0,3,13,7,0,0,Math.PI*2); c.fill();
      c.fillStyle = "#a74b38"; c.beginPath(); c.ellipse(0,1,7,4,0,0,Math.PI*2); c.fill();
      break;
    case "arch":
      c.strokeStyle = "#d5aa6b"; c.lineWidth = 3; c.beginPath(); c.arc(0,0,12,Math.PI,0); c.stroke();
      if (diff.change === "pattern" && changed) { c.fillStyle="#e9ce8a"; for(let i=-1;i<=1;i++) { c.beginPath(); c.arc(i*7,-8,2,0,Math.PI*2); c.fill(); } }
      break;
    case "basket":
      c.fillStyle = warm ? "#4fa7af" : "#b77e48"; c.beginPath(); c.moveTo(-12,-7); c.lineTo(12,-7); c.lineTo(9,8); c.lineTo(-9,8); c.fill();
      c.strokeStyle = "#efd092"; c.lineWidth=1; c.beginPath(); c.arc(0,-6,8,Math.PI,0); c.stroke();
      break;
    case "camel": drawCamel(c, 0, 6, "#a77a48", .52); break;
    case "aurora":
      c.strokeStyle = warm ? "#e56d8e" : "#69d5b1"; c.lineWidth=4; c.beginPath(); c.moveTo(-14,6); c.quadraticCurveTo(-3,-11,15,-3); c.stroke(); c.strokeStyle="#b6dbaa"; c.lineWidth=2; c.beginPath(); c.moveTo(-12,10); c.quadraticCurveTo(2,0,14,4); c.stroke();
      break;
    case "snow":
      c.strokeStyle="#f1f3de"; c.lineWidth=2;
      for(let i=-1;i<=1;i++){ c.beginPath(); c.moveTo(i*7-4,-3); c.lineTo(i*7+4,3); c.moveTo(i*7+4,-3); c.lineTo(i*7-4,3); c.stroke(); }
      if (diff.change === "pattern" && changed) { c.fillStyle="#f3d683"; c.beginPath();c.arc(0,0,3,0,Math.PI*2);c.fill(); }
      break;
    case "chimney":
      c.fillStyle="#8a5946"; c.fillRect(-8,-13,16,22); c.fillStyle="#bd7652"; c.fillRect(-10,-15,20,4);
      break;
    case "star":
      c.fillStyle="#fff0bd"; starPath(c,0,0,8,3,5); c.fill();
      break;
    case "gondola":
      c.fillStyle="#182326"; c.beginPath(); c.moveTo(-17,-2); c.quadraticCurveTo(0,13,18,-2); c.lineTo(10,4); c.lineTo(-11,4); c.fill();
      c.strokeStyle="#c59f61"; c.lineWidth=1; c.beginPath(); c.moveTo(0,-2); c.lineTo(0,-16); c.stroke();
      break;
    case "ripple":
      c.strokeStyle="#b8d3c4"; c.lineWidth=1.5;
      c.beginPath(); c.ellipse(0,0,15,4,0,0,Math.PI*2);c.stroke();
      if (diff.change === "pattern" && changed) { c.beginPath(); c.ellipse(0,0,8,2,0,0,Math.PI*2); c.stroke(); }
      break;
    case "cactus":
      c.strokeStyle="#698763"; c.lineWidth=5; c.lineCap="round"; c.beginPath(); c.moveTo(0,10); c.lineTo(0,-11); c.moveTo(0,-1); c.lineTo(-7,-1); c.lineTo(-7,-7); c.moveTo(0,4); c.lineTo(7,4); c.lineTo(7,-3); c.stroke(); c.lineCap="butt";
      break;
    case "saddle":
      c.fillStyle=warm?"#4ba7b6":"#bf5142"; path(c,[[-11,-6],[0,-12],[12,-5],[9,4],[-8,4]],c.fillStyle);
      c.strokeStyle="#efcb7a";c.lineWidth=1;c.beginPath();c.moveTo(-7,-4);c.lineTo(7,-4);c.stroke();
      break;
    case "footprint":
      c.fillStyle="#8d5138";c.beginPath();c.ellipse(-5,1,3,6,-.4,0,Math.PI*2);c.ellipse(5,-3,3,6,.4,0,Math.PI*2);c.fill();
      break;
    case "pine":
      path(c,[[0,-18],[-13,2],[13,2]],"#366148");path(c,[[0,-9],[-15,9],[15,9]],"#294f3d");c.fillStyle="#543c2b";c.fillRect(-2,8,4,9);
      break;
    case "flower":
      drawFlower(c,0,0,warm?"#57bed0":"#df8274",7);
      if(diff.change==="pattern"&&changed){c.strokeStyle="#f4d57d";c.lineWidth=1;c.beginPath();c.arc(0,0,10,0,Math.PI*2);c.stroke();}
      break;
    case "cablecar": drawCablecar(c,0,0,.7); break;
    case "bell":
      c.fillStyle="#d6b65d"; c.beginPath(); c.moveTo(-8,-5); c.quadraticCurveTo(-8,8,-12,9); c.lineTo(12,9); c.quadraticCurveTo(8,8,8,-5); c.arc(0,-5,8,0,Math.PI); c.fill(); c.fillRect(-3,-10,6,3);
      break;
    case "rice":
      c.strokeStyle="#e5d58b";c.lineWidth=2;c.beginPath();c.moveTo(-13,0);c.quadraticCurveTo(0,-8,13,0);c.stroke();
      if(diff.change==="pattern"&&changed){c.beginPath();c.moveTo(-12,6);c.quadraticCurveTo(0,-2,12,6);c.stroke();}
      break;
    case "hat":
      c.fillStyle=warm?"#49a5b2":"#d4ad64";c.beginPath();c.ellipse(0,0,13,5,0,0,Math.PI*2);c.fill();c.beginPath();c.arc(0,-3,8,Math.PI,Math.PI*2);c.fill();
      break;
  }
  c.restore();
}
function starPath(c, x, y, outer, inner, points) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 ? inner : outer;
    const angle = -Math.PI / 2 + i * Math.PI / points;
    const px = x + Math.cos(angle) * radius, py = y + Math.sin(angle) * radius;
    if (!i) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.closePath();
}

function renderPanel(target, variant) {
  const scene = currentScene();
  const random = randomFor(activeSeed ^ (sceneIndex * 0x9e3779b9));
  target.save();
  drawBackground(target, scene, variant, random);
  scene.differences.forEach((diff) => drawProp(target, diff, variant, random));
  drawPostcardDetails(target, scene, variant);
  target.restore();
}
function drawPostcardDetails(c, scene, variant) {
  c.fillStyle = "rgba(247,225,183,.55)";
  c.font = "italic 10px Georgia";
  c.textAlign = "right";
  c.fillText(scene.name.toUpperCase(), W - 21, H - 18);
  c.textAlign = "left";
  c.fillStyle = "rgba(241,215,164,.38)";
  c.font = "8px Georgia";
  c.fillText("B.A.  /  " + String(sceneIndex + 1).padStart(2, "0"), 19, H - 19);
}
function render() {
  if (!ctx || !currentScene()) return;
  renderPanel(panelContexts[0], 0);
  renderPanel(panelContexts[1], 1);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(panels[0], 0, 0);
  ctx.drawImage(panels[1], W, 0);
  ctx.fillStyle = "rgba(17,24,23,.78)";
  ctx.fillRect(W - 1, 0, 2, H);
  ctx.strokeStyle = "rgba(239,210,158,.38)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W, H); ctx.stroke();
  if (blinking && blinkEnergy > 0) {
    const pulse = .38 + (Math.sin(performance.now() * .012) + 1) * .08;
    ctx.globalAlpha = pulse;
    ctx.drawImage(panels[1], 0, 0);
    ctx.drawImage(panels[0], W, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(17,23,22,.86)";
    ctx.fillRect(W / 2 - 48, 15, 96, 20);
    ctx.fillStyle = "#f0ce8b";
    ctx.font = "8px sans-serif"; ctx.textAlign = "center"; ctx.fillText("COMPARING", W / 2, 28);
  }
  drawFoundMarkers();
  if (mode === "play" && keyboardMode) drawCursor();
  if (hintTarget && performance.now() < hintUntil) drawCompassHint();
}
function drawFoundMarkers() {
  const c = ctx;
  c.save();
  for (const index of found) {
    const diff = currentScene().differences[index];
    for (let panel = 0; panel < 2; panel++) {
      let x = diff.x * W + panel * W, y = diff.y * H;
      if (diff.change === "move" && panel === 1) { x += 23; y -= 10; }
      c.beginPath(); c.arc(x, y, 17, 0, Math.PI * 2);
      c.strokeStyle = "#f3d382"; c.lineWidth = 2.3; c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.arc(x, y, 12, 0, Math.PI * 2);
      c.strokeStyle = "rgba(17,23,21,.85)"; c.lineWidth = 1; c.stroke();
      c.strokeStyle = "#fff0bc"; c.lineWidth = 1; c.beginPath(); c.moveTo(x - 4, y); c.lineTo(x + 4, y); c.moveTo(x, y - 4); c.lineTo(x, y + 4); c.stroke();
    }
  }
  c.restore();
}
function drawCursor() {
  const x = cursor.x + cursor.panel * W, y = cursor.y;
  ctx.save();
  ctx.strokeStyle = "#fff1bf"; ctx.lineWidth = 2; ctx.shadowColor = "#111"; ctx.shadowBlur = 4;
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.moveTo(x - 16, y); ctx.lineTo(x - 6, y); ctx.moveTo(x + 6, y); ctx.lineTo(x + 16, y); ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 6); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 16); ctx.stroke();
  ctx.restore();
}
function drawCompassHint() {
  const diff = currentScene().differences[hintTarget];
  const dx = diff.x * W - cursor.x, dy = diff.y * H - cursor.y;
  const angle = Math.atan2(dy, dx);
  const x = 25 + (cursor.panel ? W : 0), y = 62;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(angle);
  ctx.fillStyle = "#f1d28c"; ctx.beginPath(); ctx.moveTo(14,0); ctx.lineTo(-7,-6); ctx.lineTo(-4,0); ctx.lineTo(-7,6); ctx.fill();
  ctx.restore();
}
function drawMapPreview() {
  const scene = scenes[0];
  activeSeed = dailySeed;
  sceneIndex = 0;
  renderPanel(panelContexts[0], 0);
  renderPanel(panelContexts[1], 1);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(panels[0], 0, 0);
  ctx.drawImage(panels[1], W, 0);
  ctx.fillStyle = "rgba(13,20,20,.36)";
  ctx.fillRect(0, 0, canvas.width, H);
  void scene;
}

function markAt(x, y, panel = 0) {
  if (mode !== "play") return;
  const localX = x - panel * W;
  cursor = { x: localX, y, panel };
  keyboardMode = false;
  for (let i = 0; i < currentScene().differences.length; i++) {
    if (found.has(i)) continue;
    const diff = currentScene().differences[i];
    let targetX = diff.x * W, targetY = diff.y * H;
    if (diff.change === "move" && panel === 1) { targetX += 23; targetY -= 10; }
    const radius = diff.kind === "bird" || diff.kind === "star" ? 23 : 27;
    if (Math.hypot(localX - targetX, y - targetY) <= radius) {
      found.add(i);
      combo = comboAge <= 10 ? combo + 1 : 1;
      comboAge = 0;
      const noBlink = !blinking;
      const bonus = noBlink ? 30 : 0;
      score += 100 + Math.min(combo - 1, 8) * 20 + bonus;
      $("#board-note").textContent = noBlink ? "SHARP EYE · NO BLINK BONUS" : "DETAIL MARKED";
      updateHud();
      render();
      chime();
      announce(`${diff.label} found. ${currentScene().differences.length - found.size} differences remaining.`);
      if (found.size === currentScene().differences.length) finishScene();
      return;
    }
  }
  seconds = Math.max(0, seconds - 6);
  score = Math.max(0, score - 25);
  combo = 0;
  comboAge = 0;
  $("#board-note").textContent = "NOT QUITE · SIX SECONDS LOST";
  if (!reducedMotion) {
    shell.classList.remove("shake");
    void shell.offsetWidth;
    shell.classList.add("shake");
  }
  updateHud();
  render();
  announce("Not a difference. Six seconds lost.");
  if (seconds <= 0) gameOver();
}
function gameOver() {
  mode = "win";
  $("#win-stamp").textContent = "TIME EXPEDITION ENDED";
  $("#win-title").textContent = "The atlas can wait.";
  $("#win-copy").textContent = `${found.size} of 8 differences found · ${score.toLocaleString()} field points`;
  $("#win-stars").textContent = starText(0);
  $("#next-button").textContent = "Try this postcard again";
  winOverlay.hidden = false;
}
function requestHint() {
  if (mode !== "play" || hintsLeft <= 0) return;
  const available = currentScene().differences.map((_, i) => i).filter((i) => !found.has(i));
  if (!available.length) return;
  const target = available[0];
  const diff = currentScene().differences[target];
  const dx = diff.x * W - cursor.x, dy = diff.y * H - cursor.y;
  const compass = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  const direction = compass[Math.round((Math.atan2(dy, dx) * 4 / Math.PI + 8) % 8) % 8];
  const distance = Math.hypot(dx, dy);
  const band = distance < 95 ? "NEAR" : distance < 230 ? "MID RANGE" : "FAR";
  hintTarget = target;
  hintUntil = performance.now() + 4200;
  hintsLeft--;
  $("#hint-text").textContent = `${direction} · ${band}`;
  $("#hint-needle").style.setProperty("--needle-angle", `${Math.atan2(dy, dx) * 180 / Math.PI}deg`);
  hintToast.hidden = false;
  window.setTimeout(() => { if (performance.now() >= hintUntil) hintToast.hidden = true; }, 4300);
  updateHud();
  render();
  announce(`Compass points ${direction}, ${band.toLowerCase()}.`);
}

function beginAudio() {
  if (muted || audioContext) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  audioContext = new AudioContext();
  const master = audioContext.createGain();
  master.gain.value = .025;
  master.connect(audioContext.destination);
  for (const [frequency, gain] of [[110, .28], [164.81, .14], [220, .08]]) {
    const oscillator = audioContext.createOscillator();
    const voice = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    voice.gain.value = gain;
    oscillator.connect(voice); voice.connect(master);
    oscillator.start();
    ambientNodes.push(oscillator, voice);
  }
  ambientNodes.push(master);
}
function chime(bright = false) {
  if (muted) return;
  beginAudio();
  if (!audioContext) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  osc.type = "sine";
  osc.frequency.setValueAtTime(bright ? 659.25 : 523.25, now);
  osc.frequency.exponentialRampToValueAtTime(bright ? 987.77 : 783.99, now + .18);
  gain.gain.setValueAtTime(.0001, now);
  gain.gain.exponentialRampToValueAtTime(.11, now + .025);
  gain.gain.exponentialRampToValueAtTime(.0001, now + .42);
  osc.connect(gain); gain.connect(audioContext.destination);
  osc.start(now); osc.stop(now + .44);
}
function stopAudio() {
  for (const node of ambientNodes) {
    if (node instanceof OscillatorNode) node.stop();
    node.disconnect();
  }
  ambientNodes = [];
  audioContext = null;
}
function releaseBlink() {
  blinking = false;
  $("#blink-button").classList.remove("active");
  $("#blink-button").setAttribute("aria-pressed", "false");
}
function startBlink() {
  if (mode !== "play" || blinkEnergy <= 0 || blinking) return;
  beginAudio();
  blinking = true;
  $("#blink-button").classList.add("active");
  $("#blink-button").setAttribute("aria-pressed", "true");
  $("#board-note").textContent = "BLINK COMPARATOR · RELEASE TO REFILL";
  render();
}
function tick(now) {
  const delta = Math.min(.08, (now - timerLast) / 1000);
  timerLast = now;
  if (mode === "play") {
    seconds = Math.max(0, seconds - delta);
    comboAge += delta;
    if (comboAge > 10) combo = 0;
    if (blinking) {
      blinkEnergy = Math.max(0, blinkEnergy - delta * 28);
      if (blinkEnergy <= 0) releaseBlink();
    } else {
      blinkEnergy = Math.min(100, blinkEnergy + delta * 11);
    }
    if (now - lastTick > 90) {
      updateHud();
      render();
      lastTick = now;
    }
    if (seconds <= 0) gameOver();
  }
  requestAnimationFrame(tick);
}

function buildMap() {
  const grid = $("#scene-grid");
  grid.replaceChildren();
  scenes.forEach((scene, index) => {
    const button = document.createElement("button");
    const locked = !freePlay && index >= unlocks && index !== 0;
    button.type = "button";
    button.className = "scene-card";
    button.disabled = locked;
    button.style.setProperty("--scene-tint", scene.tint);
    button.style.setProperty("--scene-accent", scene.accent);
    button.innerHTML = `<span class="card-number">${String(index + 1).padStart(2, "0")} ${locked ? "· LOCKED" : "· OPEN"}</span><span class="card-stars">${starText(sceneStars[index])}</span><strong class="card-name">${scene.name}</strong><span class="card-loc">${scene.region.split(" · ")[0]}</span>`;
    button.addEventListener("click", () => { seed = hashString(`${dailySeed}:${index}`); resetScene(index, { seed }); beginAudio(); });
    grid.append(button);
  });
}
function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * canvas.width / rect.width,
    y: (event.clientY - rect.top) * canvas.height / rect.height,
  };
}
canvas.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse" && !keyboardMode) {
    const point = canvasPoint(event);
    cursor = { x: point.x % W, y: point.y, panel: point.x >= W ? 1 : 0 };
  }
});
canvas.addEventListener("pointerdown", (event) => {
  if (event.button === 2) { event.preventDefault(); startBlink(); return; }
  if (event.button !== 0) return;
  const point = canvasPoint(event);
  markAt(point.x, point.y, point.x >= W ? 1 : 0);
});
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
$("#blink-button").addEventListener("pointerdown", (event) => { event.preventDefault(); startBlink(); });
window.addEventListener("pointerup", releaseBlink);
window.addEventListener("pointercancel", releaseBlink);
window.addEventListener("blur", releaseBlink);
window.addEventListener("keydown", (event) => {
  if (event.code === "Space") { event.preventDefault(); startBlink(); return; }
  if (event.key === "Escape") { releaseBlink(); if (mode === "play" || mode === "win") { buildMap(); setMode("map"); } return; }
  if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","a","d","w","s","A","D","W","S"].includes(event.key) && mode === "play") {
    event.preventDefault(); keyboardMode = true;
    const step = event.shiftKey ? 30 : 16;
    if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") cursor.x -= step;
    if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") cursor.x += step;
    if (event.key === "ArrowUp" || event.key.toLowerCase() === "w") cursor.y -= step;
    if (event.key === "ArrowDown" || event.key.toLowerCase() === "s") cursor.y += step;
    if (cursor.x < 0) { cursor.x = W; cursor.panel = 1 - cursor.panel; }
    if (cursor.x > W) { cursor.x = 0; cursor.panel = 1 - cursor.panel; }
    cursor.y = Math.max(30, Math.min(H - 25, cursor.y));
    render();
  }
  if (event.key === "Enter" && mode === "play") {
    event.preventDefault();
    markAt(cursor.x + cursor.panel * W, cursor.y, cursor.panel);
    keyboardMode = true;
    render();
  }
  if (event.key.toLowerCase() === "h" && mode === "play") requestHint();
});
window.addEventListener("keyup", (event) => { if (event.code === "Space") releaseBlink(); });
$("#hint-button").addEventListener("click", requestHint);
$("#daily-button").addEventListener("click", () => { startDaily(); beginAudio(); });
$("#freeplay-button").addEventListener("click", () => { freePlay = true; buildMap(); });
$("#atlas-button").addEventListener("click", () => {
  if (mode !== "map") { buildMap(); setMode("map"); }
  else resetScene(sceneIndex, { seed: activeSeed, keepScore: true });
});
$("#map-button").addEventListener("click", () => { buildMap(); setMode("map"); });
$("#next-button").addEventListener("click", () => {
  if ($("#win-title").textContent === "The atlas can wait.") resetScene(sceneIndex, { seed: activeSeed });
  else resetScene((sceneIndex + 1) % scenes.length, { seed: hashString(`${activeSeed}:${sceneIndex + 1}`) });
  beginAudio();
});
$("#contrast-toggle").addEventListener("click", (event) => {
  const active = document.body.classList.toggle("high-contrast");
  event.currentTarget.setAttribute("aria-pressed", String(active));
});
$("#mute-toggle").addEventListener("click", (event) => {
  muted = !muted;
  event.currentTarget.setAttribute("aria-pressed", String(muted));
  event.currentTarget.innerHTML = muted ? "♫ <span>Sound off</span>" : "♫ <span>Sound on</span>";
  if (muted) stopAudio(); else beginAudio();
});

for (const scene of scenes) {
  if (scene.differences.length !== 8 || scene.differences.some((d) => !(d.x > 0 && d.x < 1 && d.y > 0 && d.y < 1))) {
    throw new Error(`Invalid difference coordinates in ${scene.name}`);
  }
}
buildMap();
if (shot === "play" || shot === "blink") {
  resetScene(0, { seed: seededFromUrl === null ? 1 : seed, foundCount: shotFound });
  if (shot === "blink") startBlink();
} else if (shot === "win") {
  resetScene(0, { seed: seededFromUrl === null ? 1 : seed, complete: true });
} else {
  setMode("map");
}
updateHud();
requestAnimationFrame(tick);
