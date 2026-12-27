import { NextRequest, NextResponse } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import prisma from "@/lib/prisma";

export async function POST(req: NextRequest) {
  let evt;
  try {
    evt = await verifyWebhook(req, {
      signingSecret: process.env.WEBHOOK_SECRET,
    });
  } catch (err) {
    console.error("Webhook verification failed:", err);
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  if (evt.type === "user.created") {
    const { id, email_addresses, first_name, last_name } = evt.data;
    const primaryEmail = email_addresses?.[0]?.email_address ?? `${id}@clerk.local`;
    const fullName = [first_name, last_name].filter(Boolean).join(" ").trim() || "Fan";

    await prisma.user.upsert({
      where: { id },
      update: { email: primaryEmail, name: fullName },
      create: {
        id,
        email: primaryEmail,
        passwordHash: "clerk-managed",
        name: fullName,
        role: "FAN",
      },
    });
  }

  return NextResponse.json({ received: true });
}