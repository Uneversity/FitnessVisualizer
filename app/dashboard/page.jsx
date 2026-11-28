"use client"
import { useState, useEffect } from "react"
import { fontVariables } from "../fonts";

// Headline/number type, shared with the home and tracker pages.
const DISPLAY = { fontFamily: "var(--font-display)" };
// Solid, near-square nav buttons (no outlines).
const NAV_BUTTON = "rounded-sm bg-zinc-800 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-zinc-800";
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from "recharts";


export default function DashboardPage(){

const [workouts, setWorkouts] = useState([]);
const [selected, setSelected] = useState(null);   // workout whose feedback modal is open

// rating (0-5) → word bucket. Derived here, never stored, single source of truth.
const CATEGORY = ["Not optimal", "Not optimal", "Suboptimal", "Suboptimal", "Optimal", "Flawless"];
function stars(rating) {
    return "★".repeat(rating) + "☆".repeat(5 - rating);
}

function groupByDay(workouts) {
    const map = new Map();

    for (const w of workouts) {
        const d = new Date(w.createdAt);
        // Local-date key: "2026-07-12". Sortable as a plain string.
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

        if (!map.has(key)) {
            map.set(key, {
                key,
                label: d.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                }),
                items: [],
                totalReps: 0,
            });
        }

        const group = map.get(key);
        group.items.push(w);
        group.totalReps += w.reps;
    }

    // Newest day first
    return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
}

function capitalizer(str){
	//return str.replace(/\b\w/g, (char) => char.toUpperCase());

	return str.replace(/([A-Z])/g, ' $1').replace(/^./, (match) => match.toUpperCase());
}



useEffect(() =>{

    async function fetchWorkouts() {
        const response = await fetch("/api/workouts");
        const data = await response.json();
        setWorkouts(data);
    }

    fetchWorkouts();


    }, []);

