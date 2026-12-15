// เมนู 4: ตรวจจับความเสี่ยงแบบเรียลไทม์ (live_inference.py)
import { CONFIG, LIVE_HEADER } from "../lib/config.js";
import { parseCSV, toCSV } from "../lib/csv.js";
import { extractPoints, isValidPose, frameFeatures, relativeFeatures } from "../lib/features.js";
import { loadActiveModel, modelNote } from "../lib/model.js";
import { detect, getLandmarker } from "../lib/pose.js";
import { files } from "../lib/store.js";
import { h, download, nextFrame } from "../lib/util.js";
import { Viewer, cameraSettings } from "../lib/viewer.js";
import { cameraSupportProblem } from "../lib/camera.js";
import { setInputFiles, takeHandoff } from "../lib/samples.js";

const LIVE_FILE = "live_collected_data.csv";

// เสียงเตือนด้วย Web Audio
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = 880;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.6);
    o.onended = () => ctx.close();
  } catch { /* ไม่มีเสียงก็ไม่เป็นไร */ }
}

export function render(root) {
  const viewer = new Viewer();
  const cam = cameraSettings(viewer);
  const tester = h("input", { type: "text", value: "Subject_01" });
  const fileInput = h("input", { type: "file", accept: "video/*" });
  const btnCam = h("button", {}, "เปิดกล้อง");
  const btnStop = h("button", { class: "secondary", disabled: true }, "หยุด (Q)");
  const recordChk = h("input", { type: "checkbox", checked: true });
  const soundChk = h("input", { type: "checkbox", checked: true });
  const notifyChk = h("input", { type: "checkbox" });
  const thresholdInput = h("input", { type: "range", min: "0.1", max: "0.95", step: "0.05", value: String(CONFIG.FALL_THRESHOLD) });
  const thresholdOut = h("span", { class: "num" }, CONFIG.FALL_THRESHOLD.toFixed(2));
  const status = h("div", { class: "status idle" }, "พร้อม");
  const riskFill = h("div", { class: "fill" });
  const thrMark = h("div", { class: "thr", style: `left:${CONFIG.FALL_THRESHOLD * 100}%` });
  const riskText = h("strong", {}, "–");
  const info = {
    model: h("dd", {}, "กำลังโหลด..."), left: h("dd", {}, "–"), right: h("dd", {}, "–"),
    buffer: h("dd", {}, "–"), fps: h("dd", {}, "–"), rows: h("dd", {}, "0"), alerts: h("dd", {}, "0"),
  };
  const note = h("div", { class: "note", hidden: true });
  const errorBox = h("div", { class: "note error", hidden: true });
  const camProblem = cameraSupportProblem();
  const btnDownload = h("button", { class: "secondary" }, "ดาวน์โหลด live_collected_data.csv");
  const btnClear = h("button", { class: "secondary" }, "ล้างข้อมูล live");

  let model = null;
  let running = false;
  let stopFlag = false;
  let threshold = CONFIG.FALL_THRESHOLD;
  const pending = [];
  let lastAlert = 0;
  let alertCount = 0;

  thresholdInput.addEventListener("input", () => {
    threshold = Number(thresholdInput.value);
    thresholdOut.textContent = threshold.toFixed(2);
    thrMark.style.left = `${threshold * 100}%`;
  });
  notifyChk.addEventListener("change", async () => {
    if (notifyChk.checked && "Notification" in window && Notification.permission !== "granted") {
      const p = await Notification.requestPermission();
      if (p !== "granted") notifyChk.checked = false;
    }
  });

  async function flush() {
    if (!pending.length) return;
    const existing = await files.get("live", LIVE_FILE);
    const prev = existing ? parseCSV(existing.text).rows : [];
    const rows = prev.concat(pending.splice(0));
    await files.put("live", LIVE_FILE, toCSV(LIVE_HEADER, rows));
    info.rows.textContent = String(rows.length);
  }

  btnDownload.addEventListener("click", async () => {
    await flush();
    const f = await files.get("live", LIVE_FILE);
    if (!f) return alert("ยังไม่มีข้อมูล");
    download(LIVE_FILE, f.text);
  });
  btnClear.addEventListener("click", async () => {
    if (!confirm("ลบข้อมูล live ที่บันทึกไว้ทั้งหมด?")) return;
    pending.length = 0;
    await files.remove("live", LIVE_FILE);
    info.rows.textContent = "0";
  });

  function setStatus(kind, text) {
    status.className = `status ${kind}`;
    status.textContent = text;
  }

  function alertFall(pred) {
    const now = Date.now();
    if (now - lastAlert < CONFIG.ALERT_COOLDOWN_SECONDS * 1000) return;
    lastAlert = now;
    alertCount++;
    info.alerts.textContent = String(alertCount);
    if (soundChk.checked) beep();
    if (notifyChk.checked && "Notification" in window && Notification.permission === "granted") {
      new Notification("ตรวจพบความเสี่ยงการล้ม", { body: `ผู้ทดสอบ: ${tester.value} · ความเสี่ยง ${(pred * 100).toFixed(0)}%` });
    }
  }

  async function run(open) {
    if (!model) return;
    let landmarker;
    btnCam.disabled = true;
    setStatus("idle", "กำลังเปิดกล้องและโหลดโมเดล...");
    try {
      // ขอสิทธิ์กล้องพร้อมกับโหลดโมเดล ผู้ใช้จะเห็นหน้าต่างขออนุญาตทันที
      [landmarker] = await Promise.all([getLandmarker(), open()]);
    } catch (e) {
      viewer.close();
      setStatus("idle", "เริ่มไม่ได้");
      errorBox.hidden = false;
      errorBox.textContent = e.friendly || `เริ่มไม่ได้: ${e.message ?? e}`;
      btnCam.disabled = false;
      return;
    }
    errorBox.hidden = true;
    running = true;
    stopFlag = false;
    btnCam.disabled = true;
    btnStop.disabled = false;
    const buffer = [];
    let lastTime = -1;
    let lastTs = performance.now();
    let fps = 0;
    let frames = 0;
    while (!stopFlag) {
      await nextFrame();
      if (!viewer.ready || viewer.video.currentTime === lastTime) continue;
      lastTime = viewer.video.currentTime;
      const now = performance.now();
      fps = fps ? fps * 0.9 + (1000 / (now - lastTs)) * 0.1 : 1000 / (now - lastTs);
      lastTs = now;

      const points = extractPoints(detect(landmarker, viewer.video));
      let pred = 0;
      let statusText = "NORMAL";
      let color = "#22c55e";
      let angles = null;
      if (isValidPose(points)) {
        const { left, right, features } = frameFeatures(points, model.numFeatures);
        angles = { left, right };
        buffer.push(features);
        if (buffer.length > model.timeSteps) buffer.shift();
        if (buffer.length === model.timeSteps) {
          pred = model.predict(buffer);
          const label = pred > threshold ? 1 : 0;
          if (recordChk.checked) {
            pending.push([tester.value, label, left / 180, right / 180, ...relativeFeatures(points.norm, 3)]);
          }
          if (label) {
            statusText = "FALL DETECTED";
            color = "#ef4444";
            alertFall(pred);
          }
        }
        info.left.textContent = `${left.toFixed(1)}°`;
        info.right.textContent = `${right.toFixed(1)}°`;
      }
      viewer.draw(points, { bbox: true, bboxColor: color });
      info.buffer.textContent = `${buffer.length} / ${model.timeSteps}`;
      info.fps.textContent = fps.toFixed(1);
      riskFill.style.width = `${pred * 100}%`;
      riskFill.style.background = pred > threshold ? "#ef4444" : pred > threshold * 0.7 ? "#f59e0b" : "#22c55e";
      riskText.textContent = buffer.length === model.timeSteps ? `${(pred * 100).toFixed(1)}%` : "–";
      if (!points) setStatus("idle", "ไม่พบผู้ใช้งาน");
      else if (buffer.length < model.timeSteps) setStatus("idle", "กำลังเก็บข้อมูล...");
      else setStatus(statusText === "NORMAL" ? "normal" : "danger", statusText);
      if (++frames % 30 === 0) flush();
    }
    await flush();
    viewer.close();
    cam.showInfo(null);
    running = false;
    btnCam.disabled = false;
    btnStop.disabled = true;
    setStatus("idle", "หยุดแล้ว");
  }

  btnCam.addEventListener("click", () => {
    const c = cam.value;
    run(() => viewer.openCamera(c).then((info) => { cam.refresh(); cam.showInfo(info); }));
  });
  fileInput.addEventListener("change", () => {
    const f = fileInput.files[0];
    if (f) { stopFlag = true; setTimeout(() => run(() => viewer.openFile(f, { loop: true })), 50); }
  });
  btnStop.addEventListener("click", () => (stopFlag = true));
  function onKey(e) {
    if (e.target.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    if (running && (k === "q" || k === "ๆ" || k === "escape")) stopFlag = true;
    if (k === "n" || k === "ช") { tester.focus(); tester.select(); e.preventDefault(); }
  }
  document.addEventListener("keydown", onKey);

  getLandmarker().catch(() => {}); // โหลด MediaPipe ล่วงหน้า
  const modelReady = loadActiveModel().then(({ model: m, source }) => {
    model = m;
    info.model.textContent = `${source === "trained" ? "เทรนในเว็บ" : "fall_model.keras"} (${m.numFeatures} ฟีเจอร์)`;
    const n = modelNote(m);
    if (n) { note.hidden = false; note.textContent = n; }
  }).catch((e) => (info.model.textContent = `โหลดไม่สำเร็จ: ${e.message}`));
  files.get("live", LIVE_FILE).then((f) => f && (info.rows.textContent = String(parseCSV(f.text).rows.length)));

  // วิดีโอตัวอย่างจากหน้า "ติดตั้งข้อมูลทดสอบ": เล่นวนซ้ำแทนภาพจากกล้อง
  const sample = takeHandoff("live");
  if (sample?.video) {
    tester.value = sample.subjectId;
    setInputFiles(fileInput, [sample.video]);
    modelReady.then(() => fileInput.dispatchEvent(new Event("change")));
  }

  root.append(
    h("h2", {}, "4. ตรวจจับความเสี่ยงแบบเรียลไทม์ (Real-time Tracking)"),
    note,
    camProblem ? h("div", { class: "note error" }, camProblem) : "",
    errorBox,
    h("div", { class: "box" },
      h("div", { class: "row" }, h("label", {}, "ชื่อ/ID ผู้ทดสอบ (กด N เพื่อเปลี่ยน) ", tester)),
      cam.el,
      h("div", { class: "row" }, btnCam, h("label", { class: "file" }, "หรือเลือกไฟล์วิดีโอ ", fileInput), btnStop)),
    h("div", { class: "stage" },
      viewer.el,
      h("aside", { class: "panel" },
        status,
        h("div", { class: "metric" }, h("span", {}, "ความเสี่ยงล้ม"), h("div", { class: "bar" }, riskFill, thrMark), riskText),
        h("dl", {},
          h("dt", {}, "โมเดล"), info.model,
          h("dt", {}, "มุมสะโพกซ้าย"), info.left,
          h("dt", {}, "มุมสะโพกขวา"), info.right,
          h("dt", {}, "เฟรมในบัฟเฟอร์"), info.buffer,
          h("dt", {}, "FPS"), info.fps,
          h("dt", {}, "แถวที่บันทึก (live)"), info.rows,
          h("dt", {}, "จำนวนการแจ้งเตือน"), info.alerts),
        h("label", { class: "slider" }, "เกณฑ์แจ้งเตือน", thresholdInput, thresholdOut),
        h("label", { class: "check" }, recordChk, " บันทึกผลลง live_collected_data.csv"),
        h("label", { class: "check" }, soundChk, " เสียงเตือนเมื่อตรวจพบการล้ม"),
        h("label", { class: "check" }, notifyChk, ` แจ้งเตือนผ่านเบราว์เซอร์ (เว้นระยะ ${CONFIG.ALERT_COOLDOWN_SECONDS} วินาที)`),
        h("div", { class: "row" }, btnDownload, btnClear))),
  );

  return () => {
    stopFlag = true;
    document.removeEventListener("keydown", onKey);
    flush();
    viewer.close();
  };
}
