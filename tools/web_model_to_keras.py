"""
แปลงโมเดลที่เทรนบนเว็บ (fall_model.json) กลับเป็น assets/fall_model.keras
เพื่อใช้กับโปรแกรมเดสก์ท็อป (live_inference.py / evaluate_model.py)

    python tools/web_model_to_keras.py fall_model.json [assets/fall_model.keras]
"""
import json
import os
import sys

import numpy as np

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(src, dst=os.path.join(BASE_DIR, "assets", "fall_model.keras")):
    from tensorflow import keras  # ใช้ TensorFlow ตัวเดียวกับโปรแกรมเดสก์ท็อป

    spec = json.load(open(src, encoding="utf-8"))
    layers = [keras.layers.Input(shape=tuple(spec["input_shape"]))]
    weights = []
    for i, l in enumerate(spec["layers"]):
        if l["type"] == "GRU":
            reset_after = l.get("reset_after", True)
            layers.append(keras.layers.GRU(l["units"], return_sequences=l["return_sequences"], reset_after=reset_after))
            bias = np.array(l["bias"], dtype="float32")
            if not reset_after:
                bias = bias[0] if bias.ndim == 2 else bias
            weights.append([np.array(l["kernel"], "float32"), np.array(l["recurrent_kernel"], "float32"), bias])
            if l["return_sequences"] or i < len(spec["layers"]) - 1:
                layers.append(keras.layers.Dropout(0.2))
                weights.append(None)
        elif l["type"] == "Dense":
            layers.append(keras.layers.Dense(l["units"], activation=l["activation"]))
            weights.append([np.array(l["kernel"], "float32"), np.array(l["bias"], "float32")])
    model = keras.Sequential(layers)
    for layer, w in zip(model.layers, weights):
        if w is not None:
            layer.set_weights(w)
    model.compile(optimizer="adam", loss="binary_crossentropy", metrics=["accuracy"])
    model.save(dst)
    print(f"[OK] บันทึก {dst}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(*sys.argv[1:])
