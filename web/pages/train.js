// เมนู 3: ฝึกสอนโมเดล GRU (train_model.py) ด้วย TensorFlow.js ในเบราว์เซอร์
import { CONFIG } from "../lib/config.js";
import { concatTables, createSequences, toXY, trainTestSplit } from "../lib/dataops.js";
import { FallModel } from "../lib/gru.js";
import { models } from "../lib/store.js";
import { h, logger, download, nextFrame } from "../lib/util.js";
import { loadSessions, pickTrainingFolder } from "./common.js";

const TFJS_URL = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js";

function loadTF() {
  if (window.tf) return Promise.resolve(window.tf);
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = TFJS_URL;
    s.onload = () => res(window.tf);
    s.onerror = () => rej(new Error("โหลด TensorFlow.js ไม่สำเร็จ"));
    document.head.append(s);
  });
}

// แปลงโมเดล TF.js เป็นรูปแบบ JSON เดียวกับ tools/export_web_model.py
async function exportSpec(model, timeSteps, numFeatures) {
  const layers = [];
  for (const layer of model.layers) {
    const cls = layer.getClassName();
    if (cls === "Dropout") continue;
    const w = await Promise.all(layer.getWeights().map((t) => t.array()));
    const cfg = layer.getConfig();
    if (cls === "GRU") {
      layers.push({
        type: "GRU", units: cfg.units, return_sequences: cfg.returnSequences, reset_after: false,
        kernel: w[0], recurrent_kernel: w[1], bias: [w[2], new Array(w[2].length).fill(0)],
      });
    } else if (cls === "Dense") {
      layers.push({ type: "Dense", units: cfg.units, activation: cfg.activation, kernel: w[0], bias: w[1] });
    }
  }
  return { input_shape: [timeSteps, numFeatures], layers, trained_in: "browser", created: new Date().toISOString() };
}

