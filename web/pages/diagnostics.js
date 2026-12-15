// เมนู 5: ตรวจสอบสถานะระบบ (check_diagnostics ใน main.py)
import { loadActiveModel } from "../lib/model.js";
import { getLandmarker, loadedFrom } from "../lib/pose.js";
import { files } from "../lib/store.js";
import { h } from "../lib/util.js";
import { cameraSupportProblem, permissionState } from "../lib/camera.js";
import { Viewer, cameraSettings, listCameras } from "../lib/viewer.js";
import { installedSamples } from "../lib/samples.js";

export function render(root) {
  const list = h("ol", { class: "diag" });
  const add = (title, status, detail) => list.append(h("li", {}, h("strong", {}, title), " ", h("span", { class: `tag ${status}` }, status.toUpperCase()), h("div", { class: "muted" }, detail)));

  (async () => {
    try {
      const { model, source, updated } = await loadActiveModel();
      add("AI Model", "ok", source === "trained"
        ? `โมเดลที่เทรนในเว็บ (${model.numFeatures} ฟีเจอร์, บันทึกเมื่อ ${new Date(updated).toLocaleString("th-TH")})`
        : `fall_model.keras ที่มากับเว็บ (${model.numFeatures} ฟีเจอร์)${model.numFeatures !== 20 ? " - ไม่ตรงกับข้อมูลปัจจุบัน (20 ฟีเจอร์) ควรเทรนใหม่" : ""}`);
    } catch (e) {
      add("AI Model", "missing", `โหลดไม่ได้: ${e.message}`);
    }
    try {
      await getLandmarker();
      add("MediaPipe Pose Task", "ok", `โหลดจาก ${loadedFrom}`);
    } catch (e) {
      add("MediaPipe Pose Task", "missing", `โหลดไม่ได้: ${e.message ?? e}`);
    }
    const count = async (folder) => (await files.list(folder)).filter((f) => /^session_.*\.csv$/i.test(f.name)).length;
    const raw = await count("raw");
    add("Raw Data (data/raw)", raw ? "ok" : "info", `พบไฟล์เซสชันดิบ ${raw} ไฟล์`);
    const clean = await count("clean");
    add("Clean Data (data/clean)", clean ? "ok" : "info", clean ? `พบไฟล์เซสชันสะอาด ${clean} ไฟล์` : "ยังไม่มีการทำความสะอาดข้อมูล (ใช้เมนู 6)");
    const samples = await installedSamples();
    add("ข้อมูลทดสอบ (GMDCSA-24)", "info", samples.raw.length
      ? `ติดตั้งแล้ว: data/raw ${samples.raw.length} ไฟล์ · data/clean ${samples.clean.length} ไฟล์`
      : "ยังไม่ได้ติดตั้ง (ใช้หน้า ติดตั้งข้อมูลทดสอบ)");
    const problem = cameraSupportProblem();
    const perm = await permissionState();
    const cams = await listCameras();
    const permText = { granted: "อนุญาตแล้ว", denied: "ถูกปฏิเสธ (เปิดสิทธิ์ที่แถบที่อยู่ของเบราว์เซอร์)", prompt: "ยังไม่ได้ขอสิทธิ์", unknown: "ไม่ทราบ" }[perm];
    add("กล้อง", problem || perm === "denied" || (perm === "granted" && !cams.length) ? "missing" : "ok",
      problem || `พบกล้อง ${cams.length} ตัว · สิทธิ์ใช้กล้อง: ${permText}`);
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      add("พื้นที่เก็บข้อมูลในเบราว์เซอร์", "info", `ใช้ไป ${(est.usage / 1048576).toFixed(1)} MB จาก ${(est.quota / 1048576).toFixed(0)} MB`);
    }
  })();

  const viewer = new Viewer();
  const cam = cameraSettings(viewer);
  const result = h("div", { class: "muted" });
  const btnTest = h("button", {}, "ทดสอบกล้อง");
  const btnStop = h("button", { class: "secondary" }, "ปิดกล้อง");
  btnTest.addEventListener("click", async () => {
    result.textContent = "กำลังเปิดกล้อง...";
    try {
      const info = await viewer.openCamera(cam.value);
      cam.refresh();
      cam.showInfo(info);
      result.textContent = `✅ เปิดกล้องสำเร็จ: ${info.label} (${info.width}x${info.height})`;
    } catch (e) {
      result.textContent = `❌ ${e.friendly || e.message}`;
    }
  });
  btnStop.addEventListener("click", () => { viewer.close(); cam.showInfo(null); result.textContent = ""; });

  root.append(h("h2", {}, "5. ตรวจสอบสถานะระบบ (Metadata Diagnostics)"), list,
    h("h3", {}, "ทดสอบกล้อง"),
    h("div", { class: "box" }, cam.el, h("div", { class: "row" }, btnTest, btnStop), result),
    h("div", { style: "max-width:640px" }, viewer.el));
  return () => viewer.close();
}
