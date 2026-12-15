// เมนู 2: วิเคราะห์ข้อมูลสถิติฟีเจอร์ (analyze_features.py)
import { concatTables, featureStatistics } from "../lib/dataops.js";
import { toCSV } from "../lib/csv.js";
import { files } from "../lib/store.js";
import { h, logger, fmt, download } from "../lib/util.js";
import { loadSessions, pickTrainingFolder } from "./common.js";

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const out = h("div");
  const btn = h("button", {}, "เริ่มวิเคราะห์");

  btn.addEventListener("click", async () => {
    out.replaceChildren();
    logEl.replaceChildren();
    const { folder, label } = await pickTrainingFolder();
    const sessions = (await loadSessions(folder, log)).filter((s) => s.table.length);
    if (!sessions.length) {
      log(`[WARNING] ไม่พบไฟล์ข้อมูลเซสชันใน data/${folder} กรุณาเก็บข้อมูล (เมนู 1) หรือทำความสะอาดข้อมูล (เมนู 6) ก่อน`, "warn");
      return;
    }
    log(`พบไฟล์ข้อมูล${label} ${sessions.length} ไฟล์`);
    const t = concatTables(sessions.map((s) => s.table));
    log(`รวมข้อมูลทั้งหมด ${t.length} แถว`);
    if (!t.cols.label) return log("[ERROR] ไม่พบคอลัมน์ 'label'", "err");
    const { rows, labels } = featureStatistics(t);
    if (labels.length < 2) log(`[WARNING] ข้อมูลมีเพียง label เดียว (${labels}) สถิติบางอย่างอาจไม่ครบ`, "warn");

    const header = ["", "Normal_Mean (0)", "Normal_Std (0)", "Fall_Mean (1)", "Fall_Std (1)", "Mean_Difference"];
    const data = rows.map((r) => [r.feature, r.normalMean, r.normalStd, r.fallMean, r.fallStd, r.diff]);
    const csv = toCSV(header, data);
    await files.put("reports", "feature_statistics_report.csv", csv);
    log("[OK] บันทึกตารางสรุปผลลง data/feature_statistics_report.csv", "ok");

    out.append(
      h("table", { class: "grid" },
        h("thead", {}, h("tr", {}, header.map((x) => h("th", {}, x)))),
        h("tbody", {}, data.map((r) => h("tr", {}, h("td", {}, r[0]), r.slice(1).map((v) => h("td", { class: "num" }, fmt(v))))))),
      h("button", { class: "secondary", onclick: () => download("feature_statistics_report.csv", csv) }, "ดาวน์โหลด feature_statistics_report.csv"),
      h("details", { class: "box" }, h("summary", {}, "วิธีตีความผล"),
        h("ul", {},
          h("li", {}, "Mean: ค่าเฉลี่ยของแต่ละฟีเจอร์ในท่าปกติ (0) และท่าล้ม (1)"),
          h("li", {}, "Std: ค่าต่ำ = การเคลื่อนไหวคงที่ ค่าสูง = แกว่งหรือเปลี่ยนท่ารวดเร็ว เช่น ตอนล้ม"),
          h("li", {}, "Mean_Difference: ฟีเจอร์ด้านบนสุดคือที่เปลี่ยนชัดที่สุดเมื่อล้ม และเป็นข้อมูลสำคัญที่ GRU ใช้ตัดสินใจ"),
          h("li", {}, "left_angle / right_angle: มุม ไหล่-สะโพก-เข่า 3 มิติ หารด้วย 180 ยืนตรงใกล้ 1.0 ล้มแล้วค่าจะลดลง"),
          h("li", {}, "x11..z26: พิกัดสัมพัทธ์กับกึ่งกลางสะโพก หารด้วยความยาวลำตัว จึงไม่ขึ้นกับส่วนสูงหรือระยะกล้อง"))),
    );
  });

  root.append(
    h("h2", {}, "2. วิเคราะห์ข้อมูลสถิติฟีเจอร์ (Feature Engineering)"),
    h("p", { class: "muted" }, "ใช้ข้อมูลสะอาด (data/clean) ถ้ามี ไม่เช่นนั้นใช้ข้อมูลดิบ (data/raw)"),
    btn, logEl, out,
  );
}
