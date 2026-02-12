"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  EXERCISES,
  ExerciseId,
  calcAngle,
  initRepState,
  updateRepState,
  RepState,
  FormQuality,
} from "@/lib/exercises";
import { drawSkeleton } from "@/lib/drawing";
import { onRepCompleted } from "@/lib/feedback";

type AppState = "idle" | "loading" | "active" | "summary";
type CameraFacing = "user" | "environment";

interface SessionData {
  reps: number;
  formScores: FormQuality[];
  startTime: number;
  endTime: number;
}

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [exercise, setExercise] = useState<ExerciseId>("squat");
  const [appState, setAppState] = useState<AppState>("idle");
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>("environment");
  const [repState, setRepState] = useState<RepState>(initRepState());
  const [currentForm, setCurrentForm] = useState<FormQuality | null>(null);
  const [currentAngle, setCurrentAngle] = useState<number>(0);
  const [session, setSession] = useState<SessionData | null>(null);
  const [repFlash, setRepFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const poseLandmarkerRef = useRef<unknown>(null);
  const repStateRef = useRef<RepState>(initRepState());
  const startTimeRef = useRef<number>(0);

  // Keep ref in sync
  useEffect(() => {
    repStateRef.current = repState;
  }, [repState]);

  const stopSession = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    const finalState = repStateRef.current;
    setSession({
      reps: finalState.count,
      formScores: finalState.formScores,
      startTime: startTimeRef.current,
      endTime: Date.now(),
    });
    setAppState("summary");
  }, []);

  const startSession = useCallback(async () => {
    setError(null);
    setAppState("loading");
    setRepState(initRepState());
    repStateRef.current = initRepState();
    setCurrentForm(null);
    setCurrentAngle(0);

    try {
      // Get camera
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cameraFacing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();

      // Load MediaPipe
      const vision = await import("@mediapipe/tasks-vision");
      const { PoseLandmarker, FilesetResolver } = vision;

      const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );

      const poseLandmarker = await PoseLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numPoses: 1,
      });

      poseLandmarkerRef.current = poseLandmarker;
      startTimeRef.current = Date.now();
      setAppState("active");

      // Detection loop
      let lastTime = -1;
      const exerciseConfig = EXERCISES[exercise];

      const detect = () => {
        if (!video || video.paused || video.ended) return;
        const now = performance.now();
        if (now === lastTime) {
          rafRef.current = requestAnimationFrame(detect);
          return;
        }
        lastTime = now;

        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const result = (poseLandmarker as any).detectForVideo(video, now);

          if (result.landmarks && result.landmarks.length > 0) {
            const landmarks = result.landmarks[0];
            const canvas = canvasRef.current;
            if (canvas) {
              const ctx = canvas.getContext("2d")!;
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              drawSkeleton(ctx, landmarks, canvas.width, canvas.height);
            }

            // Calculate angle
            const lm = landmarks;
            const j = exerciseConfig.joints;
            let angle = calcAngle(lm[j[0]], lm[j[1]], lm[j[2]]);

            if (exerciseConfig.bilateral && exerciseConfig.jointsR) {
              const jr = exerciseConfig.jointsR;
              const angleR = calcAngle(lm[jr[0]], lm[jr[1]], lm[jr[2]]);
              angle = (angle + angleR) / 2;
            }

            setCurrentAngle(Math.round(angle));

            // Update rep state
            const { state: newState, repCompleted } = updateRepState(
              repStateRef.current,
              angle,
              exerciseConfig
            );
            repStateRef.current = newState;
            setRepState(newState);

            // Current form assessment during down phase
            if (newState.phase === "down") {
              const form = newState.lastBottomAngle !== null
                ? (() => {
                    const a = newState.lastBottomAngle;
                    if (a >= exerciseConfig.goodFormRange[0] && a <= exerciseConfig.goodFormRange[1]) return "good" as FormQuality;
                    if (a >= exerciseConfig.fairFormRange[0] && a <= exerciseConfig.fairFormRange[1]) return "fair" as FormQuality;
                    return "poor" as FormQuality;
                  })()
                : null;
              setCurrentForm(form);
            }

            if (repCompleted) {
              onRepCompleted();
              setRepFlash(true);
              setTimeout(() => setRepFlash(false), 300);
            }
          }
        } catch {
          // Detection error, continue loop
        }

        rafRef.current = requestAnimationFrame(detect);
      };

      rafRef.current = requestAnimationFrame(detect);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start camera");
      setAppState("idle");
    }
  }, [exercise]);

  const resetToIdle = useCallback(() => {
    setAppState("idle");
    setSession(null);
    setRepState(initRepState());
    repStateRef.current = initRepState();
  }, []);

  const formColor = (f: FormQuality | null) =>
    f === "good" ? "#22c55e" : f === "fair" ? "#eab308" : f === "poor" ? "#ef4444" : "#666";

  const avgFormScore = (scores: FormQuality[]): string => {
    if (scores.length === 0) return "N/A";
    const vals = scores.map((s) => (s === "good" ? 3 : s === "fair" ? 2 : 1));
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (avg >= 2.5) return "Good";
    if (avg >= 1.5) return "Fair";
    return "Poor";
  };

  const formatTime = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };

  return (
    <div className="relative h-[100dvh] w-screen flex flex-col overflow-hidden" style={{ background: "#1A1A1A" }}>
      {/* Camera feed layer */}
      <video
        ref={videoRef}
        className="absolute inset-0 w-full h-full object-cover"
        playsInline
        muted
        style={{ transform: cameraFacing === "user" ? "scaleX(-1)" : "none", display: appState === "active" ? "block" : "none" }}
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: cameraFacing === "user" ? "scaleX(-1)" : "none", display: appState === "active" ? "block" : "none" }}
      />

      {/* Overlay UI */}
      <AnimatePresence mode="wait">
        {appState === "idle" && (
          <motion.div
            key="idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10 flex flex-col items-center justify-center h-full px-6 gap-8"
          >
            <motion.div
              initial={{ y: -20 }}
              animate={{ y: 0 }}
              className="text-center"
            >
              <h1 className="text-4xl font-bold mb-2" style={{ color: "#FFFDF8" }}>
                Rep Sensor
              </h1>
              <p className="text-lg opacity-60" style={{ color: "#FFFDF8" }}>
                AI-powered rep counting
              </p>
            </motion.div>

            <div className="w-full max-w-xs">
              <label className="block text-sm mb-2 opacity-60" style={{ color: "#FFFDF8" }}>
                Exercise
              </label>
              <select
                value={exercise}
                onChange={(e) => setExercise(e.target.value as ExerciseId)}
                className="w-full px-4 py-3 rounded-xl text-lg font-medium appearance-none cursor-pointer"
                style={{
                  background: "#2A2A2A",
                  color: "#FFFDF8",
                  border: "1px solid #333",
                }}
              >
                {Object.values(EXERCISES).map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </select>
            </div>

            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={startSession}
              className="px-10 py-4 rounded-2xl text-xl font-bold"
              style={{ background: "#2563EB", color: "#FFFDF8" }}
            >
              Start Session
            </motion.button>

            {error && (
              <p className="text-red-400 text-sm text-center max-w-xs">{error}</p>
            )}

            <p className="text-xs opacity-40 text-center max-w-xs" style={{ color: "#FFFDF8" }}>
              All processing happens on-device. No data leaves your browser.
            </p>
          </motion.div>
        )}

        {appState === "loading" && (
          <motion.div
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10 flex flex-col items-center justify-center h-full gap-4"
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
              className="w-12 h-12 rounded-full border-4 border-t-transparent"
              style={{ borderColor: "#2563EB", borderTopColor: "transparent" }}
            />
            <p style={{ color: "#FFFDF8" }} className="opacity-60">
              Loading pose model...
            </p>
          </motion.div>
        )}

        {appState === "active" && (
          <motion.div
            key="active"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10 flex flex-col h-full pointer-events-none"
          >
            {/* Top bar */}
            <div className="flex items-center justify-between p-4 pointer-events-auto">
              <div className="flex items-center gap-2">
                <span
                  className="px-3 py-1 rounded-full text-sm font-medium"
                  style={{ background: "rgba(37,99,235,0.8)", color: "#FFFDF8" }}
                >
                  {EXERCISES[exercise].name}
                </span>
                <span className="text-xs opacity-50" style={{ color: "#FFFDF8" }}>
                  {currentAngle}°
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const next = cameraFacing === "user" ? "environment" : "user";
                    setCameraFacing(next);
                    // Restart camera with new facing
                    if (streamRef.current) {
                      streamRef.current.getTracks().forEach(t => t.stop());
                    }
                    navigator.mediaDevices.getUserMedia({
                      video: { facingMode: next, width: { ideal: 640 }, height: { ideal: 480 } },
                      audio: false,
                    }).then(stream => {
                      streamRef.current = stream;
                      const video = videoRef.current!;
                      video.srcObject = stream;
                      video.play();
                    });
                  }}
                  className="px-3 py-2 rounded-xl text-sm"
                  style={{ background: "rgba(255,255,255,0.2)", color: "#FFFDF8" }}
                >
                  🔄
                </button>
                <button
                  onClick={stopSession}
                  className="px-4 py-2 rounded-xl text-sm font-medium"
                  style={{ background: "rgba(239,68,68,0.8)", color: "#FFFDF8" }}
                >
                  End
                </button>
              </div>
            </div>

            {/* Center rep counter */}
            <div className="flex-1 flex items-center justify-center">
              <motion.div
                animate={repFlash ? { scale: [1, 1.3, 1] } : {}}
                transition={{ duration: 0.3 }}
                className="text-center"
              >
                <div
                  className="text-8xl font-black tabular-nums"
                  style={{
                    color: "#FFFDF8",
                    textShadow: "0 0 40px rgba(37,99,235,0.5)",
                  }}
                >
                  {repState.count}
                </div>
                <div className="text-lg opacity-60 mt-1" style={{ color: "#FFFDF8" }}>
                  reps
                </div>
              </motion.div>
            </div>

            {/* Bottom form indicator */}
            <div className="p-4 flex justify-center">
              <div
                className="px-6 py-3 rounded-2xl backdrop-blur-sm flex items-center gap-3"
                style={{ background: "rgba(26,26,26,0.7)" }}
              >
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ background: formColor(currentForm) }}
                />
                <span className="text-sm font-medium" style={{ color: "#FFFDF8" }}>
                  Form: {currentForm ?? "—"}
                </span>
              </div>
            </div>
          </motion.div>
        )}

        {appState === "summary" && session && (
          <motion.div
            key="summary"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="relative z-10 flex flex-col items-center justify-center h-full px-6 gap-6"
          >
            <h2 className="text-3xl font-bold" style={{ color: "#FFFDF8" }}>
              Session Complete
            </h2>

            <div
              className="w-full max-w-sm rounded-2xl p-6 grid grid-cols-2 gap-4"
              style={{ background: "#2A2A2A" }}
            >
              <div className="text-center">
                <div className="text-4xl font-bold" style={{ color: "#2563EB" }}>
                  {session.reps}
                </div>
                <div className="text-sm opacity-60 mt-1" style={{ color: "#FFFDF8" }}>
                  Total Reps
                </div>
              </div>
              <div className="text-center">
                <div className="text-4xl font-bold" style={{ color: "#2563EB" }}>
                  {formatTime(session.endTime - session.startTime)}
                </div>
                <div className="text-sm opacity-60 mt-1" style={{ color: "#FFFDF8" }}>
                  Duration
                </div>
              </div>
              <div className="text-center col-span-2">
                <div
                  className="text-2xl font-bold"
                  style={{ color: formColor(session.formScores.length > 0 ? (avgFormScore(session.formScores).toLowerCase() as FormQuality) : null) }}
                >
                  {avgFormScore(session.formScores)}
                </div>
                <div className="text-sm opacity-60 mt-1" style={{ color: "#FFFDF8" }}>
                  Avg Form
                </div>
              </div>

              {/* Form breakdown */}
              {session.formScores.length > 0 && (
                <div className="col-span-2 flex gap-1 justify-center flex-wrap mt-2">
                  {session.formScores.map((f, i) => (
                    <div
                      key={i}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
                      style={{ background: formColor(f), color: "#1A1A1A" }}
                    >
                      {i + 1}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={resetToIdle}
              className="px-8 py-3 rounded-2xl text-lg font-bold"
              style={{ background: "#2563EB", color: "#FFFDF8" }}
            >
              New Session
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
