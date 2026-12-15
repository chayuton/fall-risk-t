// ติดตั้งข้อมูลทดสอบ: ลองทุกเมนูได้โดยไม่ต้องใช้กล้องหรือเตรียมวิดีโอเอง
import { fetchClip, installedSamples, installSamples, loadManifest, removeSamples, SAMPLE_DIR, setHandoff } from "../lib/samples.js";
import { h, logger } from "../lib/util.js";

const NEXT_STEPS = [
  ["clean", "6. ทำความสะอาดข้อมูลดิบ", "สร้าง data/clean จากไฟล์ที่ติดตั้ง"],
  ["check", "8. ตรวจสอบสัดส่วนชุดข้อมูล", "ดูจำนวนเฟรมปกติ/ล้มของแต่ละไฟล์"],
  ["balance", "7. ปรับสมดุลข้อมูลฝึกสอน", "สร้างข้อมูลจำลองให้คลาสที่มีน้อย (ถ้าจำเป็น)"],
  ["analyze", "2. วิเคราะห์สถิติฟีเจอร์", "เทียบค่าเฉลี่ยของแต่ละฟีเจอร์ระหว่างท่าปกติกับท่าล้ม"],
  ["train", "3. ฝึกสอนโมเดล AI", "ได้โมเดล 20 ฟีเจอร์ที่ตรงกับข้อมูลปัจจุบัน ลองตั้ง 10 รอบก่อนเพื่อให้เสร็จเร็ว (ค่าเริ่มต้น 30)"],
  ["evaluate", "ประเมินโมเดล", "เลือกไฟล์ test_… ของ Subject ที่เก็บไว้ทดสอบ"],
  ["live", "4. ตรวจจับแบบเรียลไทม์", "ใช้วิดีโอตัวอย่างด้านล่างแทนกล้องได้"],
];

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

