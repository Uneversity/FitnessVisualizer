// Per-rep form metrics, computed from MediaPipe pose landmarks.
//
// No React and no browser APIs in here, so the tracker page can feed it frames and the
// coach route can import summarizeSet() on the server.
//
// Pipeline for each video frame:
//   1. pick 3D world landmarks (meters, hip-centred) when the joints are visible enough,
//      otherwise fall back to the 2D image landmarks, otherwise skip the frame
//   2. measure the main joint angle and smooth it with a One Euro filter
//   3. run the rep state machine: top -> down -> rising -> (rep complete) -> top
//   4. when a rep completes, split it into phases (eccentric / bottom pause / concentric),
//      run the exercise's extra checks, and give it a 0-100 score with flags

// ---------------------------------------------------------------------------
// MediaPipe pose landmark indices
// ---------------------------------------------------------------------------
const L = {
    leftShoulder: 11, rightShoulder: 12,
    leftElbow: 13, rightElbow: 14,
    leftWrist: 15, rightWrist: 16,
    leftHip: 23, rightHip: 24,
    leftKnee: 25, rightKnee: 26,
    leftAnkle: 27, rightAnkle: 28,
};

// A joint whose visibility is below this is treated as a guess and the frame is skipped.
export const MIN_VISIBILITY = 0.5;

// ---------------------------------------------------------------------------
// Vector helpers. Points are {x, y, z?}; a missing z counts as 0, so the same code
// works for 2D image points and 3D world points.
// ---------------------------------------------------------------------------
function sub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) };
}

function mid(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 };
}

// Angle between two vectors, in degrees (0-180).
export function angleBetween(u, v) {
    const dot = u.x * v.x + u.y * v.y + u.z * v.z;
    const len = Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z);
    if (len === 0) return 0;
    const cos = Math.min(1, Math.max(-1, dot / len));
    return (Math.acos(cos) * 180) / Math.PI;
}

// Angle at joint b formed by a-b-c, in degrees (0-180).
export function jointAngle(a, b, c) {
    return angleBetween(sub(a, b), sub(c, b));
}

// How far a vector leans away from vertical, in degrees (0 = straight up or down).
// Works whichever way the y axis points.
function leanFromVertical(v) {
    const a = angleBetween(v, { x: 0, y: 1, z: 0 });
    return Math.min(a, 180 - a);
}

// ---------------------------------------------------------------------------
// One Euro filter (Casiez et al. 2012): smooths jitter when the joint is still
// but follows quickly when it moves, which a plain moving average can't do.
// ---------------------------------------------------------------------------
export class OneEuroFilter {
    constructor({ minCutoff = 1.5, beta = 0.03, dCutoff = 1.0 } = {}) {
        this.minCutoff = minCutoff; // Hz: lower = smoother at rest, more lag
        this.beta = beta;           // how much the cutoff rises with speed
        this.dCutoff = dCutoff;     // Hz: smoothing for the speed estimate itself
        this.reset();
    }

    reset() {
        this.xPrev = null;
        this.dxPrev = 0;
        this.tPrev = null;
    }

    static alpha(cutoff, dtSeconds) {
        const tau = 1 / (2 * Math.PI * cutoff);
        return 1 / (1 + tau / dtSeconds);
    }

    filter(x, tMs) {
        if (this.xPrev === null) {
            this.xPrev = x;
            this.tPrev = tMs;
            return x;
        }
        const dt = Math.max((tMs - this.tPrev) / 1000, 1e-3);
        const dx = (x - this.xPrev) / dt;
        const aD = OneEuroFilter.alpha(this.dCutoff, dt);
        const dxHat = aD * dx + (1 - aD) * this.dxPrev;
        const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
        const a = OneEuroFilter.alpha(cutoff, dt);
        const xHat = a * x + (1 - a) * this.xPrev;
        this.xPrev = xHat;
        this.dxPrev = dxHat;
        this.tPrev = tMs;
        return xHat;
    }
}

// ---------------------------------------------------------------------------
// Exercise config
//
//   points / pointsLeft  the three landmarks whose middle joint is the tracked angle
//   down / up            counting thresholds: below `down` then above `up` = one rep
//   closingPhase         which half of the lift the angle getting smaller is: for a squat
//                        or extension it's the lowering (eccentric) half, for a curl
//                        it's the lifting (concentric) half
//   ideal                stricter targets used only for scoring (bottom = how deep,
//                        top = how straight); counting still uses down/up
//   extras(lm, side)     extra per-frame measurements for this exercise
//   checks(rep)          flags raised from those measurements: [{flag, penalty}]
// ---------------------------------------------------------------------------

