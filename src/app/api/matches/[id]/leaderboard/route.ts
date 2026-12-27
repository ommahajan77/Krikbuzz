import { NextRequest, NextResponse } from "next/server";
import  prisma  from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await context.params;

  const grouped = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId, scored: true },
    _sum: { points: true },
    _count: { id: true },
    orderBy: { _sum: { points: "desc" } },
    take: 50,
  });

  const userIds = grouped.map((g) => g.userId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true },
  });
  const nameMap = new Map(users.map((u) => [u.id, u.name]));

  const leaderboard = grouped.map((entry, idx) => ({
    rank: idx + 1,
    userId: entry.userId,
    name: nameMap.get(entry.userId) ?? "Fan",
    points: entry._sum.points ?? 0,
    predictionsScored: entry._count.id,
  }));

  return NextResponse.json({ leaderboard });
}