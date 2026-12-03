# AI Fitness Tracker

Your webcam counts the reps for you. Pick a lift, move in frame, and the app tracks your joints in real time, counts each rep, saves the set, and gives you short coaching feedback.

**Live app:** https://fitness-visualizer.vercel.app/

## Features

- **Rep counting from your webcam.** MediaPipe pose detection finds 33 body landmarks in the browser. The tracker measures the knee angle (squats) or the elbow angle (bicep curls) and counts a rep each time you go from flexed back to extended. Video never leaves your device.
- **Per-rep form metrics.** Each rep gets a 0-100 form score from its range of motion, its tempo (eccentric, pause and concentric times), and checks for the exercise: elbow drift and body swing on arm exercises, forward lean on squats. Reps that don't go deep enough are counted separately as partial reps. Angles come from MediaPipe's 3D landmarks and are smoothed with a One Euro filter; frames where the joints are hidden are skipped. Every rep is saved, so the coach can point at specific reps. The logic lives in `library/formMetrics.js`.
- **Interactive demo.** The home page has a slider demo that runs the same counting logic, so you can see how it works before turning on your camera.
- **Workout history.** Finished sets are saved to Postgres and charted on your dashboard.
- **AI coach.** After a set, Gemini writes short feedback and a rating. Users can only request a set number of coaching responses per day.
- **Accounts.** Sign-in and sign-up are handled by Clerk, and each user only sees their own workouts.

## Tech stack

| Area | Tools |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19 |
| Styling | Tailwind CSS 4 |
| Pose detection | `@mediapipe/tasks-vision` |
| Auth | Clerk (`@clerk/nextjs`) |
| Database | PostgreSQL with Prisma 7 (`@prisma/adapter-pg`) |
| AI feedback | Google Gemini API |
| Charts | Recharts |
| Hosting | Vercel |

## Project structure

```
app/
  page.tsx              Landing page with the interactive rep demo
  tracker/              Webcam tracker: pose detection and rep counting
  dashboard/            Workout history and charts
  api/workouts/         Create, list, and update saved workouts
  api/aicoach/          Gemini coaching feedback, with a daily limit
  components/           RepDemo, GymPattern, UI pieces
library/
  formMetrics.js        Rep detection, per-rep form metrics and scoring
  prisma.js             Prisma client
prisma/
  schema.prisma         Workout, Rep and CoachUsage models
  migrations/           Database migrations
```

## Running it locally

### Prerequisites

- Node.js 20 or newer
- A PostgreSQL database
- A Clerk application (for auth keys)
- A Google Gemini API key

### 1. Install dependencies

```bash
npm install
```

### 2. Add environment variables

Create `.env` with your database connection:

```
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE
```

Create `.env.local` with your API keys:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
CLERK_SECRET_KEY=your_clerk_secret_key
GEMINI_API_KEY=your_gemini_api_key
```

### 3. Set up the database

```bash
npx prisma migrate dev
npx prisma generate
```

After any change to `prisma/schema.prisma`, run both commands again and restart the dev server so it picks up the new Prisma client.

### 4. Start the dev server

```bash
npm run dev
```

Open http://localhost:3000. The tracker needs camera permission, which browsers only grant on `localhost` or over HTTPS.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Generate the Prisma client, apply migrations, and build for production |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |

## Deployment

The app is deployed on Vercel at https://fitness-visualizer.vercel.app/. Set the same environment variables in the Vercel project settings. The build script runs `prisma migrate deploy`, so pending migrations are applied on each deploy.
