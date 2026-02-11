import { SKELETON_CONNECTIONS } from "./exercises";

interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark[],
  width: number,
  height: number
) {
  ctx.clearRect(0, 0, width, height);

  // Draw connections
  ctx.strokeStyle = "#2563EB";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";

  for (const [i, j] of SKELETON_CONNECTIONS) {
    const a = landmarks[i];
    const b = landmarks[j];
    if (!a || !b) continue;
    if ((a.visibility ?? 0) < 0.5 || (b.visibility ?? 0) < 0.5) continue;

    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.stroke();
  }

  // Draw landmarks
  for (const lm of landmarks) {
    if ((lm.visibility ?? 0) < 0.5) continue;
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, 5, 0, 2 * Math.PI);
    ctx.fillStyle = "#FFFDF8";
    ctx.fill();
    ctx.strokeStyle = "#2563EB";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
