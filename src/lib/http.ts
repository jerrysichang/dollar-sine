import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionMaxAgeSeconds } from "./auth";

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status });
}

export function fail(error: string, status: number): NextResponse {
  return json({ error }, status);
}

export function rejectsCrossSiteWrite(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = request.headers.get("origin");
  return !origin || origin === "null";
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionMaxAgeSeconds(),
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function logServerError(error: unknown) {
  const message = error instanceof Error ? error.message : "unknown";
  console.error(message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]"));
}
