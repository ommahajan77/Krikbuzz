import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function GET() {
  try {
    let matches = await prisma.match.findMany({
      orderBy: { createdAt: "desc" },
    });

    if (!matches.some((m) => m.id === "demo")) {
      const demo = await prisma.match.upsert({
  where: { id: "demo" },
  update: {},
  create: {
    id: "demo",
    title: "IND vs AUS",
    teamA: "IND",
    teamB: "AUS",
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
  },
});
      matches = [demo, ...matches];
    }

    return NextResponse.json({ matches });
  } catch (err) {
    console.error("GET /api/matches error:", err);
    return NextResponse.json({ error: "Failed to load matches" }, { status: 500 });
  }
}