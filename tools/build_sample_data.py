"""
สร้างชุดข้อมูลทดสอบ (ท่าทางที่สกัดแล้ว) จาก GMDCSA-24 ให้หน้า "ติดตั้งข้อมูลทดสอบ" ของเว็บแอป

- สกัดท่าทางทุกเฟรมด้วย PoseEstimator และ AngleCalculator ตัวเดียวกับ collect_data.py
  (เกณฑ์ความไวค่าเริ่มต้นใน config.py) จึงได้ CSV รูปแบบเดียวกับที่โปรแกรมเก็บข้อมูลบันทึก
- ป้ายกำกับรายเฟรมมาจากคอลัมน์ Classes ใน Fall.csv ของชุดข้อมูล:
  เฟรมในช่วง "Falling" = 1 เฟรมอื่น = 0 และคลิป ADL = 0 ทั้งคลิป
- ได้ไฟล์ละ 1 Subject ต่อ 1 ประเภท (S1_Fall.csv, S1_ADL.csv, ...) พร้อม manifest.json

GMDCSA-24 ใช้สัญญาอนุญาต MIT: E. Alam et al., Data in Brief 57 (2024) 110892,
doi:10.1016/j.dib.2024.110892 และ Zenodo doi:10.5281/zenodo.12921216

วิธีใช้:
    GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/ekramalam/GMDCSA24-A-Dataset-for-Human-Fall-Detection-in-Videos gmdcsa24
    python tools/build_sample_data.py gmdcsa24 [web/samples/gmdcsa24]
"""
import csv
import datetime
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)

import config  # noqa: E402

REPO = "ekramalam/GMDCSA24-A-Dataset-for-Human-Fall-Detection-in-Videos"
CLASSES = ("Fall", "ADL")
HEADER = ["timestamp", "subject_id", "input_source", "label", "left_angle", "right_angle"]
for _t in config.TARGET_LANDMARKS:
    HEADER.extend([f"x{_t}", f"y{_t}", f"z{_t}"])

# "Falling (SW)[3.4 to 6]", "Fall (FW)[0 to 3]", "Falling (BW[5.9 to 10]", "Falling (BW)[2.3 6]"
FALL_RE = re.compile(r"Fall(?:ing)?\s*\(?\s*[A-Za-z]*\s*\)?\s*\[\s*([\d.]+)\s*(?:to\s*)?([\d.]+)\s*\]")
RANGE_RE = re.compile(r"([\d.]+)\s*to\s*([\d.]+)")


