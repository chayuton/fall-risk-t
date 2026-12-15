// กล่องแสดงภาพกล้อง/วิดีโอ พร้อมวาดโครงร่าง (แทน cv2.imshow)
import { CONNECTIONS, TARGET_LANDMARKS } from "./features.js";
import { h } from "./util.js";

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

  async openCamera(deviceId, width, height) {
    this.close();
    const video = { width: { ideal: width }, height: { ideal: height } };
    if (deviceId) video.deviceId = { exact: deviceId };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    this.video.loop = false;
    await this.video.play();
    this.placeholder.hidden = true;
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
        ctx.font = "bold 20px sans-serif";
        ctx.fillStyle = "#ffff00";
        const [lx, ly] = px(23);
        ctx.fillText(`L:${Math.trunc(angles.left)}`, lx + 20, ly);
        ctx.fillStyle = "#ffa500";
        const [rx, ry] = px(24);
        ctx.fillText(`R:${Math.trunc(angles.right)}`, rx - 80, ry);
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
      ctx.font = "bold 22px sans-serif";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.strokeText(status, 24, 40);
      ctx.fillStyle = statusColor;
      ctx.fillText(status, 24, 40);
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

// ฟอร์มเลือกกล้องและความละเอียด (แทน prompt_camera_settings)
export function cameraSettings() {
  const camSel = h("select", {}, h("option", { value: "" }, "กล้องเริ่มต้น"));
  const resSel = h("select", {}, RESOLUTIONS.map(([v, t]) => h("option", { value: v }, t)));
  const refresh = async () => {
    const cams = await listCameras();
    const cur = camSel.value;
    camSel.replaceChildren(h("option", { value: "" }, "กล้องเริ่มต้น"),
      ...cams.map((c, i) => h("option", { value: c.deviceId }, c.label || `กล้อง ${i}`)));
    camSel.value = cur;
  };
  refresh();
  navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
  return {
    el: h("div", { class: "row" }, h("label", {}, "กล้อง ", camSel), h("label", {}, "ความละเอียด ", resSel)),
    get value() {
      const [w, hgt] = resSel.value.split("x").map(Number);
      return { deviceId: camSel.value || undefined, width: w, height: hgt };
    },
    refresh,
  };
}
