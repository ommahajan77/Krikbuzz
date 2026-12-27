import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: matchId } = await context.params;
    const sinceParam = req.nextUrl.searchParams.get("since") ?? "0";
    const since = Number(sinceParam);

    if (Number.isNaN(since) || since < 0) {
      return NextResponse.json(
        { error: "Invalid since parameter" },
        { status: 400 }
      );
    }

    const balls = await prisma.ball.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
    });

    return NextResponse.json(
      { balls },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    console.error("GET /api/matches/[id]/balls error:", err);
    return NextResponse.json(
      { error: "Failed to load balls" },
      { status: 500 }
    );
  }
}