def read_annotations(subject_dir, cls):
    with open(os.path.join(subject_dir, f"{cls}.csv"), encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    out = {}
    for r in rows[1:]:
        if not r or not r[0].strip():
            continue
        out[r[0].strip()] = {"description": r[4].strip() if len(r) > 4 else "", "classes": r[-1].strip()}
    return out


def fall_intervals(classes, duration):
    """ช่วงเวลา (วินาที) ที่ป้ายเป็น Falling ถ้าไม่ระบุช่วง ให้เริ่มหลังกิจกรรมอื่นจบจนสุดคลิป"""
    found = [(float(a), float(b)) for a, b in FALL_RE.findall(classes)]
    if found:
        return found
    if re.search(r"Fall", classes):
        ends = [float(b) for _, b in RANGE_RE.findall(classes)]
        return [(max(ends) if ends else 0.0, duration)]
    return []


def process_clip(estimator, calculator, path, subject_id, source, intervals, t0):
    import cv2

    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    rows, frames = [], 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t = frames / fps
        frames += 1
        _, points_px, points_norm, points_world = estimator.process_frame(frame)
        if not points_px:
            continue
        if not (all(k in points_px for k in config.TARGET_LANDMARKS) and all(k in points_world for k in config.TARGET_LANDMARKS)):
            continue
        left = calculator.calculate_angle_3d(points_world[11], points_world[23], points_world[25])
        right = calculator.calculate_angle_3d(points_world[12], points_world[24], points_world[26])
        label = 1 if any(a <= t <= b for a, b in intervals) else 0
        stamp = (t0 + datetime.timedelta(seconds=t)).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        row = [stamp, subject_id, source, label, round(left / 180.0, 6), round(right / 180.0, 6)]
        row.extend(round(v, 6) for v in estimator.get_relative_features(points_norm))
        rows.append(row)
    cap.release()
    return rows, frames, fps


def process_subject(args):
    dataset_dir, subject, out_dir, base_time, commit = args
    import cv2
    from core.angle_calculator import AngleCalculator
    from core.pose_estimator import PoseEstimator

    estimator = PoseEstimator(config.POSE_TASK_PATH)
    calculator = AngleCalculator()
    subject_dir = os.path.join(dataset_dir, f"Subject {subject}")
    subject_id = f"GMDCSA24_S{subject}"
    files, clips = [], []
    t0 = base_time
    for cls in CLASSES:
        notes = read_annotations(subject_dir, cls)
        names = sorted(n for n in os.listdir(os.path.join(subject_dir, cls)) if n.lower().endswith(".mp4"))
        rows = []
        for name in names:
            path = os.path.join(subject_dir, cls, name)
            cap = cv2.VideoCapture(path)
            n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
            cap.release()
            duration = n_frames / fps
            note = notes.get(name, {"description": "", "classes": ""})
            intervals = fall_intervals(note["classes"], duration) if cls == "Fall" else []
            source = f"S{subject}_{cls}_{name}"
            clip_rows, frames, fps = process_clip(estimator, calculator, path, subject_id, source, intervals, t0)
            t0 += datetime.timedelta(seconds=frames / fps + 1)
            rows.extend(clip_rows)
            clips.append({
                "subject": subject,
                "cls": cls,
                "file": name,
                "source": source,
                "description": note["description"],
                "annotation": note["classes"],
                "fall": [[round(a, 2), round(b, 2)] for a, b in intervals],
                "duration": round(frames / fps, 2),
                "fps": round(fps, 3),
                "frames": frames,
                "rows": len(clip_rows),
                "fallRows": sum(r[3] for r in clip_rows),
                "url": f"https://raw.githubusercontent.com/{REPO}/{commit}/Subject%20{subject}/{cls}/{name}",
                "bytes": os.path.getsize(path),
            })
            print(f"  S{subject} {cls}/{name}: {len(clip_rows)}/{frames} เฟรม", flush=True)
        out_name = f"S{subject}_{cls}.csv"
        with open(os.path.join(out_dir, out_name), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(HEADER)
            w.writerows(rows)
        files.append({
            "file": out_name,
            "subject": subject,
            "subjectId": subject_id,
            "cls": cls,
            "clips": len(names),
            "rows": len(rows),
            "fallRows": sum(r[3] for r in rows),
        })
    estimator.detector.close()
    return files, clips


def main(dataset_dir, out_dir=os.path.join(BASE_DIR, "web", "samples", "gmdcsa24")):
    import mediapipe

    os.makedirs(out_dir, exist_ok=True)
    try:
        commit = subprocess.check_output(["git", "-C", dataset_dir, "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        commit = "master"
    subjects = sorted(int(m.group(1)) for d in os.listdir(dataset_dir) if (m := re.fullmatch(r"Subject (\d+)", d)))
    base_time = datetime.datetime.combine(datetime.date.today(), datetime.time())
    jobs = [(dataset_dir, s, out_dir, base_time, commit) for s in subjects]
    with ProcessPoolExecutor(max_workers=min(len(jobs), os.cpu_count() or 1)) as pool:
        results = list(pool.map(process_subject, jobs))
    files = [f for fs, _ in results for f in fs]
    clips = [c for _, cs in results for c in cs]
    manifest = {
        "name": "GMDCSA-24",
        "title": "GMDCSA-24: A Dataset for Human Fall Detection in Videos",
        "license": "MIT",
        "copyright": "Copyright (c) 2024 Ekram Alam",
        "source": f"https://github.com/{REPO}",
        "commit": commit,
        "doi": ["10.1016/j.dib.2024.110892", "10.5281/zenodo.12921216"],
        "citation": "E. Alam, A. Sufian, P. Dutta, M. Leo, and I. A. Hameed, \"GMDCSA-24: A dataset for human fall detection in videos,\" Data in Brief, vol. 57, Art. no. 110892, 2024, doi: 10.1016/j.dib.2024.110892.",
        "built": datetime.date.today().isoformat(),
        "extraction": {
            "script": "tools/build_sample_data.py",
            "pipeline": "core/pose_estimator.py + core/angle_calculator.py (collect_data.py)",
            "poseModel": os.path.basename(config.POSE_TASK_PATH),
            "mediapipe": mediapipe.__version__,
            "minDetectionConfidence": config.MIN_DETECTION_CONFIDENCE,
            "minPresenceConfidence": config.MIN_PRESENCE_CONFIDENCE,
            "minTrackingConfidence": config.MIN_TRACKING_CONFIDENCE,
            "labels": "Fall clips: 1 inside the annotated Falling interval, 0 elsewhere. ADL clips: 0.",
            "decimals": 6,
        },
        "header": HEADER,
        "files": files,
        "clips": clips,
    }
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    lic = os.path.join(dataset_dir, "LICENSE")
    if os.path.isfile(lic):
        with open(lic, encoding="utf-8") as src, open(os.path.join(out_dir, "LICENSE.txt"), "w", encoding="utf-8") as dst:
            dst.write(src.read())
    total = sum(f["rows"] for f in files)
    fall = sum(f["fallRows"] for f in files)
    print(f"[OK] {len(clips)} คลิป → {len(files)} ไฟล์ {total} แถว (ล้ม {fall}, ปกติ {total - fall}) ที่ {out_dir}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(*sys.argv[1:])
