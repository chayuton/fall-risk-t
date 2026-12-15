"""
แปลงโมเดล Keras (assets/fall_model.keras) เป็นไฟล์ JSON สำหรับเว็บ (web/models/fall_model.json)

เว็บเวอร์ชันคำนวณ GRU เองด้วย JavaScript จึงไม่ต้องพึ่ง TensorFlow บนเซิร์ฟเวอร์
รันใหม่ทุกครั้งที่เทรนโมเดลใหม่:

    pip install h5py numpy
    python tools/export_web_model.py
"""
import json
import os
import sys
import zipfile
import tempfile

import h5py

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE_DIR, "assets", "fall_model.keras")
DST = os.path.join(BASE_DIR, "web", "models", "fall_model.json")

SUPPORTED = {"InputLayer", "GRU", "Dropout", "Dense"}


def main(src=SRC, dst=DST):
    with zipfile.ZipFile(src) as zf:
        cfg = json.loads(zf.read("config.json"))
        with tempfile.TemporaryDirectory() as tmp:
            zf.extract("model.weights.h5", tmp)
            weights = h5py.File(os.path.join(tmp, "model.weights.h5"), "r")

            layers_out = []
            input_shape = None
            for layer in cfg["config"]["layers"]:
                cls, lc = layer["class_name"], layer["config"]
                if cls not in SUPPORTED:
                    sys.exit(f"[ERROR] ยังไม่รองรับเลเยอร์ประเภท {cls}")
                if cls == "InputLayer":
                    input_shape = lc["batch_shape"][1:]
                elif cls == "Dropout":
                    continue  # ไม่มีผลตอนทำนายผล
                elif cls == "GRU":
                    if not lc.get("reset_after", True):
                        sys.exit("[ERROR] รองรับเฉพาะ GRU แบบ reset_after=True")
                    g = weights[f"layers/{lc['name']}/cell/vars"]
                    layers_out.append({
                        "type": "GRU",
                        "units": lc["units"],
                        "return_sequences": lc["return_sequences"],
                        "kernel": g["0"][()].tolist(),
                        "recurrent_kernel": g["1"][()].tolist(),
                        "bias": g["2"][()].tolist(),
                    })
                elif cls == "Dense":
                    d = weights[f"layers/{lc['name']}/vars"]
                    layers_out.append({
                        "type": "Dense",
                        "units": lc["units"],
                        "activation": lc["activation"],
                        "kernel": d["0"][()].tolist(),
                        "bias": d["1"][()].tolist(),
                    })

    out = {"input_shape": input_shape, "layers": layers_out}
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"[OK] บันทึก {dst} (input_shape={input_shape}, layers={len(layers_out)})")


if __name__ == "__main__":
    main(*sys.argv[1:])
