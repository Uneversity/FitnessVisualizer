// Records MediaPipe pose landmarks, with a label, as training data for the
// exercise classifier. It saves numbers only, never video.
//
// Usage (see app/tracker/page.jsx):
//   recorder.start("squat", { side: "right", video: { width, height } });
//   recorder.addFrame(t, landmarks, worldLandmarks);   // every frame, null if no person
//   const recording = recorder.stop();
//   downloadRecording(recording);

import { EXERCISES } from "./formMetrics";

// What a recording can be labelled as: every exercise the tracker knows, plus
// "idle" (standing, resting, setting up) so the classifier learns "no exercise".
export const RECORDING_LABELS = [
    ...Object.keys(EXERCISES).map((key) => ({ key, name: EXERCISES[key].name })),
    { key: "idle", name: "Idle / other" },
];

const FORMAT_VERSION = 1;

// 4 decimals is far finer than the model's precision, and keeps files about half the size
const round4 = (x) => Math.round(x * 10000) / 10000;

export class LandmarkRecorder {
    constructor() {
        this.recording = null; // null when not recording
    }

    get isRecording() {
        return this.recording !== null;
    }

    get frameCount() {
        return this.recording ? this.recording.frames.length : 0;
    }

    start(label, { side = "right", video = null } = {}) {
        this.recording = {
            version: FORMAT_VERSION,
            label,
            side,
            recordedAt: new Date().toISOString(),
            video, // { width, height } of the camera feed
            startTime: null, // set by the first frame
            frames: [],
        };
    }

    // t: the same performance.now() timestamp used for detectForVideo.
    // landmarks / worldLandmarks: one pose from MediaPipe, or null when nobody was found.
    addFrame(t, landmarks, worldLandmarks) {
        const rec = this.recording;
        if (!rec) return;
        if (rec.startTime === null) rec.startTime = t;

        rec.frames.push({
            t: Math.round(t - rec.startTime),
            lm: landmarks ? landmarks.map((p) => [round4(p.x), round4(p.y), round4(p.z), round4(p.visibility ?? 0)]) : null,
            world: worldLandmarks ? worldLandmarks.map((p) => [round4(p.x), round4(p.y), round4(p.z)]) : null,
        });
    }

    // Ends the recording and returns it (or null if nothing was being recorded).
    stop() {
        const rec = this.recording;
        this.recording = null;
        if (!rec) return null;

        const { frames } = rec;
        return {
            version: rec.version,
            label: rec.label,
            side: rec.side,
            recordedAt: rec.recordedAt,
            video: rec.video,
            durationMs: frames.length ? frames.at(-1).t : 0,
            frameCount: frames.length,
            frames,
        };
    }
}

// Saves a recording as e.g. "squat_2026-12-16_14-03-27.json" in the browser's downloads.
export function downloadRecording(recording) {
    if (!recording || recording.frameCount === 0) return;

    // local time, so the file name matches the clock on your computer
    const d = new Date(recording.recordedAt);
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

    const blob = new Blob([JSON.stringify(recording)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${recording.label}_${stamp}.json`;
    a.click();
    // give the browser a moment to start the download before freeing the data
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
