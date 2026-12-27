import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden: admin role required" }, { status: 403 });
  }

  try {
    const { id: matchId } = await context.params;
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      return NextResponse.json({ error: "Match not found" }, { status: 404 });
    }

    const lastBall = await prisma.ball.findFirst({
      where: { matchId },
      orderBy: { seq: "desc" },
    });

    const nextSeq = (lastBall?.seq ?? 0) + 1;
    const isLegal = true;
    const isWicket = Math.random() < 0.08;
    const runs = isWicket ? 0 : [0, 1, 2, 4, 6][Math.floor(Math.random() * 5)];
    const newLegalBalls = match.legalBalls + (isLegal ? 1 : 0);
    const over = Math.floor(match.legalBalls / 6);
    const ballInOver = (match.legalBalls % 6) + 1;

    const ball = await prisma.ball.create({
      data: {
        matchId,
        seq: nextSeq,
        innings: 1,
        over,
        ballInOver,
        runs,
        extras: 0,
        isLegal,
        isWicket,
        batter: "V. Kohli",
        bowler: "P. Cummins",
      },
    });

    const updatedMatch = await prisma.match.update({
      where: { id: matchId },
      data: {
        totalRuns: match.totalRuns + runs,
        wickets: match.wickets + (isWicket ? 1 : 0),
        legalBalls: newLegalBalls,
      },
    });

    return NextResponse.json({
      ball,
      scoreboard: {
        runs: updatedMatch.totalRuns,
        wickets: updatedMatch.wickets,
        legalBalls: updatedMatch.legalBalls,
        overs: `${Math.floor(updatedMatch.legalBalls / 6)}.${updatedMatch.legalBalls % 6}`,
        runRate:
          updatedMatch.legalBalls > 0
            ? Number(((updatedMatch.totalRuns * 6) / updatedMatch.legalBalls).toFixed(2))
            : 0,
      },
    });
  } catch (err) {
    console.error("POST /api/matches/[id]/simulate error:", err);
    return NextResponse.json({ error: "Simulation failed" }, { status: 500 });
  }
}