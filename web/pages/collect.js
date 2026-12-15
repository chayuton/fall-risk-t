// เมนู 1: เก็บข้อมูลการเคลื่อนไหว (collect_data.py)
import { CONFIG, SESSION_HEADER } from "../lib/config.js";
import { toCSV } from "../lib/csv.js";
import { extractPoints, isValidPose, angle3d, relativeFeatures, jointAngles } from "../lib/features.js";
import { detect, getLandmarker } from "../lib/pose.js";
import { files } from "../lib/store.js";
import { h, logger, stampCompact, stampRow, nextFrame } from "../lib/util.js";
import { Viewer, cameraSettings, jointAnglePanel } from "../lib/viewer.js";
import { cameraSupportProblem } from "../lib/camera.js";
import { setInputFiles, takeHandoff } from "../lib/samples.js";

const FALL_WORDS = ["fall", "slip", "trip", "collapse"];
const VIDEO_STEP = 1 / 30; // ประมวลผลวิดีโอทีละเฟรม (30 fps)

function sensitivityControls() {
  const mk = (label, def) => {
    const input = h("input", { type: "range", min: "0.1", max: "0.9", step: "0.05", value: String(def) });
    const out = h("span", { class: "num" }, def.toFixed(2));
    input.addEventListener("input", () => (out.textContent = Number(input.value).toFixed(2)));
    return { el: h("label", { class: "slider" }, label, input, out), get value() { return Number(input.value); } };
  };
  const det = mk("Detection", CONFIG.MIN_DETECTION_CONFIDENCE);
  const pres = mk("Presence", CONFIG.MIN_PRESENCE_CONFIDENCE);
  const track = mk("Tracking", CONFIG.MIN_TRACKING_CONFIDENCE);
  return {
    el: h("details", { class: "box" },
      h("summary", {}, "ปรับความไวในการตรวจจับของ MediaPipe (ค่าเริ่มต้น 0.5)"),
      h("p", { class: "muted" }, "ค่าต่ำ (0.2-0.4) ตรวจจับง่ายขึ้น เหมาะกับแสงน้อยหรืออยู่ไกลกล้อง แต่อาจจับคนพื้นหลังผิด · ค่าสูง (0.6-0.8) เข้มงวดขึ้น ต้องเห็นร่างกายชัดเจน"),
      det.el, pres.el, track.el),
    get value() { return { det: det.value, pres: pres.value, track: track.value }; },
  };
}

// สร้างแถวข้อมูล 1 เฟรม (เหมือน collect_data.py)
function makeRow(points, subjectId, source, label) {
  const left = angle3d(points.world[11], points.world[23], points.world[25]);
  const right = angle3d(points.world[12], points.world[24], points.world[26]);
  return {
    left, right,
    row: [stampRow(), subjectId, source, label, left / 180, right / 180, ...relativeFeatures(points.norm, 3)],
  };
}

async function saveSession(name, rows, log) {
  if (!rows.length) {
    log("[WARNING] ไม่มีข้อมูลการเคลื่อนไหวที่ถูกบันทึกในเซสชันนี้", "warn");
    return;
  }
  await files.put("raw", name, toCSV(SESSION_HEADER, rows));
  log(`[OK] บันทึก ${rows.length} เฟรมลง data/raw/${name}`, "ok");
}

// ประมวลผลวิดีโอทีละเฟรมด้วยการเลื่อนเวลา
async function processVideo(viewer, landmarker, { onFrame, shouldStop, isPaused }) {
  const v = viewer.video;
  v.pause();
  const duration = v.duration;
  const total = Math.max(1, Math.floor(duration / VIDEO_STEP));
  let idx = 0;
  for (let t = 0; t < duration && !shouldStop(); t += VIDEO_STEP) {
    while (isPaused() && !shouldStop()) await nextFrame();
    await new Promise((res) => {
      v.onseeked = res;
      v.currentTime = t;
    });
    idx++;
    const points = extractPoints(detect(landmarker, v));
    onFrame(points, idx, total);
    if (idx % 3 === 0) await nextFrame();
  }
}

