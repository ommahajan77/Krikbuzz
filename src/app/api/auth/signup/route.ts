import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { UserRole } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const name = String(body.name ?? "").trim();

    if (!email || !password || !name) {
      return NextResponse.json(
        { error: "email, password, and name are required" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "Email already registered" },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        role: "FAN",
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    const safeUser = {
  id: user.id,
  email: user.email,
  name: user.name,
  role: (user.role === "ADMIN" ? "admin" : "fan") as UserRole,
};

const token = signToken({
  userId: safeUser.id,
  email: safeUser.email,
  name: safeUser.name,
  role: safeUser.role,
});

    return NextResponse.json({ token, user }, { status: 201 });
  } catch (err) {
    console.error("POST /api/auth/signup error:", err);
    return NextResponse.json({ error: "Signup failed" }, { status: 500 });
  }
}