import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import prisma from "@/lib/prisma";
import { isAbusiveMessage } from "@/lib/ai";
import { getAuthUser } from "@/lib/auth";

// In-memory sliding window: userId -> array of timestamps (ms)


// Persist across Next.js dev-mode reloads / workers
const globalForRateLimit = globalThis as unknown as {
  chatRateLimit?: Map<string, number[]>;
};
const userMessageTimestamps =
  globalForRateLimit.chatRateLimit ?? new Map<string, number[]>();
globalForRateLimit.chatRateLimit = userMessageTimestamps;

const WINDOW_MS = 60_000; // 1 minute window
const MAX_MESSAGES = 5;

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const history = (userMessageTimestamps.get(userId) ?? []).filter(
    (ts) => now - ts < WINDOW_MS
  );
  if (history.length >= MAX_MESSAGES) {
    userMessageTimestamps.set(userId, history);
    return false;
  }
  history.push(now);
  userMessageTimestamps.set(userId, history);
  return true;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await context.params;
  const messages = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { user: { select: { name: true } } },
  });
  return NextResponse.json({ messages: messages.reverse() });
}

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
  const { text } = await req.json();

  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return NextResponse.json({ error: "Message text is required" }, { status: 400 });
  }

  if (!checkRateLimit(userId)) {
    return NextResponse.json(
      { error: "Rate limit exceeded: max 5 messages per 10 seconds" },
      { status: 429 }
    );
  }

  const flagged = await isAbusiveMessage(text.trim());
  if (flagged) {
    return NextResponse.json(
      { error: "Message blocked by moderation" },
      { status: 422 }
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

  const message = await prisma.chatMessage.create({
    data: { matchId, userId, text: text.trim() },
    include: { user: { select: { name: true } } },
  });

  return NextResponse.json({ message }, { status: 201 });
}