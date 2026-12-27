import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { signToken, verifyPassword } from "@/lib/auth";
import { UserRole } from "@/lib/auth";



export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!email || !password) {
      return NextResponse.json(
        { error: "email and password are required" },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const safeUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role === "ADMIN" ? "admin" : "fan",
    };

   const token = signToken({
  userId: user.id,
  email: user.email,
  name: user.name,
  role: (user.role === "ADMIN" ? "admin" : "fan") as UserRole,
});

    return NextResponse.json({ token, user: safeUser });
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}