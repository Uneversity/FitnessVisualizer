import { prisma } from "../../../library/prisma";
import { auth } from "@clerk/nextjs/server";

export async function POST(request) {

    const { userId } = await auth();
    
    if (!userId) {
        return Response.json("Unauthorized", {status: 401});
    }
    else if (userId) {

        const body = await request.json();
        const repDetails = cleanReps(body.repDetails);

        // average form score for the set; null when there are no per-rep metrics
        const formScore = repDetails.length
            ? Math.round(repDetails.reduce((sum, r) => sum + r.score, 0) / repDetails.length)
            : null;

        const workout = await prisma.workout.create({
            data: {
                exercise: body.exercise,
                reps: body.reps,
                feedback: body.feedback,
                rating: body.rating,
                partialReps: toInt(body.partialReps, 0, 1000) ?? 0,
                formScore,
                userId,
                // nested create: the Rep rows are written in the same transaction
                repDetails: { create: repDetails },
            },

        });

        return Response.json(workout);
    }
}

export async function GET() {

    const { userId } = await auth();
    
    if (!userId) {
        return Response.json("Unauthorized", {status: 401});
    }
    else if (userId) {

        const workouts = await prisma.workout.findMany({
        orderBy: {createdAt: "desc"},
        where: {userId}
        });

        return Response.json(workouts);
    }

}

// ---------------------------------------------------------------------------
// The rep data comes from the browser, so check it before it goes in the database:
// numbers must be finite and in range, flags must be short strings, and a set can't
// have an absurd number of reps.
// ---------------------------------------------------------------------------
const MAX_REPS_PER_SET = 500;

function toNum(value, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

function toInt(value, min, max) {
    const n = toNum(value, min, max);
    return n == null ? null : Math.round(n);
}

function cleanReps(raw) {
    if (!Array.isArray(raw)) return [];

    return raw.slice(0, MAX_REPS_PER_SET).flatMap((r, i) => {
        const rep = {
            number: toInt(r?.number, 1, MAX_REPS_PER_SET) ?? i + 1,
            minAngle: toNum(r?.minAngle, 0, 180),
            maxAngle: toNum(r?.maxAngle, 0, 180),
            duration: toNum(r?.duration, 0, 120),
            eccentric: toNum(r?.eccentric, 0, 120),
            concentric: toNum(r?.concentric, 0, 120),
            bottomPause: toNum(r?.bottomPause, 0, 120),
            score: toInt(r?.score, 0, 100),
        };
        // drop a rep with any required number missing rather than storing garbage
        if (Object.values(rep).some((v) => v == null)) return [];

        rep.flags = Array.isArray(r.flags)
            ? r.flags.filter((f) => typeof f === "string").slice(0, 20).map((f) => f.slice(0, 40))
            : [];

        // metrics: only keep flat numeric values (they're things like torso lean in degrees)
        const metrics = {};
        if (r.metrics && typeof r.metrics === "object") {
            for (const [key, value] of Object.entries(r.metrics).slice(0, 20)) {
                const n = toNum(value, -1e6, 1e6);
                if (n != null) metrics[key.slice(0, 40)] = n;
            }
        }
        rep.metrics = metrics;

        return [rep];
    });
}
