-- AlterTable
ALTER TABLE "Workout" ADD COLUMN     "formScore" INTEGER,
ADD COLUMN     "partialReps" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Rep" (
    "id" SERIAL NOT NULL,
    "workoutId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "minAngle" DOUBLE PRECISION NOT NULL,
    "maxAngle" DOUBLE PRECISION NOT NULL,
    "duration" DOUBLE PRECISION NOT NULL,
    "eccentric" DOUBLE PRECISION NOT NULL,
    "concentric" DOUBLE PRECISION NOT NULL,
    "bottomPause" DOUBLE PRECISION NOT NULL,
    "score" INTEGER NOT NULL,
    "flags" TEXT[],
    "metrics" JSONB,

    CONSTRAINT "Rep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Rep_workoutId_idx" ON "Rep"("workoutId");

-- AddForeignKey
ALTER TABLE "Rep" ADD CONSTRAINT "Rep_workoutId_fkey" FOREIGN KEY ("workoutId") REFERENCES "Workout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
