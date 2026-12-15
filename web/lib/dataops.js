// ตรรกะการประมวลผลข้อมูล พอร์ตมาจาก normalize_data.py, balance_dataset.py,
// check_balance.py, analyze_features.py, train_model.py และ evaluate_model.py
import { CONFIG, LANDMARK_COLS, METADATA_COLS } from "./config.js";
import { angle3d } from "./features.js";
import { cloneTable, parseCSV, toTable } from "./csv.js";
import { mean, median, randn, std } from "./util.js";

export const readTable = (text) => toTable(parseCSV(text));

// ---------- normalize_data.py ----------

export function detectOutliers(t, jumpThreshold = CONFIG.JUMP_THRESHOLD, distanceThreshold = CONFIG.OUTLIER_DISTANCE_THRESHOLD) {
  const n = t.length;
  const isOutlier = new Array(n).fill(false);
  if (n === 0) return isOutlier;
  const cx = t.cols.x23.map((v, i) => (v + t.cols.x24[i]) / 2);
  const medianX = median(cx);
  for (let i = 0; i < n; i++) if (Math.abs(cx[i] - medianX) > distanceThreshold) isOutlier[i] = true;

  let i = 1;
  while (i < n) {
    const jump = Math.abs(cx[i] - cx[i - 1]);
    if (jump > jumpThreshold) {
      if (Math.abs(cx[i] - medianX) > Math.abs(cx[i - 1] - medianX) && Math.abs(cx[i] - medianX) > 0.05) {
        const runStart = i;
        let runEnd = n;
        for (let j = i + 1; j < n; j++) {
          if (Math.abs(cx[j] - cx[j - 1]) > jumpThreshold) {
            if (Math.abs(cx[j] - medianX) < Math.abs(cx[j - 1] - medianX) && Math.abs(cx[j] - medianX) < distanceThreshold) {
              runEnd = j;
              break;
            }
          }
        }
        for (let k = runStart; k < runEnd; k++) isOutlier[k] = true;
        i = runEnd;
        continue;
      }
    }
    i++;
  }
  return isOutlier;
}

// เหมือน pandas interpolate(method="linear", limit_direction="both")
export function interpolateLinear(arr) {
  const out = arr.slice();
  const valid = [];
  out.forEach((v, i) => !Number.isNaN(v) && valid.push(i));
  if (!valid.length) return out;
  for (let i = 0; i < valid[0]; i++) out[i] = out[valid[0]];
  const last = valid[valid.length - 1];
  for (let i = last + 1; i < out.length; i++) out[i] = out[last];
  for (let k = 0; k < valid.length - 1; k++) {
    const a = valid[k];
    const b = valid[k + 1];
    for (let i = a + 1; i < b; i++) out[i] = out[a] + ((out[b] - out[a]) * (i - a)) / (b - a);
  }
  return out;
}

export function recalculateAngles(t) {
  const w = CONFIG.CAMERA_WIDTH;
  const hgt = CONFIG.CAMERA_HEIGHT;
  const c = t.cols;
  const p = (idx, i) => [c[`x${idx}`][i] * w, c[`y${idx}`][i] * hgt, c[`z${idx}`][i] * w];
  if (!c.left_angle) { t.header.push("left_angle"); c.left_angle = new Array(t.length); }
  if (!c.right_angle) { t.header.push("right_angle"); c.right_angle = new Array(t.length); }
  for (let i = 0; i < t.length; i++) {
    c.left_angle[i] = angle3d(p(11, i), p(23, i), p(25, i)) / 180;
    c.right_angle[i] = angle3d(p(12, i), p(24, i), p(26, i)) / 180;
  }
}

