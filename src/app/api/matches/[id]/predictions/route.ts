import { NextRequest, NextResponse } from "next/server";
import  prisma  from "@/lib/prisma";
import { parseBucket } from "@/lib/predictions";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await context.params;
  const body = await req.json();

  const { innings, over, bucket, userId = "demo-fan" } = body;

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

  // Lock predictions once the over has started
  if (innings < match.currentInnings || (innings === match.currentInnings && over <= match.currentOver)) {
    return NextResponse.json(
      { error: "Predictions are locked for this over" },
      { status: 409 }
    );
  }

  // Ensure demo user exists while auth webhook is deferred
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