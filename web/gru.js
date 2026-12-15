// ตัวรันโมเดล GRU + Dense แบบ JavaScript ล้วน (ไม่ต้องใช้ TensorFlow)
// รองรับไฟล์ที่ได้จาก tools/export_web_model.py ซึ่งแปลงมาจาก Keras 3 (GRU reset_after=True)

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
  const [bIn, bRec] = layer.bias;
  let h = new Float64Array(u);
  const outputs = [];
  for (const x of seq) {
    const xk = matVec(x, layer.kernel);
    const hk = matVec(h, layer.recurrent_kernel);
    const next = new Float64Array(u);
    for (let j = 0; j < u; j++) {
      const z = sigmoid(xk[j] + bIn[j] + hk[j] + bRec[j]);
      const r = sigmoid(xk[u + j] + bIn[u + j] + hk[u + j] + bRec[u + j]);
      const hh = Math.tanh(xk[2 * u + j] + bIn[2 * u + j] + r * (hk[2 * u + j] + bRec[2 * u + j]));
      next[j] = z * h[j] + (1 - z) * hh;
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