export function render(root) {
  const viewer = new Viewer();
  const anglePanel = jointAnglePanel();
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const subject = h("input", { type: "text", placeholder: "เช่น Subject_01", pattern: "[A-Za-z0-9_-]+" });
  const sourceSel = h("select", {},
    h("option", { value: "webcam" }, "[1] กล้อง Webcam"),
    h("option", { value: "file" }, "[2] ไฟล์วิดีโอ"),
    h("option", { value: "bulk" }, "[3] หลายไฟล์วิดีโอ (Bulk)"));
  const cam = cameraSettings(viewer);
  const sens = sensitivityControls();
  const fileInput = h("input", { type: "file", accept: "video/*" });
  const bulkInput = h("input", { type: "file", accept: "video/*,.mp4,.avi,.mov,.mkv,.webm", multiple: true });
  const labelSel = h("select", {}, h("option", { value: "0" }, "0 = ท่าปกติ"), h("option", { value: "1" }, "1 = ท่าล้ม/เสียการทรงตัว"));
  const labelModeSel = h("select", {},
    h("option", { value: "same" }, "[1] ใช้ Label เดียวกันทุกไฟล์"),
    h("option", { value: "auto" }, "[2] วิเคราะห์จากชื่อไฟล์ (fall/slip/trip/collapse = 1)"));
  const btnStart = h("button", {}, "เริ่ม");
  const btnStop = h("button", { class: "secondary", disabled: true }, "บันทึกและหยุด (Q)");
  const modeBtns = {
    NORMAL: h("button", { class: "ok" }, "บันทึกท่าปกติ (N)"),
    FALL: h("button", { class: "warn" }, "บันทึกท่าล้ม (F)"),
    PAUSED: h("button", { class: "secondary" }, "หยุดชั่วคราว (P / Space)"),
  };
  const webcamKeys = h("div", { class: "row", hidden: true }, Object.values(modeBtns));
  const pauseBtn = h("button", { class: "secondary", hidden: true }, "หยุด/เล่นต่อ (P / Space)");
  const counter = h("span", { class: "muted" });

  const optWebcam = h("div", {}, cam.el);
  const optFile = h("div", { hidden: true, class: "row" }, h("label", {}, "ไฟล์ ", fileInput), h("label", {}, "Label ", labelSel));
  const optBulk = h("div", { hidden: true },
    h("div", { class: "row" }, h("label", {}, "ไฟล์วิดีโอ ", bulkInput), h("label", {}, "วิธีกำหนด Label ", labelModeSel)),
    h("div", { class: "row", id: "bulkLabel" }, h("label", {}, "Label สำหรับทุกไฟล์ ", labelSel.cloneNode(true))));
  const bulkLabelSel = optBulk.querySelector("#bulkLabel select");
  labelModeSel.addEventListener("change", () => (optBulk.querySelector("#bulkLabel").hidden = labelModeSel.value !== "same"));
  sourceSel.addEventListener("change", () => {
    optWebcam.hidden = sourceSel.value !== "webcam";
    optFile.hidden = sourceSel.value !== "file";
    optBulk.hidden = sourceSel.value !== "bulk";
  });

  let state = null; // { stop, mode, paused, rows }

  function setMode(m) {
    if (!state) return;
    state.mode = m;
    Object.entries(modeBtns).forEach(([k, b]) => b.classList.toggle("active", k === m));
  }
  Object.entries(modeBtns).forEach(([k, b]) => b.addEventListener("click", () => setMode(k)));
  pauseBtn.addEventListener("click", () => state && (state.paused = !state.paused));

  function onKey(e) {
    if (!state || e.target.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    if (state.kind === "webcam") {
      if (k === "n" || k === "ช") setMode("NORMAL");
      else if (k === "f" || k === "ด") setMode("FALL");
      else if (k === "p" || k === "ย" || k === " ") setMode("PAUSED");
    } else if (k === "p" || k === "ย" || k === " ") state.paused = !state.paused;
    if (k === "q" || k === "ๆ" || k === "escape") state.stop = true;
    if ([" "].includes(k)) e.preventDefault();
  }
  document.addEventListener("keydown", onKey);
  btnStop.addEventListener("click", () => state && (state.stop = true));

  function finish() {
    state = null;
    cam.showInfo(null);
    viewer.close();
    btnStart.disabled = false;
    btnStop.disabled = true;
    webcamKeys.hidden = true;
    pauseBtn.hidden = true;
    counter.textContent = "";
  }

  btnStart.addEventListener("click", async () => {
    const subjectId = subject.value.trim();
    if (!subjectId) return log("Subject ID ห้ามว่างเปล่า", "err");
    if (!/^[a-zA-Z0-9_-]+$/.test(subjectId)) return log("Subject ID ใช้ได้เฉพาะภาษาอังกฤษ ตัวเลข _ และ - เท่านั้น", "err");
    const kind = sourceSel.value;
    if (kind === "file" && !fileInput.files[0]) return log("กรุณาเลือกไฟล์วิดีโอ", "err");
    if (kind === "bulk" && !bulkInput.files.length) return log("กรุณาเลือกไฟล์วิดีโออย่างน้อย 1 ไฟล์", "err");

    btnStart.disabled = true;
    log("กำลังโหลด MediaPipe Pose...");
    let landmarker;
    try {
      landmarker = await getLandmarker(sens.value);
      log("โหลด MediaPipe Pose สำเร็จ");
    } catch (e) {
      log(`[ERROR] โหลด MediaPipe ไม่สำเร็จ: ${e.message ?? e}`, "err");
      btnStart.disabled = false;
      return;
    }
    state = { kind, stop: false, mode: "PAUSED", paused: false, rows: [] };
    btnStop.disabled = false;

    try {
      if (kind === "webcam") await runWebcam(subjectId, landmarker);
      else if (kind === "file") await runFile(subjectId, landmarker, fileInput.files[0], Number(labelSel.value), false);
      else await runBulk(subjectId, landmarker);
    } catch (e) {
      log(`[ERROR] ${e.message ?? e}`, "err");
    }
    finish();
  });

  async function runWebcam(subjectId, landmarker) {
    const c = cam.value;
    log("กำลังเชื่อมต่อกล้อง...");
    try {
      const info = await viewer.openCamera(c);
      cam.refresh();
      cam.showInfo(info);
      log(`เชื่อมต่อ ${info.label} (${info.width}x${info.height})`);
    } catch (e) {
      throw new Error(e.friendly || e.message);
    }
    webcamKeys.hidden = false;
    setMode("PAUSED");
    log("กด N = ท่าปกติ (0), F = ท่าล้ม (1), P/Space = หยุดชั่วคราว, Q/ESC = บันทึกและจบ");
    const fileName = `session_${subjectId}_${stampCompact()}.csv`;
    let lastTime = -1;
    while (!state.stop) {
      await nextFrame();
      if (!viewer.ready || viewer.video.currentTime === lastTime) continue;
      lastTime = viewer.video.currentTime;
      const points = extractPoints(detect(landmarker, viewer.video));
      const valid = isValidPose(points);
      let angles = null;
      let status = "PAUSED (Press N or F to Start)";
      let color = "#ff3b30";
      if (state.mode !== "PAUSED") {
        const label = state.mode === "NORMAL" ? 0 : 1;
        status = `Recording: ${state.mode} (${label}) | Subject: ${subjectId}`;
        color = label === 0 ? "#22c55e" : "#ffa500";
        if (valid) state.rows.push(makeRow(points, subjectId, "webcam", label).row);
      }
      if (valid) {
        const a = makeRow(points, subjectId, "webcam", 0);
        angles = { left: a.left, right: a.right };
      }
      const joints = points ? jointAngles(points) : null;
      anglePanel.update(joints);
      viewer.draw(points, { status, statusColor: color, angles, joints });
      counter.textContent = `บันทึกแล้ว ${state.rows.length} เฟรม`;
    }
    await saveSession(fileName, state.rows, log);
  }

  async function runFile(subjectId, landmarker, file, label, bulk) {
    await viewer.openFile(file, { autoplay: false });
    pauseBtn.hidden = false;
    const base = file.name.replace(/\.[^.]+$/, "");
    const fileName = bulk ? `session_${subjectId}_${base}_${stampCompact()}.csv` : `session_${subjectId}_${stampCompact()}.csv`;
    const rows = [];
    log(`กำลังประมวลผล '${file.name}' ด้วย Label: ${label}`);
    await processVideo(viewer, landmarker, {
      shouldStop: () => state.stop,
      isPaused: () => state.paused,
      onFrame: (points, idx, total) => {
        const valid = isValidPose(points);
        let angles = null;
        if (valid) {
          const r = makeRow(points, subjectId, file.name, label);
          rows.push(r.row);
          angles = { left: r.left, right: r.right };
        }
        const joints = points ? jointAngles(points) : null;
        anglePanel.update(joints);
        viewer.draw(points, { status: `Video: ${idx}/${total} | Auto-Label: ${label}`, statusColor: "#22c55e", angles, joints });
        counter.textContent = `เฟรม ${idx}/${total} · บันทึก ${rows.length}`;
      },
    });
    if (bulk && !rows.length) log(`[WARNING] ไม่สามารถตรวจจับโครงร่างได้เลยในไฟล์ '${file.name}'`, "warn");
    else await saveSession(fileName, rows, log);
  }

  async function runBulk(subjectId, landmarker) {
    const list = [...bulkInput.files];
    log(`พบไฟล์วิดีโอ ${list.length} ไฟล์ เริ่มประมวลผล...`);
    for (const [i, f] of list.entries()) {
      if (state.stop) break;
      let label;
      if (labelModeSel.value === "same") label = Number(bulkLabelSel.value);
      else {
        label = FALL_WORDS.some((w) => f.name.toLowerCase().includes(w)) ? 1 : 0;
        log(`   ตรวจชื่อไฟล์ -> ป้ายกำกับอัตโนมัติ: ${label ? "FALL (1)" : "NORMAL (0)"}`);
      }
      log(`[${i + 1}/${list.length}] '${f.name}'`);
      try {
        await runFile(subjectId, landmarker, f, label, true);
      } catch (e) {
        log(`[ERROR] ${e.message}, ข้าม...`, "err");
      }
    }
  }

  getLandmarker().catch(() => {}); // โหลด MediaPipe ล่วงหน้า
  const camProblem = cameraSupportProblem();
  root.append(
    h("h2", {}, "1. เก็บข้อมูลการเคลื่อนไหว (Data Acquisition)"),
    camProblem ? h("div", { class: "note error" }, camProblem) : "",
    h("div", { class: "box" },
      h("div", { class: "row" }, h("label", {}, "Subject ID ", subject), h("label", {}, "แหล่งข้อมูล ", sourceSel)),
      optWebcam, optFile, optBulk, sens.el,
      h("div", { class: "row" }, btnStart, btnStop, counter)),
    webcamKeys, pauseBtn,
    viewer.el,
    h("div", { class: "box" }, h("strong", {}, "มุมข้อต่อ (องศา)"), anglePanel.el,
      h("div", { class: "muted" }, "แสดงผลเท่านั้น ไม่ได้บันทึกมุมเข่าและไหล่ลง CSV · เข่ายืดตรงใกล้ 180° · ไหล่ = มุมระหว่างแขนท่อนบนกับลำตัว แขนแนบลำตัวใกล้ 0°")),
    logEl,
  );

  // วิดีโอตัวอย่างที่ส่งมาจากหน้า "ติดตั้งข้อมูลทดสอบ": ตั้งค่าเหมือนผู้ใช้เลือกโหมด Bulk เอง
  const sample = takeHandoff("collect");
  if (sample?.videos?.length) {
    subject.value = sample.subjectId;
    sourceSel.value = "bulk";
    sourceSel.dispatchEvent(new Event("change"));
    setInputFiles(bulkInput, sample.videos);
    labelModeSel.value = "auto";
    labelModeSel.dispatchEvent(new Event("change"));
    log(`เตรียมวิดีโอตัวอย่าง ${sample.videos.length} คลิปจาก GMDCSA-24 ไว้แล้ว: ${sample.videos.map((f) => f.name).join(", ")}`, "ok");
    log("กด \"เริ่ม\" เพื่อสกัดท่าทาง คลิปที่ชื่อมี Fall จะได้ Label 1 ทั้งคลิป คลิปอื่นได้ 0");
  }

  return () => {
    if (state) state.stop = true;
    document.removeEventListener("keydown", onKey);
    viewer.close();
  };
}
