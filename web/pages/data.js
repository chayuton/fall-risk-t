// จัดการไฟล์ข้อมูล: นำเข้า/ส่งออก ให้ใช้ร่วมกับโปรแกรมเดสก์ท็อปได้
import { files, models } from "../lib/store.js";
import { parseCSV } from "../lib/csv.js";
import { makeZip } from "../lib/zip.js";
import { h, download, stampCompact } from "../lib/util.js";

const FOLDERS = [
  ["raw", "data/raw"],
  ["clean", "data/clean"],
  ["reports", "data (รายงาน)"],
  ["live", "data (live)"],
];

export function render(root) {
  const body = h("div");
  const importFolder = h("select", {}, FOLDERS.slice(0, 2).map(([v, t]) => h("option", { value: v }, t)));
  const importInput = h("input", { type: "file", accept: ".csv", multiple: true });
  const modelInput = h("input", { type: "file", accept: ".json" });

  async function refresh() {
    body.replaceChildren();
    for (const [folder, title] of FOLDERS) {
      const list = await files.list(folder);
      const rows = list.map((f) => {
        const n = parseCSV(f.text).rows.length;
        return h("tr", {},
          h("td", {}, f.name), h("td", { class: "num" }, n),
          h("td", {}, new Date(f.updated).toLocaleString("th-TH")),
          h("td", {},
            h("button", { class: "link", onclick: () => download(f.name, f.text) }, "ดาวน์โหลด"),
            h("button", { class: "link danger", onclick: async () => { if (confirm(`ลบ ${f.name}?`)) { await files.remove(folder, f.name); refresh(); } } }, "ลบ")));
      });
      body.append(h("h3", {}, `${title} (${list.length} ไฟล์)`),
        list.length ? h("table", { class: "grid" }, h("tr", {}, ["ไฟล์", "แถว", "แก้ไขล่าสุด", ""].map((x) => h("th", {}, x))), rows) : h("p", { class: "muted" }, "ว่าง"));
    }
    const m = await models.get("active");
    body.append(h("h3", {}, "โมเดล"),
      h("p", {}, m ? `ใช้โมเดลที่เทรนในเว็บ (บันทึกเมื่อ ${new Date(m.updated).toLocaleString("th-TH")})` : "ใช้ fall_model.keras ที่มากับเว็บ"),
      m ? h("div", { class: "row" },
        h("button", { class: "secondary", onclick: () => download("fall_model.json", JSON.stringify(m.spec), "application/json") }, "ดาวน์โหลดโมเดล"),
        h("button", { class: "secondary", onclick: async () => { if (confirm("กลับไปใช้โมเดลเดิมที่มากับเว็บ?")) { await models.remove("active"); refresh(); } } }, "กลับไปใช้โมเดลเดิม")) : "");
  }

  importInput.addEventListener("change", async () => {
    for (const f of importInput.files) await files.put(importFolder.value, f.name, await f.text());
    importInput.value = "";
    refresh();
  });
  modelInput.addEventListener("change", async () => {
    const f = modelInput.files[0];
    if (!f) return;
    try {
      const spec = JSON.parse(await f.text());
      if (!spec.input_shape || !spec.layers) throw new Error("ไม่ใช่ไฟล์โมเดลที่ถูกต้อง");
      await models.put("active", spec);
      refresh();
    } catch (e) {
      alert(e.message);
    }
    modelInput.value = "";
  });

  async function exportZip() {
    const entries = [];
    for (const [folder] of FOLDERS) {
      const prefix = folder === "raw" ? "data/raw/" : folder === "clean" ? "data/clean/" : "data/";
      for (const f of await files.list(folder)) entries.push({ name: prefix + f.name, text: f.text });
    }
    if (!entries.length) return alert("ยังไม่มีข้อมูล");
    download(`fall-detection-data_${stampCompact()}.zip`, makeZip(entries));
  }

  root.append(
    h("h2", {}, "จัดการไฟล์ข้อมูล"),
    h("p", { class: "muted" }, "ข้อมูลทั้งหมดเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ดาวน์โหลด ZIP แล้วแตกไฟล์ในโฟลเดอร์โปรเจกต์ จะได้ data/raw และ data/clean ที่ใช้กับโปรแกรมเดสก์ท็อปได้ทันที"),
    h("p", { class: "muted" }, "ต้องการข้อมูลไว้ลองใช้ทุกเมนู? ไปที่ ", h("a", { href: "#samples" }, "ติดตั้งข้อมูลทดสอบ"), " (ไฟล์ทดสอบมีคำว่า GMDCSA24 ในชื่อ)"),
    h("div", { class: "box" },
      h("div", { class: "row" },
        h("button", { onclick: exportZip }, "ดาวน์โหลดข้อมูลทั้งหมด (ZIP)"),
        h("label", {}, "นำเข้า CSV ไปที่ ", importFolder, " ", importInput)),
      h("div", { class: "row" }, h("label", {}, "นำเข้าโมเดล (fall_model.json) ", modelInput))),
    body,
  );
  refresh();
}
