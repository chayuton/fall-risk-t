// เมนู 8: ตรวจสอบสัดส่วนชุดข้อมูล (check_balance.py)
import { countLabels } from "../lib/dataops.js";
import { h, logger } from "../lib/util.js";
import { loadSessions } from "./common.js";

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const out = h("div");
  const btn = h("button", {}, "ตรวจสอบ");
  btn.addEventListener("click", async () => {
    out.replaceChildren();
    logEl.replaceChildren();
    const sessions = (await loadSessions("clean", log)).filter((s) => s.table.length && s.table.cols.label);
    if (!sessions.length) return log("[WARNING] ไม่พบไฟล์ข้อมูลใน data/clean", "warn");
    let tn = 0;
    let tf = 0;
    const rows = sessions.map((s) => {
      const c = countLabels(s.table);
      tn += c.normal;
      tf += c.fall;
      return [s.name, c.normal, c.fall, s.table.length];
    });
    const total = tn + tf;
    const pn = total ? (tn / total) * 100 : 0;
    const pf = total ? (tf / total) * 100 : 0;
    out.append(h("table", { class: "grid" },
      h("thead", {}, h("tr", {}, ["ชื่อไฟล์", "ปกติ (0)", "ล้ม (1)", "รวม"].map((x) => h("th", {}, x)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, r[0]), r.slice(1).map((v) => h("td", { class: "num" }, v))))),
      h("tfoot", {},
        h("tr", {}, h("th", {}, "สรุปรวมทั้งหมด"), h("th", { class: "num" }, tn), h("th", { class: "num" }, tf), h("th", { class: "num" }, total)),
        h("tr", {}, h("th", {}, "ร้อยละ"), h("th", { class: "num" }, `${pn.toFixed(2)}%`), h("th", { class: "num" }, `${pf.toFixed(2)}%`), h("th", { class: "num" }, "100.00%")))));
    if (!tn || !tf) log("🚨 ข้อมูลไม่สมดุลอย่างรุนแรง (ขาดคลาสใดคลาสหนึ่ง) แนะนำให้บันทึกข้อมูลคลาสที่ขาด หรือใช้เมนู 7", "err");
    else {
      const ratio = Math.min(tn, tf) / Math.max(tn, tf);
      if (ratio >= 0.85) log("✅ ชุดข้อมูลมีความสมดุลดีแล้ว (ต่างกันน้อยกว่า 15%)", "ok");
      else log(`⚠️ ชุดข้อมูลยังไม่สมดุล คลาสที่ควรเพิ่มคือ ${tn > tf ? "ล้ม (Fall - Label 1)" : "ปกติ (Normal - Label 0)"} ใช้เมนู 7 เพื่อสร้างข้อมูลจำลองได้`, "warn");
    }
  });
  root.append(h("h2", {}, "8. ตรวจสอบสัดส่วนชุดข้อมูล (Check Dataset Balance)"), btn, out, logEl);
}