useEffect(() => {
    function onKey(e) { if (e.key === "Escape") setSelected(null); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
}, []);

	const [dayIndex, setDayIndex] = useState(0);
    const dayGroups = groupByDay(workouts);
	const currentDay = dayGroups[dayIndex]; 

    return (
        <main
            className={`${fontVariables} min-h-screen bg-zinc-950 text-zinc-200`}
            style={{ fontFamily: "var(--font-body)" }}
        >

            {/* Header, same treatment as the home hero */}
            <header className="mx-auto w-full max-w-6xl px-6 pt-14 pb-10">
                <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.2em] text-green-400">
                    <span className="h-1 w-10 bg-green-400" />
                    Your history
                </p>
                <h1
                    className="mt-5 text-6xl font-extrabold uppercase leading-[0.9] tracking-tight text-zinc-50 sm:text-7xl"
                    style={DISPLAY}
                >
                    Dashboard
                </h1>
                <p className="mt-5 max-w-xl text-lg leading-relaxed text-zinc-400">
                    Every session you&apos;ve logged, newest first.
                </p>
            </header>

            {workouts.length === 0 ? (
                <section className="w-full bg-zinc-900">
                    <div className="mx-auto w-full max-w-6xl px-6 py-16">
                        <h2 className="text-4xl font-extrabold uppercase leading-none text-zinc-50" style={DISPLAY}>
                            No workouts yet
                        </h2>
                        <p className="mt-4 max-w-md text-zinc-400">
                            Head to the tracker and finish a set. It&apos;ll show up here.
                        </p>
                    </div>
                </section>
            ) : (
                <>
                    {/* Chart: a full-width band with the day picker in its header */}
                    <section className="w-full bg-zinc-900">
                      <div className="mx-auto w-full max-w-6xl px-6 py-10">
                        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
                            <div>
                                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
                                    Reps per session
                                </p>
                                <h2 className="mt-2 text-5xl font-extrabold uppercase leading-none text-zinc-50" style={DISPLAY}>
                                    {currentDay?.label}
                                </h2>
                                <p className="mt-2 text-sm text-zinc-400">
                                    <span className="font-semibold text-green-400">{currentDay?.totalReps ?? 0}</span> reps across{" "}
                                    {currentDay?.items.length ?? 0} {currentDay?.items.length === 1 ? "session" : "sessions"}
                                </p>
                            </div>

                            <div className="flex gap-2">
                                <button
                                    className={NAV_BUTTON}
                                    onClick={() => setDayIndex(Math.min(dayIndex + 1, dayGroups.length - 1))}
                                    disabled={dayIndex === dayGroups.length - 1}
                                    aria-label="Previous day"
                                >← Older</button>
                                <button
                                    className={NAV_BUTTON}
                                    onClick={() => setDayIndex(Math.max(dayIndex - 1, 0))}
                                    disabled={dayIndex === 0}
                                    aria-label="Next day"
                                >Newer →</button>
                            </div>
                        </div>

                        <div className="h-72 w-full">
                            <ResponsiveContainer>
                                <LineChart data={workouts} margin={{ top: 5, right: 10, bottom: 5, left: -20 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                                    <XAxis
                                        dataKey="createdAt"
                                        stroke="#52525b"
                                        tick={{ fill: "#a1a1aa", fontSize: 12 }}
                                        tickFormatter={(value) =>
                                            new Date(value).toLocaleDateString("en-US", {
                                                month: "short",
                                                day: "numeric",
                                            })
                                        }
                                    />
                                    <YAxis
                                        stroke="#52525b"
                                        tick={{ fill: "#a1a1aa", fontSize: 12 }}
                                        allowDecimals={false}
                                    />
                                    <Tooltip
                                        contentStyle={{
                                            backgroundColor: "#09090b",
                                            border: "none",
                                            borderLeft: "4px solid #4ade80",
                                            borderRadius: "2px",
                                            color: "#e4e4e7",
                                        }}
                                        labelFormatter={(value) => new Date(value).toLocaleString("en-US")}
                                    />
                                    <Line
                                        type="monotone"
                                        dataKey="reps"
                                        stroke="#4ade80"
                                        strokeWidth={3}
                                        dot={{ r: 4, fill: "#4ade80", strokeWidth: 0 }}
                                        activeDot={{ r: 5 }}
										data= {currentDay?.items ??[]}
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                      </div>
                    </section>

                    {/* Log, grouped by day. Rows are split by alternating fills, not hairlines. */}
                    <section className="mx-auto grid w-full max-w-6xl gap-12 px-6 py-16 md:grid-cols-[1fr_3fr]">
                        <h2 className="text-5xl font-extrabold uppercase leading-none text-zinc-50" style={DISPLAY}>
                            Session
                            <br />
                            log
                        </h2>

                        <table className="w-full border-collapse text-sm">
                            <thead>
                                <tr className="text-left text-xs uppercase tracking-[0.2em] text-zinc-500">
                                    <th className="px-4 pb-3 font-semibold">Exercise</th>
                                    <th className="px-4 pb-3 text-right font-semibold">Reps</th>
                                    <th className="px-4 pb-3 text-right font-semibold">Time</th>
                                </tr>
                            </thead>

                            {dayGroups.map((group) => (
                                <tbody key={group.key}>
                                    <tr>
                                        <td colSpan={2} className="px-4 pt-8 pb-3">
                                            <span className="flex items-center gap-3 text-xl font-semibold uppercase tracking-wide text-green-400" style={DISPLAY}>
                                                <span className="h-1 w-6 bg-green-400" />
                                                {group.label}
                                            </span>
                                        </td>
                                        <td className="px-4 pt-8 pb-3 text-right text-xs font-semibold uppercase tracking-wider tabular-nums text-zinc-400">
                                            {group.totalReps} reps
                                        </td>
                                    </tr>

                                    {group.items.map((workout) => (
                                        <tr
                                            key={workout.id}
                                            className="transition-colors odd:bg-zinc-900 even:bg-zinc-900/40 hover:bg-zinc-800"
                                        >
                                            <td className="px-4 py-3 text-zinc-100">
                                                {workout.feedback ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelected(workout)}
                                                        className="group relative inline-flex text-left text-zinc-100 transition-colors hover:text-green-300"
                                                    >
                                                        <span className="underline decoration-dotted decoration-zinc-600 underline-offset-4">
                                                            {capitalizer(workout.exercise)}
                                                        </span>

                                                        {/* hover → rating */}
                                                        {workout.rating != null && (
                                                            <span className="pointer-events-none absolute left-0 top-full z-10 mt-1 hidden whitespace-nowrap rounded-sm bg-zinc-950 px-2 py-1 text-xs group-hover:block">
                                                                <span className="text-green-400">{stars(workout.rating)}</span>{" "}
                                                                <span className="text-zinc-300">{CATEGORY[workout.rating]}</span>
                                                            </span>
                                                        )}
                                                    </button>
                                                ) : (
                                                    capitalizer(workout.exercise)
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right tabular-nums text-zinc-300">
                                                <div className="text-2xl font-extrabold leading-none text-zinc-50" style={DISPLAY}>{workout.reps}</div>
                                                {workout.rating != null && (
                                                    <div
                                                        className="mt-1 text-xs leading-none text-green-400"
                                                        title={CATEGORY[workout.rating]}
                                                    >
                                                        {stars(workout.rating)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right text-zinc-500">
                                                {new Date(workout.createdAt).toLocaleTimeString("en-US", {
                                                    hour: "numeric",
                                                    minute: "2-digit",
                                                })}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            ))}
                        </table>
                    </section>
                </>
            )}

            {/* Full-feedback modal - opens on exercise click */}
            {selected && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
                    onClick={() => setSelected(null)}
                >
                    <div
                        className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-sm border-t-4 border-green-400 bg-zinc-900 p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="mb-4 flex items-start justify-between gap-4">
                            <div>
                                <h3 className="text-3xl font-extrabold uppercase leading-none text-zinc-50" style={DISPLAY}>
                                    {capitalizer(selected.exercise)}
                                </h3>
                                {selected.rating != null && (
                                    <p className="mt-1 text-sm">
                                        <span className="text-green-400">{stars(selected.rating)}</span>{" "}
                                        <span className="text-zinc-400">{CATEGORY[selected.rating]}</span>
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelected(null)}
                                aria-label="Close"
                                className="rounded-sm bg-zinc-800 px-2.5 py-1 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-zinc-100"
                            >
                                ✕
                            </button>
                        </div>
                        <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-200">
                            {selected.feedback}
                        </p>
                    </div>
                </div>
            )}

    </main>

    )

}