// MediaPipe Pose Landmarker indices
// https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
export const LANDMARK = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const SKELETON_CONNECTIONS = [
  [LANDMARK.LEFT_SHOULDER, LANDMARK.RIGHT_SHOULDER],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW],
  [LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW],
  [LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_HIP],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_HIP],
  [LANDMARK.LEFT_HIP, LANDMARK.RIGHT_HIP],
  [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE],
  [LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE],
  [LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE],
  [LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE],
];

export type ExerciseId = "squat" | "pushup" | "pullup" | "lunge";

export interface ExerciseConfig {
  id: ExerciseId;
  name: string;
  // Joint triplet: [A, B, C] → angle at B
  joints: [number, number, number];
  // Use average of left+right sides
  bilateral: boolean;
  jointsR?: [number, number, number];
  // Angle thresholds
  upAngle: number;    // angle when "up" / extended
  downAngle: number;  // angle when "down" / contracted
  // Good form: ideal angle range at bottom of rep
  goodFormRange: [number, number];
  fairFormRange: [number, number];
}

export const EXERCISES: Record<ExerciseId, ExerciseConfig> = {
  squat: {
    id: "squat",
    name: "Squat",
    joints: [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE],
    bilateral: true,
    jointsR: [LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE],
    upAngle: 160,
    downAngle: 90,
    goodFormRange: [70, 100],
    fairFormRange: [55, 115],
  },
  pushup: {
    id: "pushup",
    name: "Push-up",
    joints: [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST],
    bilateral: true,
    jointsR: [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST],
    upAngle: 160,
    downAngle: 80,
    goodFormRange: [60, 95],
    fairFormRange: [45, 110],
  },
  pullup: {
    id: "pullup",
    name: "Pull-up",
    joints: [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST],
    bilateral: true,
    jointsR: [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST],
    upAngle: 160,
    downAngle: 60,
    goodFormRange: [40, 75],
    fairFormRange: [30, 90],
  },
  lunge: {
    id: "lunge",
    name: "Lunge",
    joints: [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE],
    bilateral: false,
    upAngle: 160,
    downAngle: 90,
    goodFormRange: [75, 100],
    fairFormRange: [60, 115],
  },
};

export function calcAngle(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number }
): number {
  const ba = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  const bc = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const dot = ba.x * bc.x + ba.y * bc.y + ba.z * bc.z;
  const magBA = Math.sqrt(ba.x ** 2 + ba.y ** 2 + ba.z ** 2);
  const magBC = Math.sqrt(bc.x ** 2 + bc.y ** 2 + bc.z ** 2);
  if (magBA === 0 || magBC === 0) return 0;
  const cosAngle = Math.max(-1, Math.min(1, dot / (magBA * magBC)));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

export type FormQuality = "good" | "fair" | "poor";

export function assessForm(angle: number, exercise: ExerciseConfig): FormQuality {
  if (angle >= exercise.goodFormRange[0] && angle <= exercise.goodFormRange[1]) return "good";
  if (angle >= exercise.fairFormRange[0] && angle <= exercise.fairFormRange[1]) return "fair";
  return "poor";
}

export type RepPhase = "up" | "down";

export interface RepState {
  phase: RepPhase;
  count: number;
  lastBottomAngle: number | null;
  formScores: FormQuality[];
}

export function initRepState(): RepState {
  return { phase: "up", count: 0, lastBottomAngle: null, formScores: [] };
}

// Returns new state and whether a rep was just completed
export function updateRepState(
  state: RepState,
  angle: number,
  exercise: ExerciseConfig
): { state: RepState; repCompleted: boolean } {
  const threshold = (exercise.upAngle + exercise.downAngle) / 2;
  let newState = { ...state };
  let repCompleted = false;

  if (state.phase === "up" && angle < threshold) {
    // Transitioning down
    newState.phase = "down";
    newState.lastBottomAngle = angle;
  } else if (state.phase === "down" && angle < (newState.lastBottomAngle ?? angle)) {
    // Still going down, track lowest angle
    newState.lastBottomAngle = angle;
  } else if (state.phase === "down" && angle > threshold) {
    // Coming back up — rep completed!
    repCompleted = true;
    const form = assessForm(newState.lastBottomAngle ?? angle, exercise);
    newState.phase = "up";
    newState.count += 1;
    newState.formScores = [...state.formScores, form];
    newState.lastBottomAngle = null;
  }

  return { state: newState, repCompleted };
}
