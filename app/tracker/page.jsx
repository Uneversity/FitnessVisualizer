"use client";

import { useEffect, useRef, useState } from "react";
import { PoseLandmarker,  FilesetResolver } from "@mediapipe/tasks-vision";
import RainLoader from "../components/neonblade-ui/rain-loader";
import { fontVariables } from "../fonts";
// Only the Badge's dot animation (.bdg-dot-pulse) is used, for the live-camera dot.
import "../components/neonblade-ui/badge/badge.css";
import { RepTracker, EXERCISES, FLAG_LABELS } from "../../library/formMetrics";
import { LandmarkRecorder, RECORDING_LABELS, downloadRecording } from "../../library/landmarkRecorder";

// The dataset recorder is a developer tool for collecting classifier training data:
// it only shows under `npm run dev`, never in a production build.
const SHOW_RECORDER = process.env.NODE_ENV === "development";

// Shared look for the solid, near-square buttons on this page (no outlines).
const BUTTON = "rounded-sm px-6 py-3 text-sm font-semibold uppercase tracking-wider transition-colors";
const DISABLED = "opacity-50 cursor-not-allowed";

//useEffect: for running side effects after page is rendered alongside JSX components
//useRef: for creating mutable references to DOM elements and other values that can change without causing a re-render.
//useState: for managing state in a functional component, allowing the component to re-render when the state changes