// คืนค่า { ok, flagged, table, message }
export function cleanSession(t) {
  if (t.length === 0) return { ok: false, flagged: 0, message: "ไฟล์ว่างเปล่า" };
  const missing = LANDMARK_COLS.filter((c) => !(c in t.cols));
  if (missing.length) return { ok: false, flagged: 0, message: `โครงสร้างไฟล์ไม่ถูกต้อง ขาดคอลัมน์: ${missing.join(", ")}` };
  const isOutlier = detectOutliers(t);
  const flagged = isOutlier.filter(Boolean).length;
  if (flagged === t.length) return { ok: false, flagged: 0, message: "พบ Outlier 100% (ตรวจจับแต่คนอื่นตลอดทั้งไฟล์) - ข้ามไฟล์นี้" };
  const out = cloneTable(t);
  if (flagged > 0) {
    for (const col of LANDMARK_COLS) {
      const arr = out.cols[col].map((v, i) => (isOutlier[i] ? NaN : v));
      out.cols[col] = interpolateLinear(arr);
    }
    recalculateAngles(out);
  }
  return { ok: true, flagged, table: out };
}

// ---------- balance_dataset.py ----------

export function jitterCoordinates(t, sigma = CONFIG.JITTER_SIGMA) {
  const out = cloneTable(t);
  for (const col of LANDMARK_COLS) out.cols[col] = out.cols[col].map((v) => v + randn() * sigma);
  return out;
}

export function scaleCoordinates(t, maxScale = CONFIG.SCALE_RANGE) {
  const out = cloneTable(t);
  const scale = 1 - maxScale + Math.random() * 2 * maxScale;
  const c = t.cols;
  const cx = c.x23.map((v, i) => (v + c.x24[i]) / 2);
  const cy = c.y23.map((v, i) => (v + c.y24[i]) / 2);
  const cz = c.z23.map((v, i) => (v + c.z24[i]) / 2);
  for (const tg of CONFIG.TARGET_LANDMARKS) {
    out.cols[`x${tg}`] = out.cols[`x${tg}`].map((v, i) => cx[i] + scale * (v - cx[i]));
    out.cols[`y${tg}`] = out.cols[`y${tg}`].map((v, i) => cy[i] + scale * (v - cy[i]));
    out.cols[`z${tg}`] = out.cols[`z${tg}`].map((v, i) => cz[i] + scale * (v - cz[i]));
  }
  return out;
}

export function countLabels(t) {
  const lab = t.cols.label || [];
  let normal = 0;
  let fall = 0;
  for (const v of lab) {
    if (v === 0) normal++;
    else if (v === 1) fall++;
  }
  return { normal, fall };
}

// sessions: [{ name, table }] -> { ratio, minorityClass, neededFrames, targets, normalFrames, fallFrames }
export function balancePlan(sessions) {
  let normalFrames = 0;
  let fallFrames = 0;
  const normalSessions = [];
  const fallSessions = [];
  for (const s of sessions) {
    const { normal, fall } = countLabels(s.table);
    normalFrames += normal;
    fallFrames += fall;
    if (normal > 0) normalSessions.push(s);
    if (fall > 0) fallSessions.push(s);
  }
  let minorityClass = null;
  let ratio = 1;
  let neededFrames = 0;
  let targets = [];
  if (normalFrames > fallFrames) {
    minorityClass = 1;
    ratio = normalFrames > 0 ? fallFrames / normalFrames : 0;
    neededFrames = Math.trunc(normalFrames * 0.9) - fallFrames;
    targets = fallSessions;
  } else if (fallFrames > normalFrames) {
    minorityClass = 0;
    ratio = fallFrames > 0 ? normalFrames / fallFrames : 0;
    neededFrames = Math.trunc(fallFrames * 0.9) - normalFrames;
    targets = normalSessions;
  }
  return { normalFrames, fallFrames, minorityClass, ratio, neededFrames, targets };
}

export function augmentSession(t) {
  const out = scaleCoordinates(jitterCoordinates(t)); // translate_coordinates ไม่เปลี่ยนค่าใดๆ
  recalculateAngles(out);
  return out;
}

// ---------- analyze_features.py ----------

export function featureColumns(t) {
  return t.header.filter((h) => !METADATA_COLS.includes(h) && h !== "label");
}