// Upper arm relative to the torso. If this changes a lot during a curl or extension,
// the elbow is moving instead of staying pinned.
function upperArmToTorso(lm, side) {
    const s = lm[side === "left" ? L.leftShoulder : L.rightShoulder];
    const e = lm[side === "left" ? L.leftElbow : L.rightElbow];
    const h = lm[side === "left" ? L.leftHip : L.rightHip];
    return angleBetween(sub(e, s), sub(h, s));
}

// Torso angle from vertical, from the midpoint of the hips to the midpoint of the shoulders.
function torsoLean(lm) {
    const shoulders = mid(lm[L.leftShoulder], lm[L.rightShoulder]);
    const hips = mid(lm[L.leftHip], lm[L.rightHip]);
    return leanFromVertical(sub(shoulders, hips));
}

function range(values) {
    const v = values.filter((x) => x != null);
    return v.length ? Math.max(...v) - Math.min(...v) : null;
}

// Limits behind the form flags. Exported so the coach prompt (app/api/aicoach/route.js)
// describes the same numbers the checks use: change them here and both stay in step.
export const FORM_LIMITS = {
    elbowDriftDegrees: 20,     // upper arm moving against the torso, curls and extensions
    bodySwingDegrees: 12,      // torso rocking during a curl
    torsoLeanDegrees: 50,      // torso from vertical at the bottom of a squat
    rushedSeconds: 1.0,        // whole rep faster than this
    fastEccentricSeconds: 0.4, // lowering half faster than this
    lowConfidenceShare: 0.3,   // share of a rep's frames skipped before it's flagged
};

const armChecks = (driftLimit, swingLimit) => (rep) => {
    const out = [];
    if (rep.metrics.elbowDrift != null && rep.metrics.elbowDrift > driftLimit) {
        out.push({ flag: "elbow_drift", penalty: 15 });
    }
    if (swingLimit != null && rep.metrics.bodySwing != null && rep.metrics.bodySwing > swingLimit) {
        out.push({ flag: "body_swing", penalty: 15 });
    }
    return out;
};

const armExtras = (lm, side) => ({
    upperArm: upperArmToTorso(lm, side),
    torso: torsoLean(lm),
});

const armMetrics = (samples) => ({
    elbowDrift: round1(range(samples.map((s) => s.extras.upperArm))),
    bodySwing: round1(range(samples.map((s) => s.extras.torso))),
});

export const EXERCISES = {
    squat: {
        name: "Squat",
        points: [L.rightHip, L.rightKnee, L.rightAnkle],
        down: 90,
        up: 160,
        closingPhase: "eccentric",
        ideal: { bottom: 80, top: 170 },
        extras: (lm) => ({ torso: torsoLean(lm) }),
        metrics: (samples, bottom) => ({
            // torso lean at the deepest point of the rep
            torsoLeanAtBottom: round1(bottom.extras.torso),
        }),
        checks: (rep) =>
            rep.metrics.torsoLeanAtBottom != null && rep.metrics.torsoLeanAtBottom > FORM_LIMITS.torsoLeanDegrees
                ? [{ flag: "torso_lean", penalty: 10 }]
                : [],
    },
    bicepCurl: {
        name: "Bicep Curl",
        points: [L.rightShoulder, L.rightElbow, L.rightWrist],
        pointsLeft: [L.leftShoulder, L.leftElbow, L.leftWrist],
        down: 55,
        up: 160,
        closingPhase: "concentric",
        ideal: { bottom: 45, top: 165 },
        extras: armExtras,
        metrics: armMetrics,
        checks: armChecks(FORM_LIMITS.elbowDriftDegrees, FORM_LIMITS.bodySwingDegrees),
    },
    tricepExtension: {
        name: "Tricep Extension",
        points: [L.rightShoulder, L.rightElbow, L.rightWrist],
        pointsLeft: [L.leftShoulder, L.leftElbow, L.leftWrist],
        down: 90,
        up: 160,
        closingPhase: "eccentric",
        ideal: { bottom: 70, top: 165 },
        extras: armExtras,
        metrics: armMetrics,
        // no swing check: overhead and pushdown variants lean differently on purpose
        checks: armChecks(FORM_LIMITS.elbowDriftDegrees, null),
    },
};

