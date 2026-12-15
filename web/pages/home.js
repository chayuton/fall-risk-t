import { h } from "../lib/util.js";
import { MENU } from "../app.js";

export function render(root) {
  root.append(
    h("h2", {}, "Pre-Fall Detection System using MediaPipe & GRU"),
    h("p", {}, "เลือกโหมดการทำงาน (เหมือนเมนูหลักของโปรแกรมเดสก์ท็อป) ทุกอย่างประมวลผลในเบราว์เซอร์ ภาพจากกล้องไม่ถูกส่งออกจากเครื่อง"),
    h("div", { class: "cards" }, MENU.filter((m) => m.id !== "home").map((m) =>
      h("a", { class: "card", href: `#${m.id}` }, h("strong", {}, m.title), h("span", { class: "muted" }, m.desc)))),
  );
}
