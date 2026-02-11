# Rep Sensor

AI-powered rep counting using MediaPipe Pose Landmarker. All processing runs client-side — no data leaves your browser.

## Features

- 🎥 Real-time camera feed with pose skeleton overlay
- 🔢 Automatic rep counting for squats, push-ups, pull-ups, and lunges
- 📊 Form quality assessment (good/fair/poor) based on joint angles
- 📱 Mobile-first, dark mode design
- 🔊 Audio + haptic feedback on each rep
- 📋 Session summary with total reps, duration, and form breakdown

## Tech Stack

- Next.js 15 (App Router)
- MediaPipe Pose Landmarker (tasks-vision)
- Tailwind CSS
- Framer Motion

## Getting Started

```bash
npm install
npm run dev
```

Open on your phone for the best experience (needs camera access).

## How It Works

The app uses MediaPipe's Pose Landmarker to detect 33 body landmarks in real-time. For each exercise, it tracks specific joint angles (e.g., hip-knee-ankle for squats) and counts a rep when the angle completes a full up-down-up cycle. Form quality is assessed by comparing the bottom position angle against ideal ranges derived from exercise science literature.
