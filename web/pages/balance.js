// เมนู 7: ปรับสมดุลข้อมูลฝึกสอน (balance_dataset.py)
import { augmentSession, balancePlan, countLabels } from "../lib/dataops.js";
import { tableToCSV } from "../lib/csv.js";
import { files } from "../lib/store.js";
import { h, logger, nextFrame } from "../lib/util.js";
import { loadSessions } from "./common.js";

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const btn = h("button", {}, "เริ่มปรับสมดุล");
  btn.addEventListener("click", async () => {
    logEl.replaceChildren();
    const cleanAll = await files.list("clean");
    if (!cleanAll.length) return log("[ERROR] ไม่พบข้อมูลสะอาด กรุณาทำความสะอาดข้อมูลดิบก่อน (เมนู 6)", "err");
    const oldAug = cleanAll.filter((f) => f.name.includes("_aug_"));
    if (oldAug.length) {
      log(`ตรวจพบไฟล์สมดุลเก่า ${oldAug.length} ไฟล์ กำลังลบ...`);
      for (const f of oldAug) await files.remove("clean", f.name);
    }
    const sessions = (await loadSessions("clean", log)).filter((s) => s.table.length && s.table.cols.label);
    if (!sessions.length) return log("[WARNING] ไม่พบไฟล์ข้อมูลสะอาด", "warn");
    const plan = balancePlan(sessions);
    log(`สัดส่วนปัจจุบัน: ปกติ (0) ${plan.normalFrames} เฟรม · ล้ม (1) ${plan.fallFrames} เฟรม`);
    if (!plan.normalFrames && !plan.fallFrames) return log("[ERROR] ไม่มีข้อมูลในระบบเลย", "err");
    const minorityName = plan.minorityClass === 1 ? "ล้ม (Fall - Label 1)" : "ปกติ (Normal - Label 0)";
    log(`อัตราส่วนความสมดุล: ${(plan.ratio * 100).toFixed(2)}%`);
    if (plan.ratio >= 0.85) return log("[OK] ชุดข้อมูลสมดุลดีอยู่แล้ว (ต่างกันไม่เกิน 15%) ไม่ต้องสร้างข้อมูลจำลองเพิ่ม", "ok");
    if (!plan.targets.length) return log(`[WARNING] ไม่พบเซสชันต้นแบบของคลาส ${minorityName}`, "warn");
    log(`กำลังสร้างข้อมูลจำลองสำหรับคลาส ${minorityName} เป้าหมาย ~${plan.neededFrames} เฟรม...`);
    let gFiles = 0;
    let gFrames = 0;
    while (gFrames < plan.neededFrames) {
      const s = plan.targets[Math.floor(Math.random() * plan.targets.length)];
      const aug = augmentSession(s.table);
      gFiles++;
      const name = `${s.name.replace(/\.csv$/i, "")}_aug_${gFiles}.csv`;
      await files.put("clean", name, tableToCSV(aug));
      const c = countLabels(aug);
      gFrames += plan.minorityClass === 1 ? c.fall : c.normal;
      if (gFiles % 5 === 0) await nextFrame();
    }
    log(`ปรับสมดุลเสร็จสิ้น! สร้างไฟล์จำลอง ${gFiles} ไฟล์ เพิ่มเฟรมคลาส ${minorityName} ${gFrames} เฟรม`, "ok");
  });
  root.append(
    h("h2", {}, "7. ปรับสมดุลข้อมูลฝึกสอน (Balance Training Dataset)"),
    h("p", { class: "muted" }, "สร้างข้อมูลจำลอง (เพิ่ม noise และย่อ/ขยายโครงร่าง) ให้คลาสที่มีน้อยจนได้ ~90% ของคลาสที่มีมาก บันทึกเป็นไฟล์ *_aug_*.csv ใน data/clean"),
    btn, logEl,
  );
}
