// Server-only session helpers.
//
// Every visitor gets two identifiers on join:
//   - `id`    — public. Shown to other users on the map; used as an address.
//   - `token` — secret. Proves you own `id`. Required on every other call.
// Previously the client chose its own id and every endpoint trusted whatever
// id it was handed. Since ids are broadcast to everyone by /api/poll, anyone
// could poll as someone else (stealing their WebRTC offers), spoof signals
// "from" them, or kick them offline.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export function newSession() {
  const token = randomBytes(32).toString("base64url");
  return { id: randomUUID(), token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isPlausibleToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function bearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim();
}

/** Resolve a secret token to its presence row, or null. */
export async function findSession(token: unknown) {
  if (!isPlausibleToken(token)) return null;
  return prisma.presence.findUnique({ where: { tokenHash: hashToken(token) } });
}

export function unauthorized() {
  return Response.json({ error: "invalid or expired session" }, { status: 401 });
}

/** Reject oversized bodies before parsing (route handlers have no default limit). */
export async function readJson(request: NextRequest, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new Error("body too large");
  const text = await request.text();
  if (text.length > maxBytes) throw new Error("body too large");
  return text ? JSON.parse(text) : {};
}
