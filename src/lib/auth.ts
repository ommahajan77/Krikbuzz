import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";

const JWT_SECRET = process.env.JWT_SECRET || "krikbuzz-dev-secret";

export type UserRole = "fan" | "admin";

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(payload: AuthUser): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
    if (!decoded?.userId) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function getAuthUser(req?: NextRequest): Promise<AuthUser | null> {
  // 1. Check Authorization: Bearer <token> header first (contract tests)
  const authHeader = req?.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const user = verifyToken(token);
    if (user) return user;
  }

  // 2. Fall back to Clerk session (browser UI)
  try {
    const { userId } = await auth();
    if (!userId) return null;

    const client = await clerkClient();
    const clerkUser = await client.users.getUser(userId);
    const email = clerkUser.emailAddresses[0]?.emailAddress ?? "";
    const name =
      [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
      clerkUser.username ||
      "Fan";
    const role = (clerkUser.publicMetadata?.role as UserRole) === "admin" ? "admin" : "fan";

    return { userId, email, name, role };
  } catch {
    return null;
  }
}