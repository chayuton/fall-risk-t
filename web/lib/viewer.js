// กล่องแสดงภาพกล้อง/วิดีโอ พร้อมวาดโครงร่าง (แทน cv2.imshow)
import { CONNECTIONS, TARGET_LANDMARKS } from "./features.js";
import { h } from "./util.js";
import { loadPrefs, openCameraStream, savePrefs } from "./camera.js";

export class Viewer {
  constructor() {
    this.video = h("video", { playsinline: true, muted: true });
    this.video.muted = true;
    this.canvas = h("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.placeholder = h("div", { class: "placeholder" }, "ยังไม่ได้เปิดกล้องหรือวิดีโอ");
    this.el = h("div", { class: "viewer" }, this.video, this.canvas, this.placeholder);
    this.stream = null;
    this.objectUrl = null;
  }

  // opts: { deviceId, width, height, facing, mirror }
  async openCamera(opts = {}) {
    this.close();
    this.placeholder.textContent = "กำลังขอสิทธิ์ใช้กล้อง... (กด \"อนุญาต\" ถ้าเบราว์เซอร์ถาม)";
    try {
      this.stream = await openCameraStream(opts);
    } catch (e) {
      this.placeholder.textContent = e.friendly || String(e);
      throw e;
    }
    this.video.srcObject = this.stream;
    this.video.loop = false;
    await this.video.play();
    this.setMirror(!!opts.mirror);
    this.placeholder.hidden = true;
    const s = this.stream.getVideoTracks()[0]?.getSettings?.() || {};
    this.info = { label: this.stream.getVideoTracks()[0]?.label || "กล้อง", width: s.width || this.video.videoWidth, height: s.height || this.video.videoHeight };
    // ถ้ากล้องถูกถอดหรือหยุดกลางคัน
    this.stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      this.placeholder.hidden = false;
      this.placeholder.textContent = "การเชื่อมต่อกล้องหลุด กรุณาเปิดกล้องอีกครั้ง";
    });
    return this.info;
  }

  setMirror(on) {
    this.el.classList.toggle("mirror", on);
  }

  async openFile(file, { loop = false, autoplay = true } = {}) {
    this.close();
    this.objectUrl = URL.createObjectURL(file);
    this.video.src = this.objectUrl;
    this.video.loop = loop;
    await new Promise((res, rej) => {
      this.video.onloadeddata = res;
      this.video.onerror = () => rej(new Error(`เปิดไฟล์วิดีโอ '${file.name}' ไม่ได้`));
    });
    if (autoplay) await this.video.play();
    this.placeholder.hidden = true;
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.srcObject = null;
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.setMirror(false);
    this.placeholder.textContent = "ยังไม่ได้เปิดกล้องหรือวิดีโอ";
    this.placeholder.hidden = false;
  }

  get ready() {
    return this.video.readyState >= 2;
  }

  // วาดจุด/เส้น และข้อความเพิ่มเติม (เหมือน PoseEstimator.process_frame + putText)
  draw(points, { status, statusColor = "#ff3b30", angles, bbox, bboxColor } = {}) {
    const W = (this.canvas.width = this.video.videoWidth || 640);
    const H = (this.canvas.height = this.video.videoHeight || 480);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const px = (i) => [points.norm[i][0] * W, points.norm[i][1] * H];
    if (points) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgb(0,200,255)";
      for (const [a, b] of CONNECTIONS) {
        if (!(a in points.norm) || !(b in points.norm)) continue;
        ctx.beginPath();
        ctx.moveTo(...px(a));
        ctx.lineTo(...px(b));
        ctx.stroke();
      }
      ctx.fillStyle = "rgb(0,255,0)";
      for (const i of TARGET_LANDMARKS) {
        if (!(i in points.norm)) continue;
        ctx.beginPath();
        ctx.arc(...px(i), 7, 0, Math.PI * 2);
        ctx.fill();
      }
      if (angles && 23 in points.norm && 24 in points.norm) {
        const mir = this.el.classList.contains("mirror");
        const text = (t, x, y) => {
          ctx.save();
          if (mir) { ctx.translate(x, y); ctx.scale(-1, 1); ctx.fillText(t, 0, 0); } else ctx.fillText(t, x, y);
          ctx.restore();
        };
        ctx.font = "bold 20px sans-serif";
        ctx.fillStyle = "#ffff00";
        const [lx, ly] = px(23);
        text(`L:${Math.trunc(angles.left)}`, lx + 20, ly);
        ctx.fillStyle = "#ffa500";
        const [rx, ry] = px(24);
        text(`R:${Math.trunc(angles.right)}`, rx - 80, ry);
      }
      if (bbox) {
        const xs = Object.values(points.norm).map((p) => p[0] * W);
        const ys = Object.values(points.norm).map((p) => p[1] * H);
        if (xs.length) {
          const x1 = Math.max(0, Math.min(...xs) - 50);
          const x2 = Math.min(W, Math.max(...xs) + 50);
          const y1 = Math.max(0, Math.min(...ys) - 100);
          const y2 = Math.min(H, Math.max(...ys) + 50);
          ctx.lineWidth = 2;
          ctx.strokeStyle = bboxColor || "#22c55e";
          ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        }
      }
    }
    if (status) {
      ctx.save();
      if (this.el.classList.contains("mirror")) { ctx.translate(W, 0); ctx.scale(-1, 1); }
      ctx.font = "bold 22px sans-serif";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.strokeText(status, 24, 40);
      ctx.fillStyle = statusColor;
      ctx.fillText(status, 24, 40);
      ctx.restore();
    }
  }
}

