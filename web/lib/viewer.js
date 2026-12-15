// กล่องแสดงภาพกล้อง/วิดีโอ พร้อมวาดโครงร่าง (แทน cv2.imshow)
import { CONNECTIONS, TARGET_LANDMARKS, DISPLAY_CONNECTIONS, DISPLAY_LANDMARKS, pointOf } from "./features.js";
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
  // joints = ผลจาก jointAngles() ใช้แสดงมุมเข่าและไหล่ซ้าย/ขวาบนภาพ
  draw(points, { status, statusColor = "#ff3b30", angles, joints, bbox, bboxColor } = {}) {
    const W = (this.canvas.width = this.video.videoWidth || 640);
    const H = (this.canvas.height = this.video.videoHeight || 480);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const has = (i) => !!pointOf(points, i);
    const px = (i) => { const p = pointOf(points, i); return [p[0] * W, p[1] * H]; };
    if (points) {
      const line = (pairs, color, width) => {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        for (const [a, b] of pairs) {
          if (!has(a) || !has(b)) continue;
          ctx.beginPath();
          ctx.moveTo(...px(a));
          ctx.lineTo(...px(b));
          ctx.stroke();
        }
      };
      const dots = (ids, color, r) => {
        ctx.fillStyle = color;
        for (const i of ids) {
          if (!has(i)) continue;
          ctx.beginPath();
          ctx.arc(...px(i), r, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      // แขนท่อนบนและหน้าแข้ง (ใช้แสดงมุมเท่านั้น) วาดจางกว่าโครงที่ใช้กับโมเดล
      if (joints) {
        line(DISPLAY_CONNECTIONS, "rgba(200,200,255,0.75)", 2);
        dots(DISPLAY_LANDMARKS, "rgba(200,200,255,0.9)", 5);
      }
      line(CONNECTIONS, "rgb(0,200,255)", 3);
      dots(TARGET_LANDMARKS, "rgb(0,255,0)", 7);

      // ข้อความบนภาพ: คิดตำแหน่งเป็นพิกัดบนจอ (หลังกลับภาพกระจกแล้ว) ให้อ่านได้ปกติเสมอ
      const mir = this.el.classList.contains("mirror");
      // ปรับขนาดตัวอักษรตามขนาดที่แสดงจริง วิดีโอความละเอียดสูงที่ถูกย่อจะได้ยังอ่านออก (~16px บนจอ)
      const k = Math.max(1, W / (this.canvas.clientWidth || W));
      ctx.font = `bold ${Math.round(16 * k)}px sans-serif`;
      const screenX = (i) => (mir ? W - px(i)[0] : px(i)[0]);
      const text = (t, sx, y, color) => {
        ctx.save();
        if (mir) { ctx.translate(W - sx, y); ctx.scale(-1, 1); } else ctx.translate(sx, y);
        ctx.lineWidth = 4 * k;
        ctx.strokeStyle = "rgba(0,0,0,0.75)";
        ctx.strokeText(t, 0, 0);
        ctx.fillStyle = color;
        ctx.fillText(t, 0, 0);
        ctx.restore();
      };
      // วางข้อความไว้ด้านนอกลำตัว: จุดที่อยู่ขวากว่าบนจอ ข้อความไปทางขวา อีกจุดไปทางซ้าย
      const pair = (li, ri, lt, rt) => {
        const outer = has(li) && has(ri) ? (screenX(li) >= screenX(ri) ? li : ri) : null;
        for (const [i, t, color] of [[li, lt, "#ffff00"], [ri, rt, "#ffa500"]]) {
          if (t == null || !has(i)) continue;
          const w = ctx.measureText(t).width;
          const toRight = outer == null ? i === li : i === outer;
          text(t, toRight ? screenX(i) + 12 * k : screenX(i) - 12 * k - w, px(i)[1] + 6 * k, color);
        }
      };
      if (angles && has(23) && has(24)) pair(23, 24, `L:${Math.trunc(angles.left)}`, `R:${Math.trunc(angles.right)}`);
      if (joints) {
        const t = (name, side, v) => (v == null ? null : `${name} ${side}:${Math.round(v)}`);
        pair(25, 26, t("Knee", "L", joints.kneeL), t("Knee", "R", joints.kneeR));
        pair(11, 12, t("Sh", "L", joints.shoulderL), t("Sh", "R", joints.shoulderR));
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

// แผงตัวเลขมุมข้อต่อ ซ้าย/ขวา (สะโพก เข่า ไหล่) ใช้ในหน้าเก็บข้อมูลและหน้าตรวจจับสด
export function jointAnglePanel() {
  const rows = [
    ["มุมสะโพก", "hipL", "hipR"],
    ["มุมเข่า", "kneeL", "kneeR"],
    ["มุมไหล่", "shoulderL", "shoulderR"],
  ];
  const cells = {};
  const td = (key) => (cells[key] = h("td", { class: "num" }, "–"));
  const el = h("table", { class: "angles" },
    h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "ซ้าย"), h("th", {}, "ขวา"))),
    h("tbody", {}, rows.map(([name, l, r]) => h("tr", {}, h("th", {}, name), td(l), td(r)))));
  return {
    el,
    update(j) {
      for (const k of Object.keys(cells)) cells[k].textContent = j?.[k] == null ? "–" : `${j[k].toFixed(1)}°`;
    },
  };
}
