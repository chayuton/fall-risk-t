// MediaPipe Pose Landmarker (รุ่น full เดียวกับ assets/pose_landmarker_full.task)
import { CONFIG } from "./config.js";

const MP_VERSION = "1.4.0";
const MP_CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
// ไฟล์ .task ถูกคัดลอกจาก assets/ ตอน build บน Vercel ถ้าไม่มีจะใช้ไฟล์ทางการของ Google แทน
export const POSE_MODEL_URLS = [
  "models/pose_landmarker_full.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
];

let visionPromise;
let filesetPromise;
let cached = null; // { key, landmarker }
let inflight = null; // { key, promise }
let lastTs = 0;
export let loadedFrom = null;

function vision() {
  visionPromise ??= import(`${MP_CDN}/vision_bundle.mjs`);
  return visionPromise;
}

async function fileset() {
  const { FilesetResolver } = await vision();
  filesetPromise ??= FilesetResolver.forVisionTasks(`${MP_CDN}/wasm`);
  return filesetPromise;
}

// คืน PoseLandmarker ตามค่าความไว (สร้างใหม่เมื่อค่าเปลี่ยน)
export async function getLandmarker({
  det = CONFIG.MIN_DETECTION_CONFIDENCE,
  pres = CONFIG.MIN_PRESENCE_CONFIDENCE,
  track = CONFIG.MIN_TRACKING_CONFIDENCE,
} = {}) {
  const key = `${det}|${pres}|${track}`;
  if (cached?.key === key) return cached.landmarker;
  if (inflight?.key === key) return inflight.promise;
  const promise = createLandmarker(key, det, pres, track);
  inflight = { key, promise };
  try {
    return await promise;
  } finally {
    if (inflight?.promise === promise) inflight = null;
  }
}

async function createLandmarker(key, det, pres, track) {
  const { PoseLandmarker } = await vision();
  const fs = await fileset();
  let lastErr;
  for (const url of POSE_MODEL_URLS) {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        const landmarker = await PoseLandmarker.createFromOptions(fs, {
          baseOptions: { modelAssetPath: url, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: det,
          minPosePresenceConfidence: pres,
          minTrackingConfidence: track,
        });
        cached?.landmarker.close?.();
        cached = { key, landmarker };
        loadedFrom = url;
        return landmarker;
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr;
}

// เรียก detectForVideo โดยรับประกันว่า timestamp เพิ่มขึ้นเสมอ
export function detect(landmarker, source) {
  const ts = Math.max(performance.now(), lastTs + 1);
  lastTs = ts;
  return landmarker.detectForVideo(source, ts);
}
