// ค่าตั้งค่าเดียวกับ config.py ฝั่ง Python
export const CONFIG = {
  TIME_STEPS: 10,
  EPOCHS: 30,
  BATCH_SIZE: 32,
  FALL_THRESHOLD: 0.6,
  ALERT_COOLDOWN_SECONDS: 60, // เดิมคือ LINE_COOLDOWN_SECONDS
  TARGET_LANDMARKS: [11, 12, 23, 24, 25, 26],
  MIN_DETECTION_CONFIDENCE: 0.5,
  MIN_PRESENCE_CONFIDENCE: 0.5,
  MIN_TRACKING_CONFIDENCE: 0.5,
  CAMERA_WIDTH: 640,
  CAMERA_HEIGHT: 480,
  JUMP_THRESHOLD: 0.15,
  OUTLIER_DISTANCE_THRESHOLD: 0.2,
  MIN_OUTLIER_RUN: 3,
  JITTER_SIGMA: 0.005,
  TRANSLATION_RANGE: 0.05,
  SCALE_RANGE: 0.05,
};

export const METADATA_COLS = ["timestamp", "subject_id", "input_source"];

export const LANDMARK_COLS = CONFIG.TARGET_LANDMARKS.flatMap((t) => [`x${t}`, `y${t}`, `z${t}`]);

// header เดียวกับ collect_data.py
export const SESSION_HEADER = ["timestamp", "subject_id", "input_source", "label", "left_angle", "right_angle", ...LANDMARK_COLS];

// header เดียวกับ live_inference.py
export const LIVE_HEADER = ["tester_name", "predicted_label", "left_angle", "right_angle", ...LANDMARK_COLS];
