import { files } from "../lib/store.js";
import { readTable } from "../lib/dataops.js";

// เหมือน glob("session_*.csv")
export async function loadSessions(folder, log) {
  const list = (await files.list(folder)).filter((f) => /^session_.*\.csv$/i.test(f.name));
  const out = [];
  for (const f of list) {
    try {
      const table = readTable(f.text);
      out.push({ name: f.name, table });
    } catch (e) {
      log?.(`[WARNING] ไม่สามารถอ่านไฟล์ '${f.name}' ได้: ${e.message}`, "warn");
    }
  }
  return out;
}

// USE_CLEAN_DATA = True: ใช้ข้อมูลสะอาดถ้ามี ไม่งั้นใช้ข้อมูลดิบ
export async function pickTrainingFolder() {
  const clean = (await files.list("clean")).filter((f) => /^session_.*\.csv$/i.test(f.name));
  return clean.length ? { folder: "clean", label: "สะอาด (Cleaned Data)" } : { folder: "raw", label: "ดิบ (Raw Data)" };
}
