// ข้อมูลทดสอบจากชุดข้อมูลเปิด GMDCSA-24 (สัญญาอนุญาต MIT)
// - ท่าทางที่สกัดแล้ว (CSV) มากับเว็บใน samples/gmdcsa24 สร้างด้วย tools/build_sample_data.py
// - วิดีโอไม่ได้เก็บไว้กับเว็บ ดาวน์โหลดจาก GitHub ของผู้จัดทำโดยตรงเมื่อผู้ใช้กดเท่านั้น
import { files } from "./store.js";

export const SAMPLE_DIR = "samples/gmdcsa24";
export const SAMPLE_TAG = "GMDCSA24";

let manifestPromise = null;

export function loadManifest() {
  manifestPromise ??= fetch(`${SAMPLE_DIR}/manifest.json`, { cache: "no-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .catch((e) => {
      manifestPromise = null;
      throw e;
    });
  return manifestPromise;
}

export const isSampleFile = (name) => name.includes(SAMPLE_TAG);

// ไฟล์ข้อมูลทดสอบที่อยู่ในระบบตอนนี้ (รวมไฟล์ที่หน้า 6 และ 7 สร้างต่อจากไฟล์ทดสอบ)
export async function installedSamples() {
  const pick = async (folder) => (await files.list(folder)).filter((f) => isSampleFile(f.name));
  return { raw: await pick("raw"), clean: await pick("clean") };
}

export async function removeSamples() {
  let n = 0;
  for (const folder of ["raw", "clean"]) {
    for (const f of await files.list(folder)) {
      if (!isSampleFile(f.name)) continue;
      await files.remove(folder, f.name);
      n++;
    }
  }
  return n;
}

// ชื่อไฟล์แบบเดียวกับโหมด Bulk ของหน้าเก็บข้อมูล: session_{subject}_{ชื่อวิดีโอ}_{เวลา}.csv
export function sessionName(manifest, f) {
  const stamp = `${manifest.built.replaceAll("-", "")}_000000`;
  return `session_${f.subjectId}_${f.cls}_${stamp}.csv`;
}

// ไฟล์ทดสอบไม่ขึ้นต้นด้วย session_ จึงไม่ถูกนำไปฝึก แต่หน้า "ประเมินโมเดล" และ evaluate_model.py หาเจอจากคำว่า test
export const testName = (subject) => `test_${SAMPLE_TAG}_S${subject}.csv`;

// ติดตั้งลง data/raw: Subject ที่ไม่ได้เลือกเป็นไฟล์ฝึก ส่วน Subject ที่เลือกรวมเป็นไฟล์ทดสอบ
export async function installSamples({ holdOut = 0, onProgress = () => {} } = {}) {
  const m = await loadManifest();
  const removed = await removeSamples();
  const result = { removed, train: [], test: null, trainRows: 0, trainFall: 0, testRows: 0, testFall: 0 };
  let testText = "";
  for (const [i, f] of m.files.entries()) {
    onProgress(i, m.files.length, f.file);
    const res = await fetch(`${SAMPLE_DIR}/${f.file}`);
    if (!res.ok) throw new Error(`โหลด ${f.file} ไม่สำเร็จ (HTTP ${res.status})`);
    const text = await res.text();
    if (f.subject === holdOut) {
      // ต่อไฟล์ของ Subject เดียวกันเข้าด้วยกัน โดยเก็บหัวตารางไว้แถวแรกแถวเดียว
      const body = testText ? text.slice(text.indexOf("\n") + 1) : text;
      testText += testText && !testText.endsWith("\n") ? `\r\n${body}` : body;
      result.testRows += f.rows;
      result.testFall += f.fallRows;
    } else {
      const name = sessionName(m, f);
      await files.put("raw", name, text);
      result.train.push(name);
      result.trainRows += f.rows;
      result.trainFall += f.fallRows;
    }
  }
  if (testText) {
    result.test = testName(holdOut);
    await files.put("raw", result.test, testText);
  }
  onProgress(m.files.length, m.files.length, "");
  return result;
}

// ดาวน์โหลดวิดีโอจาก GitHub ของผู้จัดทำ พร้อมรายงานความคืบหน้า
export async function fetchClip(clip, onProgress = () => {}) {
  const res = await fetch(clip.url);
  if (!res.ok) throw new Error(`ดาวน์โหลด ${clip.source} ไม่สำเร็จ (HTTP ${res.status})`);
  const total = Number(res.headers.get("content-length")) || clip.bytes || 0;
  const chunks = [];
  let got = 0;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(got, total);
    }
  } else {
    chunks.push(new Uint8Array(await res.arrayBuffer()));
  }
  // ชื่อไฟล์ Fall_xx ให้โหมด "วิเคราะห์จากชื่อไฟล์" ของหน้าเก็บข้อมูลใส่ Label 1 ได้เอง
  // (Subject ID ที่ส่งไปด้วยมีคำว่า GMDCSA24 อยู่แล้ว ไฟล์ที่ได้จึงลบได้ด้วยปุ่มลบข้อมูลทดสอบ)
  return new File(chunks, `${clip.cls}_${clip.file}`, { type: "video/mp4" });
}

// ส่งวิดีโอที่ดาวน์โหลดแล้วต่อให้หน้าอื่น (หน้าเว็บเป็น SPA โมดูลนี้จึงอยู่ตลอดการใช้งาน)
const handoffs = {};
export function setHandoff(page, payload) {
  handoffs[page] = payload;
}
export function takeHandoff(page) {
  const p = handoffs[page];
  delete handoffs[page];
  return p;
}

// ใส่ไฟล์ลงช่องเลือกไฟล์ เหมือนผู้ใช้เลือกเอง
export function setInputFiles(input, list) {
  const dt = new DataTransfer();
  for (const f of list) dt.items.add(f);
  input.files = dt.files;
}
