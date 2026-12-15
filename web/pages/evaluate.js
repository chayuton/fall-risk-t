// ประเมินประสิทธิภาพโมเดล (evaluate_model.py)
import { CONFIG } from "../lib/config.js";
import { classificationReport, createSequences, readTable, toXY } from "../lib/dataops.js";
import { loadActiveModel } from "../lib/model.js";
import { files } from "../lib/store.js";
import { h, logger, nextFrame } from "../lib/util.js";

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const sel = h("select");
  const upload = h("input", { type: "file", accept: ".csv" });
  const out = h("div");
  const btn = h("button", {}, "ประเมินผล");

  (async () => {
    const all = (await files.list("raw")).concat(await files.list("clean"));
    const tests = all.filter((f) => /test/i.test(f.name));
    const list = tests.length ? tests.concat(all.filter((f) => !tests.includes(f))) : all;
    sel.replaceChildren(...list.map((f) => h("option", { value: f.path }, f.path)));
  })();

  btn.addEventListener("click", async () => {
    out.replaceChildren();
    logEl.replaceChildren();
    let text;
    let name;
    if (upload.files[0]) { text = await upload.files[0].text(); name = upload.files[0].name; }
    else if (sel.value) {
      const [folder, ...rest] = sel.value.split("/");
      const f = await files.get(folder, rest.join("/"));
      text = f?.text; name = sel.value;
    }
    if (!text) return log("กรุณาเลือกไฟล์ทดสอบ", "err");
    const t = readTable(text);
    if (!t.length) return log("[ERROR] ไฟล์ข้อมูลว่างเปล่า", "err");
    if (!t.cols.label) return log("[ERROR] ไม่พบคอลัมน์ 'label'", "err");
    const { X, y, feats } = toXY(t);
    if (X.length <= CONFIG.TIME_STEPS) return log(`[ERROR] ข้อมูลไม่พอสร้าง sequence ขนาด ${CONFIG.TIME_STEPS}`, "err");
    const { model, source } = await loadActiveModel();
    if (model.numFeatures !== feats.length) {
      return log(`[ERROR] โมเดล (${source === "trained" ? "เทรนในเว็บ" : "fall_model.keras"}) รับ ${model.numFeatures} ฟีเจอร์ แต่ไฟล์นี้มี ${feats.length} ฟีเจอร์ กรุณาเทรนโมเดลใหม่ (เมนู 3)`, "err");
    }
    const { Xs, ys } = createSequences(X, y, CONFIG.TIME_STEPS);
    log(`โหลด '${name}' สำเร็จ ${Xs.length} ลำดับเหตุการณ์ กำลังทำนายผล...`);
    const pred = [];
    for (let i = 0; i < Xs.length; i++) {
      pred.push(model.predict(Xs[i]) > CONFIG.FALL_THRESHOLD ? 1 : 0);
      if (i % 500 === 0) await nextFrame();
    }
    const r = classificationReport(ys, pred);
    const f = (v) => v.toFixed(2);
    out.append(
      h("p", { class: "big" }, `ความแม่นยำรวม (Overall Accuracy): ${(r.accuracy * 100).toFixed(2)}%`),
      h("h3", {}, "Confusion Matrix"),
      h("table", { class: "grid small" },
        h("tr", {}, h("th", {}), h("th", {}, "ทาย ปกติ (0)"), h("th", {}, "ทาย ล้ม (1)")),
        h("tr", {}, h("th", {}, "จริง ปกติ (0)"), h("td", { class: "num" }, r.cm.tn), h("td", { class: "num" }, `${r.cm.fp} (False Alarm)`)),
        h("tr", {}, h("th", {}, "จริง ล้ม (1)"), h("td", { class: "num" }, `${r.cm.fn} (Missed)`), h("td", { class: "num" }, r.cm.tp))),
      h("h3", {}, "Classification Report"),
      h("table", { class: "grid small" },
        h("tr", {}, ["", "precision", "recall", "f1-score", "support"].map((x) => h("th", {}, x))),
        r.per.map((p) => h("tr", {}, h("th", {}, p.cls ? "Fall (1)" : "Normal (0)"), [f(p.precision), f(p.recall), f(p.f1), p.support].map((v) => h("td", { class: "num" }, v)))),
        h("tr", {}, h("th", {}, "accuracy"), h("td"), h("td"), h("td", { class: "num" }, f(r.accuracy)), h("td", { class: "num" }, r.total)),
        h("tr", {}, h("th", {}, "macro avg"), [f(r.macro.precision), f(r.macro.recall), f(r.macro.f1), r.total].map((v) => h("td", { class: "num" }, v))),
        h("tr", {}, h("th", {}, "weighted avg"), [f(r.weighted.precision), f(r.weighted.recall), f(r.weighted.f1), r.total].map((v) => h("td", { class: "num" }, v)))),
    );
  });

  root.append(
    h("h2", {}, "ประเมินประสิทธิภาพโมเดล (Evaluation)"),
    h("div", { class: "box" },
      h("div", { class: "row" }, h("label", {}, "ไฟล์ในระบบ ", sel), h("label", { class: "file" }, "หรืออัปโหลด CSV ", upload), btn)),
    logEl, out,
  );
}