// ---------------------------------------------------------------------------
// Rep state machine tuning
// ---------------------------------------------------------------------------
const TOP_BAND = 4;          // degrees: within this of the peak still counts as "at the top"
const BOTTOM_BAND = 3;       // degrees: within this of the deepest point counts as the pause
const PARTIAL_DROP = 25;     // degrees: dip at least this far below the top to be a partial rep
const PARTIAL_RETURN = 10;   // ...and come back to within this of the top
const LOCKOUT_SETTLE_MS = 150; // finish the rep once the angle stops rising for this long
const RISE_PROGRESS = 1;     // degrees: a rise smaller than this isn't "still straightening".
                             // The smoothing filter creeps up by fractions of a degree after
                             // the arm stops, which used to hold the rep open for seconds.
const MAX_REP_MS = 15000;    // a "rep" longer than this is abandoned (user walked off, etc.)
const LOW_CONFIDENCE_SHARE = FORM_LIMITS.lowConfidenceShare;

const RUSHED_SECONDS = FORM_LIMITS.rushedSeconds;
const FAST_ECCENTRIC_SECONDS = FORM_LIMITS.fastEccentricSeconds;

function round1(x) {
    return x == null ? null : Math.round(x * 10) / 10;
}

function round2(x) {
    return Math.round(x * 100) / 100;
}

// ---------------------------------------------------------------------------
// RepTracker: feed it one frame at a time.
// ---------------------------------------------------------------------------
export class RepTracker {
    constructor(exerciseKey, { side = "right" } = {}) {
        this.exerciseKey = exerciseKey;
        this.exercise = EXERCISES[exerciseKey];
        this.side = this.exercise.pointsLeft ? side : "right";
        this.filter = new OneEuroFilter();
        this.reps = [];
        this.partialReps = 0;
        this.resetPhase();
    }

    get indices() {
        return this.side === "left" && this.exercise.pointsLeft
            ? this.exercise.pointsLeft
            : this.exercise.points;
    }

    resetPhase(seed = null) {
        this.stage = "top";
        // samples of the current rep, starting at the moment it left the top
        this.samples = seed ? [seed] : [];
        this.peakAngle = seed ? seed.angle : -Infinity;
        this.minSinceTop = Infinity;
        this.skippedFrames = 0;
        this.risingMax = null;
        this.risingMaxTime = null;
        this.risingProgressAngle = null; // the last rise big enough to restart the settle timer
    }

    // UI helper: "down" while a rep is in progress, "up" otherwise.
    get uiStage() {
        return this.stage === "top" ? "up" : "down";
    }

    // When the current rep left the top, or null if no rep is in progress.
    get repStartTime() {
        return this.stage === "top" ? null : this.samples[0]?.t ?? null;
    }