export function render(root) {
  const logEl = h("div", { class: "log" });
  const log = logger(logEl);
  const epochs = h("input", { type: "number", min: "10", max: "200", value: String(CONFIG.EPOCHS) });
  const testSize = h("input", { type: "number", min: "0.1", max: "0.4", step: "0.05", value: "0.2" });
  const btn = h("button", {}, "เริ่มฝึกสอน");
  const progress = h("progress", { max: "1", value: "0" });
  const chart = h("table", { class: "grid small" });
  const after = h("div", { class: "row" });

  btn.addEventListener("click", async () => {
    const E = Number(epochs.value);
    const TS = Number(testSize.value);
    if (!(E >= 10 && E <= 200)) return log("จำนวนรอบต้องอยู่ระหว่าง 10-200", "err");
    if (!(TS >= 0.1 && TS <= 0.4)) return log("สัดส่วนทดสอบต้องอยู่ระหว่าง 0.1-0.4", "err");
    btn.disabled = true;
    logEl.replaceChildren();
    chart.replaceChildren(h("tr", {}, ["Epoch", "loss", "accuracy", "val_loss", "val_accuracy"].map((x) => h("th", {}, x))));
    after.replaceChildren();
    try {
      await train(E, TS);
    } catch (e) {
      log(`[ERROR] ${e.message ?? e}`, "err");
    }
    btn.disabled = false;
  });

  async function train(E, TS) {
    const { folder, label } = await pickTrainingFolder();
    const sessions = (await loadSessions(folder, log)).filter((s) => s.table.length);
    if (!sessions.length) return log("[ERROR] ไม่พบข้อมูลสำหรับฝึกสอน กรุณาเก็บข้อมูลก่อน (เมนู 1)", "err");
    log(`พบไฟล์ข้อมูล${label} ${sessions.length} ไฟล์`);
    const t = concatTables(sessions.map((s) => s.table));
    if (!t.cols.label) return log("[ERROR] ไม่พบคอลัมน์ 'label'", "err");
    log(`รวมข้อมูลทั้งหมด ${t.length} แถว`);
    const { X, y, feats } = toXY(t);
    const T = CONFIG.TIME_STEPS;
    if (X.length <= T) return log(`[ERROR] ข้อมูล ${X.length} เฟรม ไม่พอสร้าง sequence ขนาด ${T} เฟรม`, "err");
    const { Xs, ys } = createSequences(X, y, T);
    log(`จัดกลุ่มเป็น Sequence ละ ${T} เฟรม ได้ ${Xs.length} ชุด (${feats.length} ฟีเจอร์)`);
    const { Xtrain, ytrain, Xtest, ytest } = trainTestSplit(Xs, ys, TS);
    log(`ชุดฝึกสอน ${Xtrain.length} · ชุดทดสอบ ${Xtest.length}`);

    log("กำลังโหลด TensorFlow.js...");
    const tf = await loadTF();
    await tf.ready();
    log(`TensorFlow.js backend: ${tf.getBackend()}`);

    const F = feats.length;
    const model = tf.sequential({
      layers: [
        tf.layers.gru({ units: 64, returnSequences: true, inputShape: [T, F], recurrentActivation: "sigmoid", kernelInitializer: "glorotUniform" }),
        tf.layers.dropout({ rate: 0.2 }),
        tf.layers.gru({ units: 32, recurrentActivation: "sigmoid", kernelInitializer: "glorotUniform" }),
        tf.layers.dropout({ rate: 0.2 }),
        tf.layers.dense({ units: 16, activation: "relu" }),
        tf.layers.dense({ units: 1, activation: "sigmoid" }),
      ],
    });
    model.compile({ optimizer: tf.train.adam(0.001), loss: "binaryCrossentropy", metrics: ["accuracy"] });
    const xTr = tf.tensor3d(Xtrain);
    const yTr = tf.tensor2d(ytrain, [ytrain.length, 1]);
    const xTe = tf.tensor3d(Xtest);
    const yTe = tf.tensor2d(ytest, [ytest.length, 1]);

    log("--- เริ่มฝึกสอน (Training) ---");
    await model.fit(xTr, yTr, {
      epochs: E,
      batchSize: CONFIG.BATCH_SIZE,
      validationData: [xTe, yTe],
      shuffle: true,
      callbacks: {
        onEpochEnd: async (ep, logs) => {
          progress.value = (ep + 1) / E;
          chart.append(h("tr", {}, [ep + 1, logs.loss, logs.acc, logs.val_loss, logs.val_acc].map((v, i) => h("td", { class: "num" }, i ? Number(v).toFixed(4) : v))));
          await nextFrame();
        },
      },
    });

    const [, acc] = model.evaluate(xTe, yTe);
    const testAcc = (await acc.data())[0];
    log(`ความแม่นยำของ AI (Test Accuracy): ${(testAcc * 100).toFixed(2)}%`, "ok");

    const spec = await exportSpec(model, T, F);
    // ตรวจว่าตัวรันโมเดล JS ให้ผลตรงกับ TF.js
    const check = Xtest.slice(0, 5);
    if (check.length) {
      const tfPred = await model.predict(tf.tensor3d(check)).data();
      const jsModel = new FallModel(spec);
      const maxErr = Math.max(...check.map((s, i) => Math.abs(jsModel.predict(s) - tfPred[i])));
      log(`ตรวจสอบตัวรันโมเดลบนหน้าเว็บ: ต่างจาก TF.js สูงสุด ${maxErr.toExponential(2)}`, maxErr < 1e-4 ? "ok" : "warn");
    }
    await models.put("active", spec);
    log("[OK] บันทึกโมเดลสำเร็จ! เมนู 4 และเมนูประเมินผลจะใช้โมเดลนี้ทันที", "ok");
    tf.dispose([xTr, yTr, xTe, yTe]);
    model.dispose();

    after.append(
      h("button", { class: "secondary", onclick: () => download("fall_model.json", JSON.stringify(spec), "application/json") }, "ดาวน์โหลดโมเดล (fall_model.json)"),
      h("span", { class: "muted" }, "แปลงกลับเป็น fall_model.keras ได้ด้วย python tools/web_model_to_keras.py fall_model.json"));
  }

  root.append(
    h("h2", {}, "3. ฝึกสอนโมเดล AI (Model Training)"),
    h("div", { class: "box" },
      h("div", { class: "row" },
        h("label", {}, "จำนวนรอบ (Epochs 10-200) ", epochs),
        h("label", {}, "สัดส่วนชุดทดสอบ (0.1-0.4) ", testSize), btn),
      h("details", {}, h("summary", {}, "คำแนะนำ"),
        h("ul", {},
          h("li", {}, "Epoch น้อย (< 15) เร็วแต่อาจ underfitting · มาก (> 50) แม่นขึ้นแต่ช้าและอาจ overfitting"),
          h("li", {}, "สัดส่วนทดสอบมาตรฐาน 0.2 (ทดสอบ 20%, สอน 80%) แบ่งตามลำดับเวลาแบบไม่สุ่มเหมือนเดิม"),
          h("li", {}, "โครงสร้าง: GRU(64) → Dropout(0.2) → GRU(32) → Dropout(0.2) → Dense(16, relu) → Dense(1, sigmoid)")))),
    progress, chart, logEl, after,
  );
}