export default function TrackerPage(){
    const mainRef = useRef(null);
    const poseLandmarkerRef = useRef(null);
    const canvasRef = useRef(null);
    const streamRef = useRef(null);

    // rafRef is used to store the ID returned by requestAnimationFrame, so we can cancel it later if needed.
    const rafRef = useRef(null);

    const videoRef = useRef(null);
    const stageRef = useRef("up");
    const countRef = useRef(0);
    const [reps, setReps] = useState(0); 

    const [selectedExercise, setSelectedExercise] = useState("bicepCurl"); // for the UI
    const selectedExerciseRef = useRef("bicepCurl");
    
    const repHistoryRef = useRef([]); // completed reps, with their form metrics
    const repTrackerRef = useRef(null); // RepTracker for the current set (library/formMetrics)
    const partialRef = useRef(0);
    const [partialReps, setPartialReps] = useState(0);

    const [feedback, setFeedback] = useState("No feedback yet. Start a new session and get to it.");

    // Dataset recorder (library/landmarkRecorder.js). detectLoop reads the ref;
    // the state values only drive the recorder panel.
    const recorderRef = useRef(new LandmarkRecorder());
    const [recordLabel, setRecordLabel] = useState(RECORDING_LABELS[0].key);
    const [isRecording, setIsRecording] = useState(false);
    const [recordedFrames, setRecordedFrames] = useState(0);
    const [lastSavedFile, setLastSavedFile] = useState(null);

    // EXERCISES (landmarks, thresholds, form checks) now lives in library/formMetrics.js

    async function initializePoseLandmarker() {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm");
        poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
                modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
                delegate: "GPU"
            },
            runningMode: "VIDEO",
            numPoses: 1,
        }); 
    }

    const lastReportedRef = useRef(0);
    const frameCountRef = useRef(0);   //amount of frames counted so far this second
    const [leftArm, setToLeft] = useState(false)
    // detectLoop keeps calling the copy of itself from when the session started, so it
    // has to read the arm choice through a ref, the same as selectedExerciseRef
    const leftArmRef = useRef(false);
    function detectLoop() {

        const video = videoRef.current;
        const landmarker = poseLandmarkerRef.current;
        const canvas = canvasRef.current;

        // skip frames that aren't ready, but keep the loop alive
        if (video.readyState < 2) {
            rafRef.current = requestAnimationFrame(detectLoop);
            return;
        }

        const ctx = canvas.getContext("2d");
        
        //This comment below it suppresses the inpurity error caused by perf.now being here
        // eslint-disable-next-line react-hooks/purity
        const frameTime = performance.now();
        const results = landmarker.detectForVideo(video, frameTime);

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        // Dataset recorder: store every frame while recording, including ones where
        // nobody was found (null), so the recording keeps real timing and gaps.
        const recorder = recorderRef.current;
        if (recorder.isRecording) {
            recorder.addFrame(frameTime, results.landmarks?.[0] ?? null, results.worldLandmarks?.[0] ?? null);
            // update the on-screen counter a few times a second, not every frame
            if (recorder.frameCount % 10 === 0) setRecordedFrames(recorder.frameCount);
        }

        if (results.landmarks && results.landmarks.length > 0) {

            const landmarks = results.landmarks[0];
            const tracker = repTrackerRef.current;

            // the tracker picks left/right landmarks itself (squat ignores the arm toggle)
            const [aIndex, bIndex, cIndex] = tracker.indices;
            const point2 = landmarks[bIndex];

            // 3D world landmarks give an angle that depends much less on camera position;
            // the tracker falls back to 2D if they're missing and skips hidden joints
            const frame = tracker.feed({
                t: frameTime,
                landmarks,
                worldLandmarks: results.worldLandmarks?.[0],
                aspect: video.videoWidth / video.videoHeight,
            });
            const angle = frame.angle; // smoothed, or null when the joints aren't visible
            stageRef.current = frame.stage;

            if (frame.partialRep) {
                partialRef.current = tracker.partialReps;
                setPartialReps(partialRef.current);
            }
            if (frame.completedRep) {
                onRepCompleted(frame.completedRep);
            }


            // the 3 joints this exercise cares about, everything else is "background"
            const activePoints = new Set([aIndex, bIndex, cIndex]);
            // a connection is "active" only if it links two of the three, and in the
            // right order (a→b and b→c, the two segments that form the tracked angle)
            const isActiveConnection = (start, end) =>
                (start === aIndex && end === bIndex) ||
                (start === bIndex && end === aIndex) ||
                (start === bIndex && end === cIndex) ||
                (start === cIndex && end === bIndex);

            // Connections first so the dots sit on top of the lines 
            for (const connection of PoseLandmarker.POSE_CONNECTIONS .filter((_, index) => index >= 0)) {

                const startLandmark = landmarks[connection.start];
                const endLandmark = landmarks[connection.end];

                const x1 = startLandmark.x * canvas.width;
                const y1 = startLandmark.y * canvas.height;
                const x2 = endLandmark.x * canvas.width;
                const y2 = endLandmark.y * canvas.height;

                const active = isActiveConnection(connection.start, connection.end);

                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.globalAlpha = active ? 1 : 0.25;   // dim the rest of the skeleton
                ctx.strokeStyle = active ? (stageRef.current === "down" ? "#adfab9" : "#4ade80") : "white";
                ctx.lineWidth = active ? 5 : 2;
                ctx.stroke();
            }

            // Then the points
            for (const point of landmarks .filter((_, index) => index >= 0)) {

                const index = landmarks.indexOf(point);
                const active = activePoints.has(index);

                const px = point.x * canvas.width;
                const py = point.y * canvas.height;

                const anglepx = point2.x * canvas.width;
                const anglepy = point2.y * canvas.height;

                ctx.beginPath();
                ctx.arc(px, py, active ? 9 : 5, 0, 2 * Math.PI);
                ctx.globalAlpha = active ? 1 : 0.25;   // faint dots for the rest
                ctx.fillStyle = active ? (stageRef.current === "down" ? "#adfab9" : "#4ade80") : "white";
                ctx.fill();

                
                const anglePoint = point2;
                // eslint-disable-next-line react-hooks/purity
                const now = performance.now();

                
                //ctx.fillText(angle.toString(), 30, 60);

                // only label the joints that matter, and keep them readable
                if (active) {
                    ctx.fillStyle = active ? (stageRef.current === "down" ? "#adfab9" : "#4ade80") : "white";
                    ctx.font = "18px arial";


                    if (anglePoint) {
                        // the most recently completed rep (undefined before the first one)
                        const lastRep = repHistoryRef.current.at(-1);
                        const repStart = repTrackerRef.current.repStartTime;

                        ctx.fillText(
                            angle == null ? "Angle: (can't see joint)" : "Angle: " + Math.round(angle) + "°",
                            30 + anglepx,
                            anglepy
                        );
                        if (stageRef.current === "down" && repStart != null) {
                            ctx.fillText("Current rep: " + ((now - repStart) / 1000).toFixed(1) + "s", 30 + anglepx, 30 + anglepy);
                        }
                        else if (lastRep) {
                            ctx.fillText("Last rep: " + lastRep.duration.toFixed(1) + "s · form " + lastRep.score, 30 + anglepx, 30 + anglepy);
                        }
                    }
                    
                    //ctx.fillText(index.toString(), px + 10, py); //This line added the nums for each point
                }
            }

            ctx.globalAlpha = 1;   // reset so nothing else on the canvas is affected
        }

        frameCountRef.current += 1;

        // eslint-disable-next-line react-hooks/purity
        const now2 = performance.now();

        if (lastReportedRef.current === 0) {
            lastReportedRef.current = now2;                     // first frame: just start the clock
        } 
        else if (now2 - lastReportedRef.current >= 1000) {
            console.log(frameCountRef.current + " fps");        // frames in the last second = fps
            frameCountRef.current = 0;                          // reset the tally
            lastReportedRef.current = now2;                     // start a fresh window
        }

        rafRef.current = requestAnimationFrame(detectLoop);
        
    }

    function switchArms() {
        const next = !leftArmRef.current;
        leftArmRef.current = next;  // loop reads this
        setToLeft(next);            // UI label
        resetSession();             // tracker is per arm, start a fresh one
    }

    {/*function getAngle2(d, e, f) {
            
        const angleBC = Math.atan2(f.y - e.y, f.x - e.x);
        const angleBA = Math.atan2(d.y - e.y, d.x - e.x);

        let radians = angleBC - angleBA;

        let degrees = Math.abs(radians * 180 / Math.PI);

        if (degrees > 180) {
            degrees = 360 - degrees;
        }

        return degrees;
    }*/}

    

    
    const fullRDString = useRef("");

    // Called by detectLoop each time the RepTracker finishes a rep.
    function onRepCompleted(rep) {
        repHistoryRef.current.push(rep);
        countRef.current = repHistoryRef.current.length;
        setReps(countRef.current);

        // one line per rep: time, eccentric/concentric split, form score, anything flagged
        const flags = rep.flags.map((f) => FLAG_LABELS[f] ?? f).join(", ");
        fullRDString.current +=
            `Rep ${rep.number}: ${rep.duration.toFixed(1)}s ` +
            `(ecc ${rep.eccentric.toFixed(1)}s / con ${rep.concentric.toFixed(1)}s) · ` +
            `form ${rep.score}${flags ? " · " + flags : ""}\n`;

        setFeedback(fullRDString.current);
    }

    function selectExercise(key) {

        setSelectedExercise(key);          // UI: re-render so the right button highlights
        selectedExerciseRef.current = key; // loop: update the value detectLoop reads live

        resetSession();                    // new exercise → fresh tracker and rep count
    }

    function startRecording() {
        const video = videoRef.current;
        recorderRef.current.start(recordLabel, {
            side: leftArmRef.current ? "left" : "right",
            video: { width: video.videoWidth, height: video.videoHeight },
        });
        setRecordedFrames(0);
        setLastSavedFile(null);
        setIsRecording(true);
    }

    // Ends the recording (if any) and downloads it. Also called when the camera stops,
    // so turning the camera off mid-recording doesn't lose the frames.
    function finishRecording() {
        const recording = recorderRef.current.stop();
        setIsRecording(false);
        if (recording && recording.frameCount > 0) {
            downloadRecording(recording);
            setRecordedFrames(recording.frameCount);
            setLastSavedFile(`${recording.label} · ${recording.frameCount} frames · ${(recording.durationMs / 1000).toFixed(1)}s`);
        }
    }

    const [isloading, setIsLoading] = useState(false);
    const [cameraOn, setCameraOn] = useState(false);
    async function launchWebcam() {

        setFeedback("")
        clearCanvas()
        setIsLoading(true);
        cancelAnimationFrame(rafRef.current);
        finishRecording();

        if (streamRef.current) {
            // Stop all tracks of the webcam stream to turn off the webcam.
            streamRef.current.getTracks().forEach(track => track.stop());
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }
        //^^^stops webcam before starting it again

        resetSession()
        setAbleToSave(true);
        setTryAgain(false);
        // Request access to the webcam and set the video element's source to the webcam stream.
        //GetUserMedia simply and only gives permission to access the webcam and starts the video feed
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        setIsLoading(false);
        setCameraOn(true);

        videoRef.current.srcObject = stream;
        videoRef.current.onloadeddata = () => {
            detectLoop();
        };
        // Store the stream in a ref so we can stop it later when needed.
        streamRef.current = stream;
        fullRDString.current = ""
    }

    const savedIdRef = useRef(null);
    async function saveWorkout() {

        if (countRef.current === 0) {
            setFeedback("No reps detected, nothing saved.");
            return;
        }
        else {
            const res = await fetch("/api/workouts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    exercise: selectedExerciseRef.current,
                    reps: countRef.current,
                    partialReps: partialRef.current,
                    repDetails: repHistoryRef.current,
                }),
            });

            const saved = await res.json()
            savedIdRef.current = saved.id
        }

    }

    async function stopWebcam() {
        cancelAnimationFrame(rafRef.current);
        finishRecording();

        if (streamRef.current) {
            // Stop all tracks of the webcam stream to turn off the webcam.
            streamRef.current.getTracks().forEach(track => track.stop());
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }

        await handleStop()

        clearCanvas()
        setCameraOn(false);
    }

    async function stopWebcam2() {

        cancelAnimationFrame(rafRef.current);
        finishRecording();

        if (streamRef.current) {

            // Stop all tracks of the webcam stream to turn off the webcam.
            streamRef.current.getTracks().forEach(track => track.stop());
        }

        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }

        setIsPending(false);
        setTryAgain(false);
        setAbleToSave(false);
        resetSession();
        clearCanvas();
        setCameraOn(false);

    }

    function resetSession() {

        countRef.current = 0;
        setReps(0);                        // the ref's UI twin, means the screen updates too
        repHistoryRef.current = [];
        partialRef.current = 0;
        setPartialReps(0);
        stageRef.current = "up";
        fullRDString.current = "";
        repTrackerRef.current = new RepTracker(selectedExerciseRef.current, {
            side: leftArmRef.current ? "left" : "right",
        });

    }

    function clearCanvas (){
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height)
    }

    //const [feedback, setFeedback] = useState("No feedback yet. Start a new session and get to it.");
    const [isPending, setIsPending] = useState(false);
    const [ableToSave, setAbleToSave] = useState(false);
    const [tryAgain, setTryAgain] = useState(false);
    //const [loadingFeedback, setloadingFeedback] = useState(false);
    async function getFeedback() {

        try{
            console.log("Getting feedback");
            const res = await fetch("/api/aicoach", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    exercise: selectedExerciseRef.current,
                    repHistory: repHistoryRef.current,
                    partialReps: partialRef.current,
                }),
            });

            
            console.log("Feedback received");
            const data = await res.json();
            console.log("Sending feedback");
            
            // The route returns {feedback, rating} on success, or just {notes} (daily limit,
            // Gemini error). Check for feedback explicitly: `a + b ?? c` never reaches c,
            // because undefined + undefined is NaN, not null/undefined.
            if (data.feedback) {
                setFeedback(data.feedback + (data.rating != null ? `\n\nRating: ${data.rating}/5` : ""));
            }
            else {
                setFeedback(data.notes ?? "The coach didn't respond. Your workout was still saved.");
            }

            await patchRatingandCategory(data.feedback, data.rating)
    
            // 401 (not signed in) and 429 (daily limit) won't change on a retry, so they end
            // the session like a success; only coach/server errors offer "Try analysis again".
            const retryWontHelp = res.status === 401 || res.status === 429;

            if (res.ok || retryWontHelp) {
                console.log(res.ok ? "Coach Operational" : `Coach unavailable (${res.status})`);
                resetSession();
                setTryAgain(false);
                setAbleToSave(false);
            }
            else{
                setTryAgain(true);
                setAbleToSave(true);
            }

        }
        catch(error){
            console.error("Error fetching feedback:", error);
            setFeedback("Error fetching feedback. Please try again later.");
            setTryAgain(true);
        }
        finally{
            setIsPending(false);
        }

    }

    async function handleStop() {
        setIsPending(true);
            if (countRef.current === 0) {
                setFeedback("No reps detected, nothing saved.");
                setIsPending(false);
                cancelAnimationFrame(rafRef.current);
                return;
            }
        await saveWorkout();
        await getFeedback();
        cancelAnimationFrame(rafRef.current);
    }

    async function retryAnalysis() {
        setIsPending(true);
        await getFeedback();   // re-ask the coach ONLY, no save, no camera teardown
    }

    async function patchRatingandCategory(feedback, rating){

        await fetch(`/api/workouts/${savedIdRef.current}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                feedback: feedback,
                rating: rating,
            }),
        });
}

    //useEffect allows code to run after the component has rendered.
    useEffect(() => {
        
        //fixed some "A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:"
        setAbleToSave(!!navigator.mediaDevices);
        
        initializePoseLandmarker();

        // Set focus to the main element when the component mounts, so it can capture keyboard events if needed.
        const mainElement = mainRef.current;
        if (mainElement) {
            mainElement.focus();
        }

        const currentVideo = videoRef.current;

        // The return function inside useEffect is a cleanup function that runs when the component unmounts.
        return () => {
            
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
            }

            cancelAnimationFrame(rafRef.current);
            if (currentVideo) {
                currentVideo.srcObject = null;
            }

        };

    }, []);


    return (
    <main
        ref={mainRef}
        className={`${fontVariables} min-h-screen bg-zinc-950 text-zinc-200`}
        style={{ fontFamily: "var(--font-body)" }}
    >
        {/* Header, same treatment as the home hero */}
        <header className="mx-auto w-full max-w-6xl px-6 pt-14 pb-10">
            <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.2em] text-green-400">
                <span className="h-1 w-10 bg-green-400" />
                {cameraOn ? "Live session" : "Ready when you are"}
            </p>
            <h1
                className="mt-5 flex items-center gap-4 text-6xl font-extrabold uppercase leading-[0.9] tracking-tight text-zinc-50 sm:text-7xl"
                style={{ fontFamily: "var(--font-display)" }}
            >
                Tracker
                {/* Blinking dot while the camera is on */}
                {cameraOn && (
                    <span
                        className="bdg-dot-pulse inline-block h-4 w-4 shrink-0 rounded-full bg-green-400 shadow-[0_0_12px_rgba(74,222,128,0.8)]"
                        aria-label="Camera on"
                        role="status"
                    />
                )}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-zinc-400">
                Pick an exercise, start a new session, and reps are counted automatically.
                Coach analysis is limited per day.
            </p>
        </header>

        {/* Controls: exercise on the left, session buttons on the right */}
        <section className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 pb-10 lg:flex-row lg:items-end lg:justify-between">
            <div>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
                    Exercise
                    {selectedExercise !== "squat" && (
                        <span className="text-green-400">{leftArm ? " · Left arm" : " · Right arm"}</span>
                    )}
                </h2>
                <div className="flex flex-wrap gap-2">
                    <div className="inline-flex flex-wrap gap-1 rounded-sm bg-zinc-900 p-1">
                        {Object.keys(EXERCISES).map((key) => (
                            <button
                                key={key}
                                onClick={() => selectExercise(key)}
                                className={`rounded-sm px-4 py-2.5 text-sm font-semibold uppercase tracking-wider transition-colors ${
                                    selectedExercise === key
                                        ? "bg-green-400 text-zinc-950"
                                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                                } ${isPending ? DISABLED : ""}`}
                                disabled={isPending}
                            >
                                {EXERCISES[key].name}
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={switchArms}
                        disabled={cameraOn}
                        className={`${BUTTON} bg-zinc-800 text-zinc-100 hover:bg-zinc-700 ${cameraOn ? DISABLED : ""}`}
                    >
                        Switch arms
                    </button>
                </div>
            </div>

            <div className="flex flex-wrap gap-2">
                <button
                    onClick={launchWebcam}
                    disabled={isPending}
                    className={`${BUTTON} bg-green-400 text-zinc-950 hover:bg-green-300 ${isPending ? DISABLED : ""}`}
                >
                    New session
                </button>
                <button
                    onClick={tryAgain ? retryAnalysis : stopWebcam}
                    disabled={isPending || !ableToSave}
                    className={`${BUTTON} bg-zinc-800 text-green-300 hover:bg-zinc-700 ${isPending || !ableToSave ? DISABLED : ""}`}
                >
                    {isPending ? "Saving and analyzing…" : tryAgain ? "Try analysis again" : "Save and analyze"}
                </button>
                <button
                    onClick={stopWebcam2}
                    disabled={isPending || !ableToSave}
                    className={`${BUTTON} bg-red-950 text-red-300 hover:bg-red-900 ${isPending || !ableToSave ? DISABLED : ""}`}
                >
                    Stop and reset
                </button>
            </div>
        </section>

        {/* Dataset recorder: dev-only tool for collecting classifier training data */}
        {SHOW_RECORDER && (
            <section className="mx-auto w-full max-w-6xl px-6 pb-10">
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
                    Dataset recorder <span className="text-zinc-600">· dev only</span>
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex flex-wrap gap-1 rounded-sm bg-zinc-900 p-1">
                        {RECORDING_LABELS.map(({ key, name }) => (
                            <button
                                key={key}
                                onClick={() => setRecordLabel(key)}
                                disabled={isRecording}
                                className={`rounded-sm px-4 py-2.5 text-sm font-semibold uppercase tracking-wider transition-colors ${
                                    recordLabel === key
                                        ? "bg-zinc-100 text-zinc-950"
                                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                                } ${isRecording ? DISABLED : ""}`}
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={isRecording ? finishRecording : startRecording}
                        disabled={!cameraOn}
                        className={`${BUTTON} ${
                            isRecording ? "bg-red-500 text-zinc-950 hover:bg-red-400" : "bg-zinc-800 text-zinc-100 hover:bg-zinc-700"
                        } ${!cameraOn ? DISABLED : ""}`}
                    >
                        {isRecording ? "Stop and download" : "Record"}
                    </button>
                    <p className="text-sm text-zinc-400" role="status">
                        {isRecording
                            ? `Recording ${RECORDING_LABELS.find((l) => l.key === recordLabel)?.name}… ${recordedFrames} frames`
                            : lastSavedFile
                                ? `Saved: ${lastSavedFile}`
                                : cameraOn
                                    ? "Pick a label, then record a set."
                                    : "Start a session to record."}
                    </p>
                </div>
            </section>
        )}

        {/* Camera + feedback: a full-width band, not floating cards */}
        <section className="w-full bg-zinc-900">
            <div className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-10 lg:grid-cols-[2fr_1fr]">

                {/* Video + canvas overlay */}
                <div className="relative min-h-[360px] overflow-hidden rounded-sm bg-black">
                    <video ref={videoRef} autoPlay playsInline muted className="block w-full" />
                    <canvas
                        ref={canvasRef}
                        className="pointer-events-none absolute inset-0 h-full w-full"
                    />

                    {!cameraOn && !isloading && (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-zinc-600">
                                Camera off
                            </p>
                        </div>
                    )}
                    {isloading && <div className="absolute inset-0 flex items-center justify-center">
                        <RainLoader barWidthRatio = {0.175} borderRadius= {3} glowIntensity= "none" gap={10} barCount= "5" duration= "1050" color= "rgb(106, 218, 122) "/>
                    </div>}
                    {cameraOn && <div className="absolute left-0 top-0 bg-zinc-950/85 px-5 py-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">Reps</p>
                        <p
                            className="text-6xl font-extrabold leading-none tabular-nums text-green-400"
                            style={{ fontFamily: "var(--font-display)" }}
                        >
                            {reps}
                        </p>
                        {partialReps > 0 && (
                            <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                +{partialReps} partial
                            </p>
                        )}
                    </div>}
                </div>

                {/* Feedback */}
                <div>
                    <h2
                        className="text-4xl font-extrabold uppercase leading-none text-zinc-50"
                        style={{ fontFamily: "var(--font-display)" }}
                    >
                        Coach
                    </h2>
                    <span className="mt-4 block h-1 w-10 bg-green-400" />

                    <div className="mt-6">
                        {isPending && <div>
                            <RainLoader size= "xs" barWidthRatio = {0.375} borderRadius= {3} glowIntensity= "none" gap={5} barCount= "5" duration= "1050" color= "rgb(106, 218, 122) "/>
                        </div>}

                        {!isPending && feedback && (
                            <p className="whitespace-pre-line leading-relaxed text-zinc-200">
                                {feedback}
                            </p>
                        )}
                    </div>
                </div>

            </div>
        </section>
    </main>
    )
}

