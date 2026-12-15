// เมนู 5: ตรวจสอบสถานะระบบ (check_diagnostics ใน main.py)
import { loadActiveModel } from "../lib/model.js";
import { getLandmarker, loadedFrom } from "../lib/pose.js";
import { files } from "../lib/store.js";
import { h } from "../lib/util.js";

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
    add("กล้อง", navigator.mediaDevices?.getUserMedia ? "ok" : "missing",
      window.isSecureContext ? "เบราว์เซอร์รองรับการใช้กล้อง" : "ต้องเปิดผ่าน HTTPS หรือ localhost จึงจะใช้กล้องได้");
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      add("พื้นที่เก็บข้อมูลในเบราว์เซอร์", "info", `ใช้ไป ${(est.usage / 1048576).toFixed(1)} MB จาก ${(est.quota / 1048576).toFixed(0)} MB`);
    }
  })();

  root.append(h("h2", {}, "5. ตรวจสอบสถานะระบบ (Metadata Diagnostics)"), list);
}
