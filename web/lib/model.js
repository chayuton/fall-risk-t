// โหลดโมเดลที่ใช้งานอยู่: โมเดลที่เทรนในเบราว์เซอร์ (ถ้ามี) หรือโมเดลที่มากับเว็บ (assets/fall_model.keras)
import { FallModel } from "./gru.js";
import { models } from "./store.js";

export const BUNDLED_MODEL_URL = "models/fall_model.json";

export async function loadActiveModel() {
  const saved = await models.get("active").catch(() => null);
  if (saved?.spec) return { model: new FallModel(saved.spec), source: "trained", updated: saved.updated, spec: saved.spec };
  const model = await FallModel.load(BUNDLED_MODEL_URL);
  return { model, source: "bundled", spec: model.spec };
}

export function modelNote(model) {
  if (model.numFeatures === 14) {
    return "โมเดลนี้รับข้อมูล 14 ฟีเจอร์ แต่ระบบเก็บข้อมูลปัจจุบันสร้าง 20 ฟีเจอร์ จึงใช้ มุม 2 ค่า + พิกัด (x, y) 6 จุด แทนชั่วคราว ผลอาจคลาดเคลื่อน แนะนำให้เทรนโมเดลใหม่ในเมนู 3";
  }
  return null;
}
