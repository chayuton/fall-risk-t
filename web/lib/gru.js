// ตัวรันโมเดล GRU + Dense แบบ JavaScript ล้วน (ไม่ต้องใช้ TensorFlow)
// รองรับไฟล์ที่ได้จาก tools/export_web_model.py (Keras 3, GRU reset_after=True)
// และโมเดลที่เทรนในเบราว์เซอร์ด้วย TensorFlow.js (GRU reset_after=false)

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const ACT = {
  linear: (x) => x,
  relu: (x) => (x > 0 ? x : 0),
  sigmoid,
  tanh: Math.tanh,
};

function matVec(vec, mat) {
  // vec: [n], mat: [n][m] -> [m]
  const m = mat[0].length;
  const out = new Float64Array(m);
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    if (v === 0) continue;
    const row = mat[i];
    for (let j = 0; j < m; j++) out[j] += v * row[j];
  }
  return out;
}

function runGRU(layer, seq) {
  const u = layer.units;
  const resetAfter = layer.reset_after !== false;
  const [bIn, bRec] = layer.bias.length === 2 ? layer.bias : [layer.bias, new Array(3 * u).fill(0)];
  const U = layer.recurrent_kernel;
  let h = new Float64Array(u);
  const outputs = [];
  for (const x of seq) {
    const xk = matVec(x, layer.kernel);
    const hk = matVec(h, U);
    const next = new Float64Array(u);
    const r_ = new Float64Array(u);
    const z_ = new Float64Array(u);
    for (let j = 0; j < u; j++) {
      const z = sigmoid(xk[j] + bIn[j] + hk[j] + bRec[j]);
      const r = sigmoid(xk[u + j] + bIn[u + j] + hk[u + j] + bRec[u + j]);
      r_[j] = r;
      z_[j] = z;
    }
    let recH;
    if (!resetAfter) {
      // TF.js: hh = tanh(Wx + b + (r * h) U_h)
      const rh = new Float64Array(u);
      for (let j = 0; j < u; j++) rh[j] = r_[j] * h[j];
      recH = new Float64Array(u);
      for (let i = 0; i < u; i++) {
        if (rh[i] === 0) continue;
        const row = U[i];
        for (let j = 0; j < u; j++) recH[j] += rh[i] * row[2 * u + j];
      }
    }
    for (let j = 0; j < u; j++) {
      const hh = resetAfter
        ? Math.tanh(xk[2 * u + j] + bIn[2 * u + j] + r_[j] * (hk[2 * u + j] + bRec[2 * u + j]))
        : Math.tanh(xk[2 * u + j] + bIn[2 * u + j] + recH[j]);
      next[j] = z_[j] * h[j] + (1 - z_[j]) * hh;
    }
    h = next;
    outputs.push(h);
  }
  return layer.return_sequences ? outputs : h;
}

function runDense(layer, x) {
  const y = matVec(x, layer.kernel);
  const act = ACT[layer.activation];
  if (!act) throw new Error(`ไม่รองรับ activation: ${layer.activation}`);
  for (let j = 0; j < y.length; j++) y[j] = act(y[j] + layer.bias[j]);
  return y;
}

export class FallModel {
  constructor(spec) {
    this.spec = spec;
    this.timeSteps = spec.input_shape[0];
    this.numFeatures = spec.input_shape[1];
  }

  static async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`โหลดโมเดลไม่สำเร็จ (${res.status})`);
    return new FallModel(await res.json());
  }

  // sequence: array ขนาด [timeSteps][numFeatures] -> ความน่าจะเป็น 0..1
  predict(sequence) {
    let x = sequence;
    for (const layer of this.spec.layers) {
      x = layer.type === "GRU" ? runGRU(layer, x) : runDense(layer, x);
    }
    return x[0];
  }
}
