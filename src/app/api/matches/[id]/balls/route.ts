import { NextRequest, NextResponse } from "next/server";
import  prisma  from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const sinceParam = req.nextUrl.searchParams.get("since") ?? "0";
  const since = Number.isNaN(Number(sinceParam)) ? 0 : Number(sinceParam);

  const balls = await prisma.ball.findMany({
    where: {
      matchId: id,
      seq: { gt: since },
    },
    orderBy: { seq: "asc" },
  });

  return NextResponse.json({ balls });
}