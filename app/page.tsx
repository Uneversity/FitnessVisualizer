import Link from "next/link";
import GymPattern from "./components/GymPattern";
import RepDemo from "./components/RepDemo";
import NeonGlow from "./components/neonblade-ui/neon-glow";
import { fontVariables } from "./fonts";

const STEPS = [
    {
        title: "Pick your lift",
        body: "Squat or bicep curl. Each one watches a different joint; the knee, or the elbow.",
    },
    {
        title: "Move in frame",
        body: "Your camera finds 33 points on your body, 60 times a second. Nothing leaves the browser.",
    },
    {
        title: "Watch it stack up",
        body: "Every finished set is saved automatically and charted on your dashboard.",
    },
];

export default function Home() {
    return (
        <main
            className={`${fontVariables} relative min-h-screen overflow-hidden bg-zinc-950 text-zinc-200`}
            style={{ fontFamily: "var(--font-body)" }}
        >
            {/* Background layer: the pattern, faded out toward the left where the headline sits. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[44rem]">
                <GymPattern />
                <div
                    className="absolute inset-0"
                    style={{
                        background:
                            "linear-gradient(100deg, rgba(9,9,11,1) 0%, rgba(9,9,11,0.92) 45%, rgba(9,9,11,0.55) 100%), linear-gradient(to bottom, transparent 60%, rgba(9,9,11,1) 100%)",
                    }}
                />
            </div>

            {/* Hero */}
            <section className="relative mx-auto w-full max-w-6xl px-6 pt-20 pb-24 sm:pt-28">
                <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.2em] text-green-400">
                    <span className="h-1 w-10 bg-green-400" />
                    Powered by your webcam
                </p>

                <h1
                    className="mt-6 text-6xl font-extrabold uppercase leading-[0.9] tracking-tight text-zinc-50 sm:text-8xl"
                    style={{ fontFamily: "var(--font-display)" }}
                >
                    <span className="block">Your camera</span>
                    <span className="block">counts the reps</span>
                    <NeonGlow colors="rgb(106, 218, 122)" glowIntensity="subtle" className="block">
                        for you.
                    </NeonGlow>
                </h1>

                <p className="mt-8 max-w-md text-lg leading-relaxed text-zinc-400">
                    Open the tracker, pick a lift, and start moving with real feedback on every rep.
                </p>

                <div className="mt-10 flex flex-wrap gap-3">
                    <Link
                        href="/tracker"
                        className="rounded-sm bg-green-400 px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-zinc-950 transition-colors hover:bg-green-300"
                    >
                        Start a workout
                    </Link>
                    <Link
                        href="/dashboard"
                        className="rounded-sm bg-zinc-800 px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-zinc-100 transition-colors hover:bg-zinc-700"
                    >
                        See your history
                    </Link>
                </div>
            </section>

            {/* The interactive bit: a full-width band, not a floating card */}
            <RepDemo />

            {/* How it works: heading on one side, a numbered list on the other */}
            <section className="relative mx-auto grid w-full max-w-6xl gap-12 px-6 py-24 md:grid-cols-[1fr_2fr]">
                <h2
                    className="text-5xl font-extrabold uppercase leading-none text-zinc-50"
                    style={{ fontFamily: "var(--font-display)" }}
                >
                    How it
                    <br />
                    works
                </h2>

                <ol className="space-y-10">
                    {STEPS.map((step, index) => (
                        <li key={step.title} className="flex gap-6">
                            <span
                                className="w-14 shrink-0 text-5xl font-extrabold leading-none text-green-400"
                                style={{ fontFamily: "var(--font-display)" }}
                            >
                                {String(index + 1).padStart(2, "0")}
                            </span>
                            <div>
                                <h3
                                    className="text-2xl font-semibold uppercase tracking-wide text-zinc-50"
                                    style={{ fontFamily: "var(--font-display)" }}
                                >
                                    {step.title}
                                </h3>
                                <p className="mt-1 max-w-lg leading-relaxed text-zinc-400">{step.body}</p>
                            </div>
                        </li>
                    ))}
                </ol>
            </section>
        </main>
    );
}
