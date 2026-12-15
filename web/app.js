import { FallModel } from "./gru.js";
import { CONNECTIONS, TARGET_LANDMARKS, extractPoints, isValidPose, frameFeatures } from "./features.js";

const MP_VERSION = "1.4.0";
const MP_CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
// ไฟล์ .task ถูกคัดลอกจาก assets/ ตอน build บน Vercel ถ้าไม่มีจะใช้ไฟล์ทางการของ Google แทน
const POSE_MODEL_URLS = [
  "models/pose_landmarker_full.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
];

const $ = (id) => document.getElementById(id);
const video = $("video");
const canvas = $("overlay");
const ctx = canvas.getContext("2d");

let landmarker = null;
let model = null;
let running = false;
let stream = null;
let buffer = [];
let threshold = 0.6;
let lastVideoTime = -1;
let lastFrameTs = performance.now();
let fpsSmooth = 0;

async function loadPoseLandmarker() {
  const { FilesetResolver, PoseLandmarker } = await import(`${MP_CDN}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_CDN}/wasm`);
  let lastErr;
  for (const url of POSE_MODEL_URLS) {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        return await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: url, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr;
}

async function init() {
  try {
    [landmarker, model] = await Promise.all([loadPoseLandmarker(), FallModel.load("models/fall_model.json")]);
  } catch (e) {
    console.error(e);
    $("loadStatus").textContent = `โหลดโมเดลไม่สำเร็จ: ${e.message ?? e}`;
    return;
  }
  if (model.numFeatures === 14) {
    const note = $("modelNote");
    note.hidden = false;
    note.textContent =
      "หมายเหตุ: โมเดลใน assets/fall_model.keras รับข้อมูล 14 ฟีเจอร์ แต่โค้ดเก็บข้อมูลปัจจุบันสร้าง 20 ฟีเจอร์ " +
      "หน้านี้จึงใช้ มุม 2 ค่า + พิกัด (x, y) 6 จุด ซึ่งเป็นการเดาโครงสร้างของโมเดลรุ่นเก่า ผลอาจคลาดเคลื่อน " +
      "ควรเทรนโมเดลใหม่แล้วรัน tools/export_web_model.py";
  }
  $("loadStatus").textContent = `พร้อมใช้งาน (โมเดลดูย้อนหลัง ${model.timeSteps} เฟรม, ${model.numFeatures} ฟีเจอร์)`;
  $("btnCamera").disabled = false;
  $("fileInput").disabled = false;
}

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
  } catch (e) {
    $("loadStatus").textContent = `เปิดกล้องไม่ได้: ${e.message}`;
    return;
  }
  video.srcObject = stream;
  video.loop = false;
  await video.play();
  start();
}

function startFile(file) {
  stopStream();
  video.srcObject = null;
  video.src = URL.createObjectURL(file);
  video.loop = true;
  video.play().then(start);
}

function start() {
  buffer = [];
  lastVideoTime = -1;
  running = true;
  $("placeholder").hidden = true;
  $("btnStop").disabled = false;
  requestAnimationFrame(loop);
}

function stopStream() {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}

function stop() {
  running = false;
  stopStream();
  video.pause();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $("placeholder").hidden = false;
  $("btnStop").disabled = true;
  setStatus("idle", "หยุดแล้ว");
}

function setStatus(kind, text) {
  const el = $("status");
  el.className = `status ${kind}`;
  el.textContent = text;
}

function draw(result, points) {
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!points) return;
  const px = (idx) => [points.norm[idx][0] * canvas.width, points.norm[idx][1] * canvas.height];
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgb(0,200,255)";
  for (const [a, b] of CONNECTIONS) {
    if (!(a in points.norm) || !(b in points.norm)) continue;
    const [x1, y1] = px(a);
    const [x2, y2] = px(b);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgb(0,255,0)";
  for (const idx of TARGET_LANDMARKS) {
    if (!(idx in points.norm)) continue;
    const [x, y] = px(idx);
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function updatePanel(pred, left, right) {
  $("leftAngle").textContent = left == null ? "–" : `${left.toFixed(1)}°`;
  $("rightAngle").textContent = right == null ? "–" : `${right.toFixed(1)}°`;
  $("bufferInfo").textContent = `${buffer.length} / ${model.timeSteps}`;
  $("fps").textContent = fpsSmooth.toFixed(1);
  if (pred == null) {
    $("riskText").textContent = "–";
    $("riskFill").style.width = "0";
    setStatus("idle", left == null ? "ไม่พบผู้ใช้งาน" : "กำลังเก็บข้อมูล...");
    return;
  }
  const danger = pred > threshold;
  $("riskText").textContent = `${(pred * 100).toFixed(1)}%`;
  $("riskFill").style.width = `${pred * 100}%`;
  $("riskFill").style.background = danger ? "#ef4444" : pred > threshold * 0.7 ? "#f59e0b" : "#22c55e";
  setStatus(danger ? "danger" : "normal", danger ? "FALL DETECTED" : "NORMAL");
}

function loop() {
  if (!running) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const dt = now - lastFrameTs;
    lastFrameTs = now;
    if (dt > 0) fpsSmooth = fpsSmooth ? fpsSmooth * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;

    const result = landmarker.detectForVideo(video, now);
    const points = extractPoints(result);
    draw(result, points);

    if (isValidPose(points)) {
      const { left, right, features } = frameFeatures(points, model.numFeatures);
      buffer.push(features);
      if (buffer.length > model.timeSteps) buffer.shift();
      const pred = buffer.length === model.timeSteps ? model.predict(buffer) : null;
      updatePanel(pred, left, right);
    } else {
      updatePanel(null, null, null);
    }
  }
  requestAnimationFrame(loop);
}

$("btnCamera").addEventListener("click", startCamera);
$("btnStop").addEventListener("click", stop);
$("fileInput").addEventListener("change", (e) => e.target.files[0] && startFile(e.target.files[0]));
$("thresholdInput").addEventListener("input", (e) => {
  threshold = parseFloat(e.target.value);
  $("thresholdValue").textContent = threshold.toFixed(2);
  $("threshold").style.left = `${threshold * 100}%`;
});

init();
