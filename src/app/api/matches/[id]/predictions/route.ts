import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { parseBucket } from "@/lib/predictions";
import { auth } from "@clerk/nextjs/server";
import { getAuthUser } from "@/lib/auth";




export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
if (!user) {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
const userId = user.userId;
  const { id: matchId } = await context.params;
  const body = await req.json();

  const { innings, over, bucket } = body;

  const parsedBucket = parseBucket(String(bucket));
  if (!parsedBucket || typeof innings !== "number" || typeof over !== "number") {
    return NextResponse.json(
      { error: "Provide innings (number), over (number), and bucket (0-5 | 6-10 | 11+)" },
      { status: 400 }
    );
  }

  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  if (innings < match.currentInnings || (innings === match.currentInnings && over <= match.currentOver)) {
    return NextResponse.json(
      { error: "Predictions are locked for this over" },
      { status: 409 }
    );
  }

  await prisma.user.upsert({
    where: { id: userId },
    update: {},
    create: {
      id: userId,
      email: `${userId}@demo.local`,
      passwordHash: "temp",
      name: "Demo Fan",
      role: "FAN",
    },
  });

  try {
    const prediction = await prisma.prediction.create({
      data: {
        matchId,
        userId,
        innings,
        over,
        bucket: parsedBucket,
      },
    });

    return NextResponse.json({ prediction }, { status: 201 });
  } catch (err: any) {
    if (err?.code === "P2002") {
      return NextResponse.json(
        { error: "You already submitted a prediction for this over" },
        { status: 409 }
      );
    }
    throw err;
  }
}