    // frame: { t (ms), landmarks (2D, normalized), worldLandmarks (3D, meters), aspect (width/height) }
    // returns: { angle, confident, stage, completedRep, partialRep }
    feed({ t, landmarks, worldLandmarks, aspect = 1 }) {
        const result = { angle: null, confident: false, stage: this.uiStage, completedRep: null, partialRep: false };
        if (!landmarks) return result;

        const [ai, bi, ci] = this.indices;
        const visible = [ai, bi, ci].every((i) => (landmarks[i]?.visibility ?? 1) >= MIN_VISIBILITY);

        if (!visible) {
            // Counted even before the rep is officially "down": if the joints vanish right
            // as the rep starts, the next visible frame may already be near the bottom.
            // Reset whenever the user is back at the top.
            this.skippedFrames += 1;
            return result;
        }

        // 3D world landmarks when available; otherwise 2D with x stretched to the
        // video's aspect ratio so angles aren't squashed.
        const lm = worldLandmarks
            ? worldLandmarks
            : landmarks.map((p) => ({ x: p.x * aspect, y: p.y, z: 0, visibility: p.visibility }));

        const raw = jointAngle(lm[ai], lm[bi], lm[ci]);
        const angle = this.filter.filter(raw, t);
        const extras = this.exercise.extras ? this.exercise.extras(lm, this.side) : {};
        const sample = { t, angle, extras };

        result.angle = angle;
        result.confident = true;

        const { down, up } = this.exercise;

        if (this.stage === "top") {
            if (angle >= this.peakAngle - TOP_BAND) {
                // still at the top: the rep, if one comes, starts from here
                this.peakAngle = Math.max(this.peakAngle, angle);
                this.samples = [sample];
                this.minSinceTop = angle;
                this.skippedFrames = 0;
            } else {
                this.samples.push(sample);
                this.minSinceTop = Math.min(this.minSinceTop, angle);

                if (angle < down) {
                    this.stage = "down";
                } else if (
                    this.minSinceTop <= this.peakAngle - PARTIAL_DROP &&
                    angle >= this.peakAngle - PARTIAL_RETURN
                ) {
                    // went part of the way down and came back without reaching the bottom
                    this.partialReps += 1;
                    result.partialRep = true;
                    this.resetPhase(sample);
                }
            }
        } else if (this.stage === "down") {
            this.samples.push(sample);
            if (angle > up) {
                this.stage = "rising";
                this.risingMax = angle;
                this.risingMaxTime = t;
                this.risingProgressAngle = angle;
            }
        } else if (this.stage === "rising") {
            this.samples.push(sample);
            // risingMax always tracks the true peak (used for the lockout measurement)...
            this.risingMax = Math.max(this.risingMax, angle);
            // ...but only a real rise of RISE_PROGRESS or more restarts the settle timer
            if (angle >= this.risingProgressAngle + RISE_PROGRESS) {
                this.risingProgressAngle = angle;
                this.risingMaxTime = t;
            }
            const startedBack = angle < this.risingMax - TOP_BAND;
            const settled = t - this.risingMaxTime >= LOCKOUT_SETTLE_MS;
            if (startedBack || settled) {
                result.completedRep = this.finishRep();
            }
        }

        // Give up on a rep that never finishes, e.g. the user walked out of frame at the bottom.
        if (this.stage !== "top" && this.samples.length && t - this.samples[0].t > MAX_REP_MS) {
            this.resetPhase(sample);
        }

        result.stage = this.uiStage;
        return result;
    }

    finishRep() {
        const all = this.samples;

        // The rep ends at the first frame that reaches the lockout band, so a long
        // hold at the top isn't counted as part of this rep.
        let bottomIdx = 0;
        for (let i = 1; i < all.length; i++) if (all[i].angle < all[bottomIdx].angle) bottomIdx = i;
        let endIdx = all.length - 1;
        for (let i = bottomIdx + 1; i < all.length; i++) {
            if (all[i].angle >= this.risingMax - TOP_BAND) {
                endIdx = i;
                break;
            }
        }
        const samples = all.slice(0, endIdx + 1);
        const leftover = all.slice(endIdx + 1);

        const rep = analyzeRep(samples, this.exercise, {
            number: this.reps.length + 1,
            skippedShare: this.skippedFrames / (samples.length + this.skippedFrames),
        });
        this.reps.push(rep);

        // The next rep's "top" phase starts from the end of this one.
        const seed = samples[samples.length - 1];
        this.resetPhase(seed);
        for (const s of leftover) {
            if (s.angle >= this.peakAngle - TOP_BAND) {
                this.peakAngle = Math.max(this.peakAngle, s.angle);
                this.samples = [s];
            } else {
                this.samples.push(s);
            }
        }
        return rep;
    }
}

