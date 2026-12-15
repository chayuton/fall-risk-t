// คำนวณฟีเจอร์ให้ตรงกับฝั่ง Python (core/angle_calculator.py และ core/pose_estimator.py)

export const TARGET_LANDMARKS = [11, 12, 23, 24, 25, 26];
export const CONNECTIONS = [
  [11, 12], [11, 23], [12, 24],
  [23, 24], [23, 25], [24, 26],
];

// จุดเพิ่มเติมสำหรับแสดงมุมเข่าและไหล่เท่านั้น (ศอก 13/14, ข้อเท้า 27/28)
// ไม่ใช้เป็นฟีเจอร์ของโมเดล จึงไม่กระทบรูปแบบ CSV หรือโมเดลที่เทรนไว้
export const DISPLAY_LANDMARKS = [13, 14, 27, 28];
export const DISPLAY_CONNECTIONS = [[11, 13], [12, 14], [25, 27], [26, 28]];

// มุม 3 มิติ a-b-c (องศา) เหมือน AngleCalculator.calculate_angle_3d
export function angle3d(a, b, c) {
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const nu = Math.hypot(...u);
  const nv = Math.hypot(...v);
  if (nu === 0 || nv === 0) return 180;
  let cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv);
  cos = Math.min(1, Math.max(-1, cos));
  return (Math.acos(cos) * 180) / Math.PI;
}

// พิกัดสัมพัทธ์กับกึ่งกลางสะโพก หารด้วยความยาวลำตัว เหมือน get_relative_features
// dims = 3 -> (x, y, z) 18 ค่า, dims = 2 -> (x, y) 12 ค่า
export function relativeFeatures(norm, dims = 3) {
  const mid = (i, j) => [0, 1, 2].map((k) => (norm[i][k] + norm[j][k]) / 2);
  const hc = mid(23, 24);
  const sc = mid(11, 12);
  let torso = Math.hypot(sc[0] - hc[0], sc[1] - hc[1], sc[2] - hc[2]);
  if (torso === 0) torso = 1;
  const out = [];
  for (const idx of TARGET_LANDMARKS) {
    for (let k = 0; k < dims; k++) out.push((norm[idx][k] - hc[k]) / torso);
  }
  return out;
}

// แปลงผลจาก MediaPipe เป็นจุดที่มองเห็นได้ (visibility > 0.5) เหมือน PoseEstimator.process_frame
export function extractPoints(result) {
  const norm = {};
  const world = {};
  const lms = result?.landmarks?.[0];
  if (!lms) return null;
  const wlms = result.worldLandmarks?.[0];
  const extra = { norm: {}, world: {} };
  for (const idx of [...TARGET_LANDMARKS, ...DISPLAY_LANDMARKS]) {
    const lm = lms[idx];
    if (lm && (lm.visibility ?? 1) > 0.5) {
      const w = wlms?.[idx];
      const dst = TARGET_LANDMARKS.includes(idx) ? { norm, world } : extra;
      dst.norm[idx] = [lm.x, lm.y, lm.z];
      dst.world[idx] = w ? [w.x, w.y, w.z] : [lm.x, lm.y, lm.z];
    }
  }
  return { norm, world, extra };
}

// ตำแหน่งจุด (norm หรือ world) รวมจุดเพิ่มเติมสำหรับแสดงผล
export function pointOf(points, idx, space = "norm") {
  return points?.[space]?.[idx] ?? points?.extra?.[space]?.[idx];
}

// มุมข้อต่อสำหรับแสดงผล (องศา) ค่าไหนคำนวณไม่ได้เพราะมองไม่เห็นจุดจะเป็น null
//  สะโพก = ไหล่-สะโพก-เข่า (ค่าเดียวกับ left_angle/right_angle ใน CSV)
//  เข่า  = สะโพก-เข่า-ข้อเท้า (ยืดตรงใกล้ 180)
//  ไหล่  = ศอก-ไหล่-สะโพก (แขนแนบลำตัวใกล้ 0 ยกแขนขึ้นค่าเพิ่ม)
export const JOINT_ANGLES = {
  hipL: [11, 23, 25], hipR: [12, 24, 26],
  kneeL: [23, 25, 27], kneeR: [24, 26, 28],
  shoulderL: [13, 11, 23], shoulderR: [14, 12, 24],
};

export function jointAngles(points) {
  const out = {};
  for (const [name, [a, b, c]] of Object.entries(JOINT_ANGLES)) {
    const pa = pointOf(points, a, "world");
    const pb = pointOf(points, b, "world");
    const pc = pointOf(points, c, "world");
    out[name] = pa && pb && pc ? angle3d(pa, pb, pc) : null;
  }
  return out;
}

export function isValidPose(points) {
  return !!points && TARGET_LANDMARKS.every((k) => k in points.norm && k in points.world);
}

// ฟีเจอร์รายเฟรมตามจำนวนที่โมเดลต้องการ
//  20 = มุม 2 ค่า + (x,y,z) 6 จุด  -> ตรงกับ collect_data.py ปัจจุบัน
//  14 = มุม 2 ค่า + (x,y) 6 จุด    -> โมเดลรุ่นเก่า (เดาจากขนาด input)
export function frameFeatures(points, numFeatures) {
  const left = angle3d(points.world[11], points.world[23], points.world[25]);
  const right = angle3d(points.world[12], points.world[24], points.world[26]);
  const base = [left / 180, right / 180];
  if (numFeatures === 20) return { left, right, features: base.concat(relativeFeatures(points.norm, 3)) };
  if (numFeatures === 14) return { left, right, features: base.concat(relativeFeatures(points.norm, 2)) };
  throw new Error(`ยังไม่รองรับโมเดลที่ใช้ ${numFeatures} ฟีเจอร์`);
}
