import { prisma } from "../../../library/prisma";
import { auth } from "@clerk/nextjs/server";
import { summarizeSet } from "../../../library/formMetrics";

const DAILY_LIMIT = 9999;

export async function POST(request) {

    const { userId } = await auth();

    if (!userId) {
        return Response.json({ notes: "Sign in for AI analysis!" }, { error: "Not signed in" }, { status: 401 });
    }

    const { exercise, repHistory, partialReps = 0 } = await request.json();
    if (!repHistory || repHistory.length === 0) {
        return Response.json({ notes: "No reps recorded." });
    }

    // same local-date trick as groupByDay, avoids the UTC bucketing bug
    const day = new Date().toLocaleDateString("en-CA"); // -> "2026-07-15"

    // atomically bump the counter and read the new value back
    const usage = await prisma.coachUsage.upsert({
        where:  { userId_day: { userId, day } },
        update: { count: { increment: 1 } },
        create: { userId, day, count: 1 },
    });

    if (usage.count > DAILY_LIMIT) {
        return Response.json(
            { notes: "Sorry but you reached the daily coaching limit, try again in a day or so (Your workout was still saved to the dashboard)." },
            { error: "Maximun API calls within allowed time period." },
            { status: 429 }               // 429 = "Too Many Requests"
        );
    }

    // doing arithmetic here since LLMs are bad at it (same helper the tracker uses)
    const summary = summarizeSet(repHistory, Number(partialReps) || 0);

    const prompt = `You are a strength coach reviewing a single set, analyzed by a
        2D webcam pose-detection system.

        EXERCISE: ${exercise}

        HOW TO READ THE DATA:
        The system tracks the angle at one joint (knee for squats, elbow for curls and
        extensions), from 3D pose estimates, smoothed. All times are in seconds.
        - minAngle = the deepest point of the rep. SMALLER = deeper range of motion.
        - maxAngle = the most extended point. Near 170-180 = full lockout/extension.
        - duration = time for the full rep. Under ~1s usually means momentum, not control.
        - eccentric / concentric = time in the lowering / lifting half of the rep.
          bottomPause = time held at the deepest point.
        - score = 0-100 form score computed from the numbers (range of motion, tempo and
          the checks below). flags = what lowered it:
            shallow, incomplete_lockout, rushed, fast_eccentric (lowered in under 0.4s),
            elbow_drift (upper arm moved relative to the torso by more than 20 degrees),
            body_swing (torso rocked more than 12 degrees during a curl),
            torso_lean (torso more than 50 degrees from vertical at the bottom of a squat),
            low_confidence (joints were hard to see; trust that rep's numbers less).
        - metrics = the raw numbers behind those checks, in degrees.
        - partialReps (in the summary) = reps started but not taken deep enough to count.
        - concentricSlowdownPct = how much slower the lifting half got from the first to
          the last third of the set; a large positive number suggests fatigue.

        SET SUMMARY:
        ${JSON.stringify(summary, null, 2)}

        PER-REP DATA (in order):
        ${JSON.stringify(repHistory)}

        YOUR TASK:
        Give 2-3 sentences of feedback. Ground every claim in a specific number from the
        data above, cite the rep number or the angle. Look for: reps that got shallower
        or slower as the set progressed (fatigue), incomplete lockouts, rushed or dropped
        reps, partial reps, and any flag that repeats across several reps.

        VOCABULARY (words you should try to use, however don't force it if not neccesary)
        - eccentric, concentric

        IMPORTANT LIMITS: do not violate these:
        - You only have the measurements above. You CANNOT see spine rounding, knee
        tracking (caving in), grip, shoulder placement, or bar path. Never comment on them.
        Torso angle and elbow movement are measured, so you may comment on those.
        - If the data looks consistent and complete, say so plainly. Do not invent a flaw.
        - Address the lifter directly. No preamble, no headings, no markdown.
        -Do not be too strict, assuming the user is a beginner you can be leinient on the star ratings while not corrupting integrity of the advice`;

    //Res = Response status from the Gemini API.
    const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    responseMimeType: "application/json",
                    responseSchema: {
                        type: "object",
                        properties: {
                            feedback: { type: "string" },
                            rating:   { type: "integer" },
                        },
                        required: ["feedback", "rating"],
                    },
                },
            }),
        }
    );

    //data which is what the Gemini API returns.
    const data = await res.json();


    if (!res.ok || !data.candidates) {
        console.error("Gemini error:", JSON.stringify(data));
        
        //If error was with res then the AI coach is busy, otherwise the data is not valid. Still regardless log and return error number.
        const message = res.status === 503
            ? "The coach is having problems right now - your workout was still saved."
            : "The coach didn't give a valid response - your workout was still saved.";

        return Response.json({ notes: message }, { status: res.status });
    }

    const raw = data.candidates[0].content.parts[0].text;

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        // if parsing fails for some reason
        parsed = null;

        return Response.json({ notes: "The coach is having problems right now - your workout was still saved." });
    }

    const ratingOk = parsed && Number.isInteger(parsed.rating) && parsed.rating >= 0 && parsed.rating <= 5;

    console.log("GEMINI RESPONSE:", JSON.stringify(data, null, 2));

    return Response.json({
        feedback:  parsed?.feedback ?? "The coach didn't give a valid response - your workout was still saved.",
        rating: ratingOk ? parsed.rating : null,   // null → dashboard just shows no badge
    });
    
}