import { PredictionBucket } from "@prisma/client";
import  prisma  from "./prisma";

export const BUCKET_ORDER: PredictionBucket[] = ["LOW", "MEDIUM", "HIGH"];

export function parseBucket(input: string): PredictionBucket | null {
  if (input === "0-5" || input === "LOW") return "LOW";
  if (input === "6-10" || input === "MEDIUM") return "MEDIUM";
  if (input === "11+" || input === "HIGH") return "HIGH";
  return null;
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return "LOW";
  if (runs <= 10) return "MEDIUM";
  return "HIGH";
}

export function scoreBucket(predicted: PredictionBucket, actual: PredictionBucket): number {
  const diff = Math.abs(BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actual));
  if (diff === 0) return 10; // exact match
  if (diff === 1) return 3;  // adjacent bucket
  return 0;
}

export async function scoreOverPredictions(matchId: string, innings: number, over: number) {
  const overBalls = await prisma.ball.findMany({
    where: { matchId, innings, over },
  });

  if (overBalls.length === 0) return;

  const totalOverRuns = overBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);
  const actualBucket = runsToBucket(totalOverRuns);

  const pending = await prisma.prediction.findMany({
    where: { matchId, innings, over, scored: false },
  });

  if (pending.length === 0) return;

  await prisma.$transaction(
    pending.map((p) =>
      prisma.prediction.update({
        where: { id: p.id },
        data: {
          points: scoreBucket(p.bucket, actualBucket),
          scored: true,
        },
      })
    )
  );
}