// รายการกล้องในเครื่อง (แทน Camera Index)
export async function listCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "videoinput");
  } catch {
    return [];
  }
}

export const RESOLUTIONS = [
  ["640x480", "640x480 (แนะนำ - ประมวลผลเร็วที่สุด/ดีสำหรับ AI)"],
  ["1280x720", "1280x720 (HD)"],
  ["1920x1080", "1920x1080 (Full HD)"],
];

// ฟอร์มเลือกกล้อง ความละเอียด กล้องหน้า/หลัง และภาพกระจก (แทน prompt_camera_settings) จำค่าที่เลือกไว้
export function cameraSettings(viewer) {
  const prefs = loadPrefs();
  const camSel = h("select", {}, h("option", { value: "" }, "กล้องเริ่มต้น"));
  const resSel = h("select", {}, RESOLUTIONS.map(([v, t]) => h("option", { value: v }, t)));
  resSel.value = `${prefs.width}x${prefs.height}`;
  if (!resSel.value) resSel.value = "640x480";
  const facingSel = h("select", {}, h("option", { value: "user" }, "กล้องหน้า"), h("option", { value: "environment" }, "กล้องหลัง"));
  facingSel.value = prefs.facing;
  const mirrorChk = h("input", { type: "checkbox" });
  mirrorChk.checked = !!prefs.mirror;
  const info = h("span", { class: "muted" });
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const facingLabel = h("label", { hidden: !isMobile }, "ด้านกล้อง ", facingSel);

  const persist = () => {
    const [w, hgt] = resSel.value.split("x").map(Number);
    savePrefs({ deviceId: camSel.value || undefined, width: w, height: hgt, facing: facingSel.value, mirror: mirrorChk.checked });
  };
  [camSel, resSel, facingSel].forEach((el) => el.addEventListener("change", persist));
  mirrorChk.addEventListener("change", () => { persist(); viewer?.setMirror(mirrorChk.checked && !!viewer.stream); });

  const refresh = async () => {
    const cams = await listCameras();
    const want = camSel.value || prefs.deviceId || "";
    camSel.replaceChildren(h("option", { value: "" }, "กล้องเริ่มต้น"),
      ...cams.map((c, i) => h("option", { value: c.deviceId }, c.label || `กล้อง ${i + 1}`)));
    camSel.value = cams.some((c) => c.deviceId === want) ? want : "";
    // ซ่อนตัวเลือกกล้องถ้ามีกล้องเดียว
    camLabel.hidden = cams.length <= 1;
  };
  const camLabel = h("label", {}, "กล้อง ", camSel);
  refresh();
  navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
  return {
    el: h("div", { class: "row" }, camLabel, facingLabel, h("label", {}, "ความละเอียด ", resSel),
      h("label", { class: "check" }, mirrorChk, " ภาพกระจก"), info),
    get value() {
      const [w, hgt] = resSel.value.split("x").map(Number);
      return { deviceId: camSel.value || undefined, width: w, height: hgt, facing: isMobile && !camSel.value ? facingSel.value : undefined, mirror: mirrorChk.checked };
    },
    showInfo(i) {
      info.textContent = i ? `ใช้งาน: ${i.label} (${i.width}x${i.height})` : "";
    },
    refresh,
  };
}