export function concatTables(tables) {
  if (!tables.length) return null;
  const header = tables[0].header.slice();
  const cols = {};
  for (const h of header) cols[h] = [];
  for (const t of tables) for (const h of header) cols[h].push(...(t.cols[h] || new Array(t.length).fill(NaN)));
  return { header, cols, length: cols[header[0]].length };
}

export function featureStatistics(t) {
  const feats = featureColumns(t);
  const lab = t.cols.label;
  const has0 = lab.includes(0);
  const has1 = lab.includes(1);
  const rows = feats.map((f) => {
    const v0 = [];
    const v1 = [];
    t.cols[f].forEach((v, i) => {
      if (Number.isNaN(v)) return;
      if (lab[i] === 0) v0.push(v);
      else if (lab[i] === 1) v1.push(v);
    });
    const m0 = has0 ? mean(v0) : NaN;
    const m1 = has1 ? mean(v1) : NaN;
    return {
      feature: f,
      normalMean: m0,
      normalStd: has0 ? std(v0) : NaN,
      fallMean: m1,
      fallStd: has1 ? std(v1) : NaN,
      diff: Math.abs(m0 - m1),
    };
  });
  // pandas sort_values วาง NaN ไว้ท้าย
  rows.sort((a, b) => (Number.isNaN(a.diff) ? 1 : Number.isNaN(b.diff) ? -1 : b.diff - a.diff));
  return { rows, labels: [has0 && 0, has1 && 1].filter((x) => x !== false) };
}

// ---------- train_model.py / evaluate_model.py ----------

export function toXY(t) {
  const feats = featureColumns(t);
  const X = [];
  const y = [];
  for (let i = 0; i < t.length; i++) {
    X.push(feats.map((f) => t.cols[f][i]));
    y.push(t.cols.label[i]);
  }
  return { X, y, feats };
}

export function createSequences(X, y, timeSteps) {
  const Xs = [];
  const ys = [];
  for (let i = 0; i < X.length - timeSteps; i++) {
    Xs.push(X.slice(i, i + timeSteps));
    ys.push(y[i + timeSteps]);
  }
  return { Xs, ys };
}

// เหมือน sklearn train_test_split(shuffle=False)
export function trainTestSplit(Xs, ys, testSize) {
  const nTest = Math.ceil(Xs.length * testSize);
  const nTrain = Xs.length - nTest;
  return {
    Xtrain: Xs.slice(0, nTrain), ytrain: ys.slice(0, nTrain),
    Xtest: Xs.slice(nTrain), ytest: ys.slice(nTrain),
  };
}

export function classificationReport(yTrue, yPred) {
  const classes = [0, 1].filter((c) => yTrue.includes(c) || yPred.includes(c));
  const cm = { tn: 0, fp: 0, fn: 0, tp: 0 };
  yTrue.forEach((t, i) => {
    const p = yPred[i];
    if (t === 0 && p === 0) cm.tn++;
    else if (t === 0 && p === 1) cm.fp++;
    else if (t === 1 && p === 0) cm.fn++;
    else if (t === 1 && p === 1) cm.tp++;
  });
  const per = classes.map((c) => {
    const tp = yTrue.filter((t, i) => t === c && yPred[i] === c).length;
    const predC = yPred.filter((p) => p === c).length;
    const trueC = yTrue.filter((t) => t === c).length;
    const precision = predC ? tp / predC : 0;
    const recall = trueC ? tp / trueC : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { cls: c, precision, recall, f1, support: trueC };
  });
  const total = yTrue.length;
  const accuracy = total ? yTrue.filter((t, i) => t === yPred[i]).length / total : 0;
  const avg = (k, w) => {
    const sw = w ? per.reduce((s, r) => s + r.support, 0) : per.length;
    return per.reduce((s, r) => s + r[k] * (w ? r.support : 1), 0) / (sw || 1);
  };
  return {
    cm, per, accuracy, total,
    macro: { precision: avg("precision"), recall: avg("recall"), f1: avg("f1") },
    weighted: { precision: avg("precision", true), recall: avg("recall", true), f1: avg("f1", true) },
  };
}
