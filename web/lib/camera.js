// การเปิดกล้องแบบทนทาน: ตรวจสิทธิ์, ลองค่าที่ง่ายลงเมื่อไม่รองรับ, ข้อความ error ภาษาไทย

const PREF_KEY = "fall-detection.camera";

export function loadPrefs() {
  try {
    return { width: 640, height: 480, facing: "user", mirror: true, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") };
  } catch {
    return { width: 640, height: 480, facing: "user", mirror: true };
  }
}

export function savePrefs(p) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

// ตรวจว่าเบราว์เซอร์นี้เปิดกล้องได้หรือไม่ (คืนข้อความปัญหา หรือ null)
export function cameraSupportProblem() {
  if (!window.isSecureContext) return "ต้องเปิดเว็บผ่าน HTTPS หรือ localhost เบราว์เซอร์จึงจะอนุญาตให้ใช้กล้อง";
  if (!navigator.mediaDevices?.getUserMedia) return "เบราว์เซอร์นี้ไม่รองรับการใช้กล้อง ลองใช้ Chrome, Edge, Safari หรือ Firefox รุ่นล่าสุด";
  if (window.top !== window.self) return "หน้านี้ถูกเปิดอยู่ในกรอบ (iframe) ซึ่งอาจบล็อกกล้อง ลองเปิดเว็บในแท็บใหม่";
  return null;
}

export async function permissionState() {
  try {
    const s = await navigator.permissions.query({ name: "camera" });
    return s.state; // granted | denied | prompt
  } catch {
    return "unknown";
  }
}

export function explainCameraError(e) {
  const name = e?.name || "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "ไม่ได้รับอนุญาตให้ใช้กล้อง กดไอคอนกล้องหรือแม่กุญแจที่แถบที่อยู่ เลือก \"อนุญาต\" แล้วกดเปิดกล้องอีกครั้ง (บน Windows/macOS ตรวจด้วยว่าเปิดสิทธิ์กล้องให้เบราว์เซอร์ในการตั้งค่าระบบแล้ว)";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "ไม่พบกล้องในเครื่องนี้ ตรวจว่าเสียบกล้องแล้ว หรือเลือกไฟล์วิดีโอแทน";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "กล้องถูกใช้งานโดยโปรแกรมอื่นอยู่ (เช่น Zoom, Teams, LINE หรือแท็บอื่น) ปิดโปรแกรมนั้นแล้วลองใหม่";
    case "OverconstrainedError":
      return "กล้องไม่รองรับความละเอียดหรือกล้องที่เลือก ลองเลือก 640x480 หรือกล้องเริ่มต้น";
    default:
      return `เปิดกล้องไม่ได้: ${e?.message || e}`;
  }
}

// ลองเปิดกล้องตามลำดับ: ค่าที่เลือก -> ไม่บังคับความละเอียด -> กล้องใดก็ได้
export async function openCameraStream({ deviceId, width, height, facing } = {}) {
  const problem = cameraSupportProblem();
  if (problem) throw Object.assign(new Error(problem), { friendly: problem });
  const base = deviceId ? { deviceId: { exact: deviceId } } : facing ? { facingMode: { ideal: facing } } : {};
  const attempts = [
    { ...base, width: { ideal: width }, height: { ideal: height } },
    base,
    true,
  ];
  let lastErr;
  for (const video of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      lastErr = e;
      // ถ้าผู้ใช้ไม่อนุญาต ไม่ต้องลองต่อ
      if (e.name === "NotAllowedError" || e.name === "SecurityError") break;
    }
  }
  throw Object.assign(lastErr, { friendly: explainCameraError(lastErr) });
}
