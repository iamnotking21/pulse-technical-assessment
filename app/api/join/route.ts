import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { applyPrivacyOffset, isValidLatLng } from "@/lib/geo";
import { newSession, readJson } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/join — body { lat, lng } (raw coords) → { id, token }.
// The server mints the session: a public id (shown to peers) and a secret
// token (sent back only to this caller). Applies a 1–3 km privacy offset;
// raw coordinates are never stored.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await readJson(request, 1024);
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }

  const { lat, lng } = (body ?? {}) as Record<string, unknown>;
  if (!isValidLatLng(lat, lng)) {
    return Response.json({ error: "invalid coordinates" }, { status: 400 });
  }

  const offset = applyPrivacyOffset(lat as number, lng as number);
  const session = newSession();

  await prisma.presence.create({
    data: {
      id: session.id,
      tokenHash: session.tokenHash,
      lat: offset.lat,
      lng: offset.lng,
      busy: false,
      lastSeen: new Date(),
    },
  });

  return Response.json(
    { id: session.id, token: session.token },
    { headers: { "Cache-Control": "no-store" } },
  );
}
