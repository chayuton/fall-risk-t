// เมนูหลัก (แทน main.py)
export const MENU = [
  { id: "home", title: "หน้าหลัก", desc: "" },
  { id: "samples", title: "ติดตั้งข้อมูลทดสอบ", desc: "ท่าทางจริงจากชุดข้อมูลเปิด GMDCSA-24 และวิดีโอตัวอย่าง ลองทุกเมนูได้โดยไม่ต้องใช้กล้อง" },
  { id: "collect", title: "1. เก็บข้อมูลการเคลื่อนไหว", desc: "บันทึกท่าปกติ/ท่าล้มจากกล้องหรือวิดีโอ เป็นไฟล์ CSV" },
  { id: "analyze", title: "2. วิเคราะห์สถิติฟีเจอร์", desc: "ค่าเฉลี่ยและส่วนเบี่ยงเบนของแต่ละฟีเจอร์ แยกตาม label" },
  { id: "train", title: "3. ฝึกสอนโมเดล AI", desc: "เทรนโมเดล GRU ในเบราว์เซอร์" },
  { id: "live", title: "4. ตรวจจับแบบเรียลไทม์", desc: "ทำนายความเสี่ยงการล้มจากกล้อง พร้อมแจ้งเตือน" },
  { id: "diagnostics", title: "5. ตรวจสอบสถานะระบบ", desc: "สถานะโมเดล ไฟล์ข้อมูล และกล้อง" },
  { id: "clean", title: "6. ทำความสะอาดข้อมูลดิบ", desc: "แก้เฟรมที่จับสลับคน แล้วบันทึกลง data/clean" },
  { id: "balance", title: "7. ปรับสมดุลข้อมูลฝึกสอน", desc: "สร้างข้อมูลจำลองให้คลาสที่มีน้อย" },
  { id: "check", title: "8. ตรวจสอบสัดส่วนชุดข้อมูล", desc: "จำนวนเฟรมปกติ/ล้มในแต่ละไฟล์" },
  { id: "evaluate", title: "ประเมินโมเดล", desc: "Accuracy, Confusion Matrix, Classification Report" },
  { id: "data", title: "จัดการไฟล์ข้อมูล", desc: "นำเข้า/ส่งออก CSV และโมเดล ใช้ร่วมกับโปรแกรมเดสก์ท็อป" },
];

const content = document.getElementById("content");
const nav = document.getElementById("nav");
let cleanup = null;

for (const m of MENU) {
  const a = document.createElement("a");
  a.href = `#${m.id}`;
  a.dataset.id = m.id;
  a.textContent = m.title;
  nav.append(a);
}

async function route() {
  const id = (location.hash.slice(1) || "home").split("?")[0];
  const item = MENU.find((m) => m.id === id) || MENU[0];
  try { cleanup?.(); } catch { /* ignore */ }
  cleanup = null;
  content.replaceChildren();
  nav.querySelectorAll("a[data-id]").forEach((a) => a.classList.toggle("active", a.dataset.id === item.id));
  try {
    const mod = await import(`./pages/${item.id}.js`);
    cleanup = mod.render(content) || null;
  } catch (e) {
    console.error(e);
    content.textContent = `เปิดหน้านี้ไม่สำเร็จ: ${e.message}`;
  }
}

window.addEventListener("hashchange", route);
route();