export function render(root) {
  const status = h("div", { class: "note" }, "กำลังตรวจสอบข้อมูลในระบบ...");
  const statsBox = h("div");
  const holdSel = h("select");
  const btnInstall = h("button", {}, "ติดตั้งข้อมูลทดสอบ");
  const btnRemove = h("button", { class: "secondary" }, "ลบข้อมูลทดสอบ");
  const progress = h("progress", { max: "1", value: "0", hidden: true });
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const steps = h("ol", {}, NEXT_STEPS.map(([id, title, desc]) => h("li", {}, h("a", { href: `#${id}` }, title), h("span", { class: "muted" }, ` · ${desc}`))));

  const subjSel = h("select");
  const clsSel = h("select", {},
    h("option", { value: "" }, "ทั้งหมด"),
    h("option", { value: "Fall" }, "ท่าล้ม (Fall)"),
    h("option", { value: "ADL" }, "ท่าปกติ (ADL)"));
  const clipBody = h("tbody");
  const pickInfo = h("span", { class: "muted" });
  const btnCollect = h("button", {}, "ส่งไปหน้า 1 เก็บข้อมูล");
  const btnLive = h("button", { class: "secondary" }, "เปิดในหน้า 4 ตรวจจับ");
  const clipProgress = h("progress", { max: "1", value: "0", hidden: true });
  const clipLogEl = h("div", { class: "log" });
  const clipLog = logger(clipLogEl);
  const credit = h("div");

  let manifest = null;
  let busy = false;
  let checks = []; // [{ clip, input }]

  function setBusy(v) {
    busy = v;
    [btnInstall, btnRemove, btnCollect, btnLive].forEach((b) => (b.disabled = v));
    if (!v) updatePick();
  }

  async function refreshStatus() {
    const { raw, clean } = await installedSamples();
    if (!raw.length && !clean.length) {
      status.className = "note";
      status.textContent = "ยังไม่ได้ติดตั้งข้อมูลทดสอบ";
      return;
    }
    const tests = raw.filter((f) => f.name.startsWith("test_")).map((f) => f.name);
    status.className = "note ok";
    status.textContent = `ติดตั้งแล้ว: data/raw ${raw.length} ไฟล์${tests.length ? ` (ไฟล์ทดสอบ ${tests.join(", ")})` : ""} · data/clean ${clean.length} ไฟล์`;
  }

  function renderStats(m) {
    const subjects = [...new Set(m.files.map((f) => f.subject))].sort((a, b) => a - b);
    const rows = subjects.map((s) => {
      const fs = m.files.filter((f) => f.subject === s);
      const get = (cls, k) => fs.find((f) => f.cls === cls)?.[k] ?? 0;
      const rowsN = fs.reduce((a, f) => a + f.rows, 0);
      const fall = fs.reduce((a, f) => a + f.fallRows, 0);
      return h("tr", {},
        h("td", {}, `Subject ${s}`),
        h("td", { class: "num" }, get("Fall", "clips")), h("td", { class: "num" }, get("ADL", "clips")),
        h("td", { class: "num" }, rowsN), h("td", { class: "num" }, fall), h("td", { class: "num" }, rowsN - fall),
        h("td", { class: "num" }, pct(fall, rowsN)));
    });
    const total = m.files.reduce((a, f) => a + f.rows, 0);
    const fall = m.files.reduce((a, f) => a + f.fallRows, 0);
    statsBox.replaceChildren(h("table", { class: "grid small" },
      h("tr", {}, ["", "คลิปล้ม", "คลิปปกติ", "แถว (เฟรม)", "ล้ม (1)", "ปกติ (0)", "สัดส่วนล้ม"].map((x) => h("th", {}, x))),
      rows,
      h("tr", {}, h("th", {}, "รวม"),
        h("th", { class: "num" }, m.files.filter((f) => f.cls === "Fall").reduce((a, f) => a + f.clips, 0)),
        h("th", { class: "num" }, m.files.filter((f) => f.cls === "ADL").reduce((a, f) => a + f.clips, 0)),
        h("th", { class: "num" }, total), h("th", { class: "num" }, fall), h("th", { class: "num" }, total - fall),
        h("th", { class: "num" }, pct(fall, total)))));
    holdSel.replaceChildren(
      ...subjects.slice().reverse().map((s, i) => h("option", { value: String(s) }, `Subject ${s}${i === 0 ? " (แนะนำ)" : ""}`)),
      h("option", { value: "0" }, "ไม่แยก (ใช้ทุก Subject ฝึก)"));
    subjSel.replaceChildren(...subjects.map((s) => h("option", { value: String(s) }, `Subject ${s}`)));
  }

  function renderClips() {
    const s = Number(subjSel.value);
    const cls = clsSel.value;
    const list = manifest.clips.filter((c) => c.subject === s && (!cls || c.cls === cls));
    checks = list.map((clip) => ({ clip, input: h("input", { type: "checkbox", onchange: updatePick }) }));
    clipBody.replaceChildren(...checks.map(({ clip, input }) => h("tr", {},
      h("td", {}, input),
      h("td", {}, h("a", { href: clip.url, target: "_blank", rel: "noopener" }, `${clip.cls}/${clip.file}`)),
      h("td", { class: "num" }, `${clip.duration.toFixed(1)} วิ`),
      h("td", { class: "num" }, mb(clip.bytes)),
      h("td", {}, clip.fall.length ? clip.fall.map(([a, b]) => `${a}–${b}`).join(", ") : "–"),
      h("td", { class: "num" }, pct(clip.rows, clip.frames)),
      h("td", { class: "muted" }, clip.description))));
    updatePick();
  }

  function picked() {
    return checks.filter((c) => c.input.checked).map((c) => c.clip);
  }

  function updatePick() {
    const p = picked();
    const bytes = p.reduce((a, c) => a + c.bytes, 0);
    pickInfo.textContent = p.length ? `เลือก ${p.length} คลิป (${mb(bytes)})` : "ยังไม่ได้เลือกคลิป";
    btnCollect.disabled = busy || !p.length;
    btnLive.disabled = busy || p.length !== 1;
  }

  async function download(clips) {
    clipLogEl.replaceChildren();
    clipProgress.hidden = false;
    const total = clips.reduce((a, c) => a + c.bytes, 0);
    let done = 0;
    const out = [];
    for (const clip of clips) {
      clipLog(`กำลังดาวน์โหลด ${clip.source} (${mb(clip.bytes)}) จาก GitHub ของผู้จัดทำ...`);
      const file = await fetchClip(clip, (got) => (clipProgress.value = total ? (done + got) / total : 0));
      done += clip.bytes;
      out.push(file);
    }
    clipProgress.value = 1;
    return out;
  }

  btnInstall.addEventListener("click", async () => {
    if (!manifest || busy) return;
    const holdOut = Number(holdSel.value);
    setBusy(true);
    logEl.replaceChildren();
    progress.hidden = false;
    progress.value = 0;
    try {
      const r = await installSamples({
        holdOut,
        onProgress: (i, n, name) => {
          progress.value = n ? i / n : 1;
          if (name) log(`กำลังโหลด ${name} ...`);
        },
      });
      if (r.removed) log(`ลบข้อมูลทดสอบชุดเก่า ${r.removed} ไฟล์ก่อนติดตั้งใหม่`);
      log(`[OK] ไฟล์ฝึก ${r.train.length} ไฟล์ใน data/raw: ${r.trainRows} เฟรม (ล้ม ${r.trainFall}, ปกติ ${r.trainRows - r.trainFall})`, "ok");
      if (r.test) log(`[OK] ไฟล์ทดสอบ data/raw/${r.test}: ${r.testRows} เฟรม (ล้ม ${r.testFall}, ปกติ ${r.testRows - r.testFall}) ไม่ถูกนำไปฝึก`, "ok");
      log("ทำตามขั้นต่อไปด้านล่างได้เลย เริ่มจากเมนู 6 ทำความสะอาดข้อมูลดิบ", "ok");
    } catch (e) {
      log(`[ERROR] ติดตั้งไม่สำเร็จ: ${e.message}`, "err");
    }
    progress.hidden = true;
    setBusy(false);
    refreshStatus();
  });

  btnRemove.addEventListener("click", async () => {
    if (busy) return;
    if (!confirm(`ลบไฟล์ข้อมูลทดสอบ (ชื่อมี GMDCSA24) ทั้งใน data/raw และ data/clean?\nไฟล์ของคุณเองไม่ถูกลบ ส่วนโมเดลที่เทรนไว้ยังอยู่จนกว่าจะกด "กลับไปใช้โมเดลเดิม" ในหน้าจัดการไฟล์ข้อมูล`)) return;
    setBusy(true);
    const n = await removeSamples();
    logEl.replaceChildren();
    log(`ลบข้อมูลทดสอบแล้ว ${n} ไฟล์`, "ok");
    setBusy(false);
    refreshStatus();
  });

  subjSel.addEventListener("change", renderClips);
  clsSel.addEventListener("change", renderClips);

  btnCollect.addEventListener("click", async () => {
    const clips = picked();
    if (!clips.length || busy) return;
    setBusy(true);
    try {
      const videos = await download(clips);
      setHandoff("collect", { videos, subjectId: `GMDCSA24_S${clips[0].subject}` });
      location.hash = "#collect";
    } catch (e) {
      clipLog(`[ERROR] ${e.message} (ตรวจการเชื่อมต่ออินเทอร์เน็ต หรือดาวน์โหลดจากลิงก์ในตารางแล้วเลือกไฟล์เอง)`, "err");
      clipProgress.hidden = true;
    }
    setBusy(false);
  });

  btnLive.addEventListener("click", async () => {
    const clips = picked();
    if (clips.length !== 1 || busy) return;
    setBusy(true);
    try {
      const [video] = await download(clips);
      setHandoff("live", { video, subjectId: `GMDCSA24_S${clips[0].subject}` });
      location.hash = "#live";
    } catch (e) {
      clipLog(`[ERROR] ${e.message} (ตรวจการเชื่อมต่ออินเทอร์เน็ต หรือดาวน์โหลดจากลิงก์ในตารางแล้วเลือกไฟล์เอง)`, "err");
      clipProgress.hidden = true;
    }
    setBusy(false);
  });

  root.append(
    h("h2", {}, "ติดตั้งข้อมูลทดสอบ"),
    h("p", { class: "muted" }, "ลองใช้ทุกเมนูได้โดยไม่ต้องใช้กล้องหรือเตรียมวิดีโอเอง ด้วยชุดข้อมูลเปิด GMDCSA-24 (คลิปจริงจากเว็บแคม ผู้แสดง 4 คน 160 คลิป) ข้อมูลที่ติดตั้งเก็บในเบราว์เซอร์นี้เหมือนข้อมูลที่เก็บเอง"),
    status,
    h("h3", {}, "ก. ท่าทางที่สกัดแล้ว (ติดตั้งได้ทันที)"),
    h("div", { class: "box" },
      h("p", {}, "สกัดทุกเฟรมจากวิดีโอทั้ง 160 คลิปด้วยโค้ดเก็บข้อมูลของโปรแกรมนี้ (collect_data.py) จึงได้ CSV รูปแบบเดียวกับที่เก็บเอง ป้ายกำกับรายเฟรมมาจากไฟล์ annotation ของชุดข้อมูล: ช่วง Falling = 1 ช่วงอื่นและคลิปกิจกรรมปกติ = 0"),
      statsBox,
      h("div", { class: "row" }, h("label", {}, "เก็บไว้เป็นชุดทดสอบ (ไม่นำไปฝึก) ", holdSel)),
      h("p", { class: "muted" }, "แยกตามคน (subject) ตามที่แนะนำในงานวิจัย Subject อื่นติดตั้งเป็นไฟล์ session_GMDCSA24_… ใน data/raw ส่วน Subject ที่เลือกรวมเป็นไฟล์ test_GMDCSA24_S… สำหรับหน้าประเมินโมเดล กดติดตั้งซ้ำจะแทนที่ชุดเดิม ไม่ซ้ำซ้อน"),
      h("div", { class: "row" }, btnInstall, btnRemove),
      progress, logEl,
      h("h4", {}, "ขั้นต่อไปหลังติดตั้ง"),
      steps),
    h("h3", {}, "ข. วิดีโอตัวอย่าง (ดาวน์โหลดจาก GitHub ของผู้จัดทำ)"),
    h("div", { class: "box" },
      h("p", {}, "ใช้ทดสอบหน้า 1 (สกัดท่าทางจากวิดีโอ) และหน้า 4 (ตรวจจับแบบเรียลไทม์โดยไม่ต้องใช้กล้อง) วิดีโอไม่ได้เก็บไว้กับเว็บนี้ เบราว์เซอร์จะดาวน์โหลดจาก GitHub ของผู้จัดทำเมื่อกดปุ่มเท่านั้น คอลัมน์ ช่วงล้ม คือวินาทีที่ป้ายเป็น Falling ส่วน ตรวจพบท่าทาง คือสัดส่วนเฟรมที่เห็นไหล่ สะโพก และเข่าครบ"),
      h("div", { class: "row" }, h("label", {}, "Subject ", subjSel), h("label", {}, "ประเภท ", clsSel)),
      h("div", { class: "scroll" }, h("table", { class: "grid" },
        h("thead", {}, h("tr", {}, ["", "คลิป", "ความยาว", "ขนาด", "ช่วงล้ม (วินาที)", "ตรวจพบท่าทาง", "คำอธิบาย (จากชุดข้อมูล)"].map((x) => h("th", {}, x)))),
        clipBody)),
      h("div", { class: "row" }, btnCollect, btnLive, pickInfo),
      h("p", { class: "muted" }, "หน้า 1 จะใส่ Label ทั้งคลิปตามชื่อไฟล์ (ชื่อมี Fall = 1) เหมือนโหมด Bulk ของโปรแกรมเดสก์ท็อป ส่วนหน้า 4 จะเล่นคลิปวนซ้ำแทนภาพจากกล้อง"),
      clipProgress, clipLogEl),
    h("h3", {}, "ที่มาและสัญญาอนุญาต"),
    credit,
  );

  updatePick();
  refreshStatus();
  loadManifest().then((m) => {
    manifest = m;
    renderStats(m);
    renderClips();
    credit.replaceChildren(h("div", { class: "box" },
      h("p", {}, `${m.title} · ${m.copyright} · สัญญาอนุญาต ${m.license} (`, h("a", { href: `${SAMPLE_DIR}/LICENSE.txt`, target: "_blank" }, "LICENSE"), ")"),
      h("p", {}, "แหล่งข้อมูล: ", h("a", { href: m.source, target: "_blank", rel: "noopener" }, m.source),
        " · DOI ", m.doi.flatMap((d, i) => [i ? ", " : "", h("a", { href: `https://doi.org/${d}`, target: "_blank", rel: "noopener" }, d)])),
      h("p", {}, "อ้างอิงเมื่อใช้ในงานวิจัย: ", m.citation),
      h("p", { class: "muted" }, `สกัดท่าทางเมื่อ ${m.built} ด้วย ${m.extraction.pipeline} · MediaPipe ${m.extraction.mediapipe} (${m.extraction.poseModel}) · เกณฑ์ความไว ${m.extraction.minDetectionConfidence} · ทศนิยม ${m.extraction.decimals} ตำแหน่ง · สร้างซ้ำได้ด้วย ${m.extraction.script} · `,
        h("a", { href: `${SAMPLE_DIR}/manifest.json`, target: "_blank" }, "manifest.json"))));
  }).catch((e) => {
    status.className = "note error";
    status.textContent = `โหลดรายการข้อมูลทดสอบไม่สำเร็จ: ${e.message}`;
    btnInstall.disabled = true;
  });

  return () => {};
}