// ---------------------------------------------------------------------------
// Turn one rep's samples into metrics, flags and a score.
// ---------------------------------------------------------------------------
export function analyzeRep(samples, exercise, { number, skippedShare = 0 }) {
    const start = samples[0];
    const end = samples[samples.length - 1];

    let bottomIdx = 0;
    let maxAngle = -Infinity;
    for (let i = 0; i < samples.length; i++) {
        if (samples[i].angle < samples[bottomIdx].angle) bottomIdx = i;
        maxAngle = Math.max(maxAngle, samples[i].angle);
    }
    const bottom = samples[bottomIdx];
    const minAngle = bottom.angle;

    // Bottom pause: the unbroken stretch around the deepest frame within BOTTOM_BAND of it.
    let first = bottomIdx;
    let last = bottomIdx;
    while (first > 0 && samples[first - 1].angle <= minAngle + BOTTOM_BAND) first--;
    while (last < samples.length - 1 && samples[last + 1].angle <= minAngle + BOTTOM_BAND) last++;

    const duration = (end.t - start.t) / 1000;
    const closing = (samples[first].t - start.t) / 1000;   // angle getting smaller
    const bottomPause = (samples[last].t - samples[first].t) / 1000;
    const opening = (end.t - samples[last].t) / 1000;      // angle getting bigger again
    const closingIsEccentric = exercise.closingPhase !== "concentric";
    const eccentric = closingIsEccentric ? closing : opening;
    const concentric = closingIsEccentric ? opening : closing;

    const metrics = exercise.metrics ? exercise.metrics(samples, bottom) : {};

    const rep = {
        number,
        minAngle: round1(minAngle),
        maxAngle: round1(maxAngle),
        duration: round2(duration),
        eccentric: round2(eccentric),
        concentric: round2(concentric),
        bottomPause: round2(bottomPause),
        metrics,
        flags: [],
        score: 100,
    };

    const penalties = [];

    // Range of motion against the ideal targets: 1 point per degree short, max 20 each.
    const depthShort = minAngle - exercise.ideal.bottom;
    if (depthShort > 0) penalties.push({ flag: depthShort > 5 ? "shallow" : null, penalty: Math.min(20, depthShort) });
    const lockoutShort = exercise.ideal.top - maxAngle;
    if (lockoutShort > 0) penalties.push({ flag: lockoutShort > 5 ? "incomplete_lockout" : null, penalty: Math.min(20, lockoutShort) });

    // Tempo
    if (duration < RUSHED_SECONDS) penalties.push({ flag: "rushed", penalty: 15 });
    if (eccentric < FAST_ECCENTRIC_SECONDS) penalties.push({ flag: "fast_eccentric", penalty: 10 });

    // Exercise-specific checks
    if (exercise.checks) penalties.push(...exercise.checks(rep));

    for (const p of penalties) {
        rep.score -= p.penalty;
        if (p.flag) rep.flags.push(p.flag);
    }
    rep.score = Math.max(0, Math.round(rep.score));

    // Not a form problem, but the coach (and the user) should know the numbers are shakier.
    if (skippedShare > LOW_CONFIDENCE_SHARE) rep.flags.push("low_confidence");

    return rep;
}

// ---------------------------------------------------------------------------
// Set-level summary, shared by the tracker (for saving) and the coach route.
// ---------------------------------------------------------------------------
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

export function summarizeSet(reps, partialReps = 0) {
    if (!reps.length) return null;

    const flagCounts = {};
    for (const r of reps) for (const f of r.flags ?? []) flagCounts[f] = (flagCounts[f] ?? 0) + 1;

    // Fatigue signal: how much slower the lifting half got from the first third
    // of the set to the last third. Only meaningful with a few reps.
    let concentricSlowdownPct = null;
    if (reps.length >= 6) {
        const third = Math.floor(reps.length / 3);
        const early = mean(reps.slice(0, third).map((r) => r.concentric));
        const late = mean(reps.slice(-third).map((r) => r.concentric));
        if (early > 0) concentricSlowdownPct = Math.round(((late - early) / early) * 100);
    }

    const durations = reps.map((r) => r.duration);
    return {
        totalReps: reps.length,
        partialReps,
        avgScore: Math.round(mean(reps.map((r) => r.score))),
        lowestScore: Math.min(...reps.map((r) => r.score)),
        avgDepth: round1(mean(reps.map((r) => r.minAngle))),
        worstDepth: Math.max(...reps.map((r) => r.minAngle)), // LARGER angle = shallower rep
        bestDepth: Math.min(...reps.map((r) => r.minAngle)),
        avgLockout: round1(mean(reps.map((r) => r.maxAngle))),
        avgDurationSeconds: round2(mean(durations)),
        fastestRepSeconds: Math.min(...durations),
        avgEccentricSeconds: round2(mean(reps.map((r) => r.eccentric))),
        avgConcentricSeconds: round2(mean(reps.map((r) => r.concentric))),
        concentricSlowdownPct,
        flagCounts,
    };
}

// Labels for showing flags to people.
export const FLAG_LABELS = {
    shallow: "shallow",
    incomplete_lockout: "no full lockout",
    rushed: "rushed",
    fast_eccentric: "dropped too fast",
    elbow_drift: "elbow drifting",
    body_swing: "body swing",
    torso_lean: "leaning forward",
    low_confidence: "joints hard to see",
};
