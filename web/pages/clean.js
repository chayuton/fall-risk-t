// เมนู 6: ทำความสะอาดและปรับปรุงข้อมูลดิบ (normalize_data.py)
import { cleanSession } from "../lib/dataops.js";
import { tableToCSV } from "../lib/csv.js";
import { files } from "../lib/store.js";
import { h, logger } from "../lib/util.js";
import { loadSessions } from "./common.js";

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const btn = h("button", {}, "เริ่มทำความสะอาดข้อมูล");
  btn.addEventListener("click", async () => {
    logEl.replaceChildren();
    const sessions = await loadSessions("raw", log);
    if (!sessions.length) return log("[WARNING] ไม่พบไฟล์ข้อมูลเซสชันใน data/raw", "warn");
    log(`พบไฟล์ข้อมูลดิบทั้งหมด ${sessions.length} ไฟล์ กำลังเริ่มประมวลผล...`);
    let ok = 0;
    let flaggedTotal = 0;
    for (const s of sessions) {
      try {
        const r = cleanSession(s.table);
        if (!r.ok) { log(`[WARNING] '${s.name}': ${r.message}`, "warn"); continue; }
        if (r.flagged > 0) log(`[CLEANED] '${s.name}' ปรับปรุงพิกัดที่หลุดไป ${r.flagged}/${s.table.length} เฟรม`, "ok");
        await files.put("clean", s.name, tableToCSV(r.table));
        ok++;
        flaggedTotal += r.flagged;
      } catch (e) {
        log(`[ERROR] '${s.name}': ${e.message}`, "err");
      }
    }
    log(`เสร็จสิ้น! ทำความสะอาดสำเร็จ ${ok}/${sessions.length} ไฟล์ · ปรับปรุงสะโพกสลับ ${flaggedTotal} เฟรม · บันทึกไปที่ data/clean`, "ok");
  });
  root.append(
    h("h2", {}, "6. ทำความสะอาดและปรับปรุงข้อมูลดิบ (Clean & Normalize Data)"),
    h("p", { class: "muted" }, "ตรวจหาเฟรมที่ MediaPipe จับสลับไปที่คนอื่น (สะโพกกระโดดผิดปกติ) แล้วเติมค่าด้วย linear interpolation และคำนวณมุมใหม่"),
    btn, logEl,
  );
}
