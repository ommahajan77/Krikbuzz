import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { answerMatchQuestion } from "@/lib/ai";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: matchId } = await context.params;
    const { question } = await req.json();

    if (!question || typeof question !== "string" || question.trim().length === 0) {
      return NextResponse.json({ error: "question is required" }, { status: 400 });
    }

    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      return NextResponse.json({ error: "Match not found" }, { status: 404 });
    }

    const balls = await prisma.ball.findMany({
      where: { matchId },
      orderBy: { seq: "asc" },
    });

    const batterRuns: Record<string, number> = {};
    const bowlerWickets: Record<string, number> = {};

    for (const b of balls) {
      batterRuns[b.batter] = (batterRuns[b.batter] ?? 0) + b.runs;
      if (b.isWicket) {
        bowlerWickets[b.bowler] = (bowlerWickets[b.bowler] ?? 0) + 1;
      }
    }

    const topScorer = Object.entries(batterRuns).sort((a, b) => b[1] - a[1])[0] ?? null;
    const topBowler = Object.entries(bowlerWickets).sort((a, b) => b[1] - a[1])[0] ?? null;

    const statsJson = {
      matchId: match.id,
      title: match.title,
      score: `${match.totalRuns}/${match.wickets}`,
      overs: `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`,
      runRate:
        match.legalBalls > 0
          ? Number(((match.totalRuns * 6) / match.legalBalls).toFixed(2))
          : 0,
      totalBallsRecorded: balls.length,
      batterRuns,
      topScorer: topScorer ? { name: topScorer[0], runs: topScorer[1] } : null,
      bowlerWickets,
      topBowler: topBowler ? { name: topBowler[0], wickets: topBowler[1] } : null,
    };

    const answer = await answerMatchQuestion(question.trim(), statsJson);
    return NextResponse.json({ answer });
  } catch (err) {
    console.error("ask route error:", err);
    return NextResponse.json({ error: "Failed to answer question" }, { status: 500 });
  }
}