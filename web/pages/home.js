import { h } from "../lib/util.js";
import { MENU } from "../app.js";
import { files } from "../lib/store.js";

export function render(root) {
  const hint = h("div", { class: "note info", hidden: true });
  root.append(
    h("h2", {}, "Pre-Fall Detection System using MediaPipe & GRU"),
    h("p", {}, "เลือกโหมดการทำงาน (เหมือนเมนูหลักของโปรแกรมเดสก์ท็อป) ทุกอย่างประมวลผลในเบราว์เซอร์ ภาพจากกล้องไม่ถูกส่งออกจากเครื่อง"),
    hint,
    h("div", { class: "cards" }, MENU.filter((m) => m.id !== "home").map((m) =>
      h("a", { class: "card", href: `#${m.id}` }, h("strong", {}, m.title), h("span", { class: "muted" }, m.desc)))),
  );
  // ยังไม่มีข้อมูลในเบราว์เซอร์นี้ แนะนำให้ติดตั้งข้อมูลทดสอบก่อน
  (async () => {
    const all = (await files.list("raw")).concat(await files.list("clean"));
    if (all.some((f) => /^session_.*\.csv$/i.test(f.name))) return;
    hint.replaceChildren("ยังไม่มีข้อมูลในเบราว์เซอร์นี้ ลองใช้งานได้ทันทีโดยไม่ต้องใช้กล้อง: ",
      h("a", { href: "#samples" }, "ติดตั้งข้อมูลทดสอบ"), " แล้วทำตามขั้นต่อไปในหน้านั้น");
    hint.hidden = false;
  })().catch(() => {});
}
