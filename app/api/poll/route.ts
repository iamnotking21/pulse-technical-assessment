import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { STALE_MS, SIGNAL_TTL_MS } from "@/lib/presence";
import { bearerToken, findSession } from "@/lib/session";
import type { PollResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/poll (Authorization: Bearer <token>) — drives the live map.
// It (1) heartbeats the caller, (2) reaps stale presence + orphan signals,
// (3) returns the filtered online peers, and (4) drains this user's mailbox.
// The token travels in a header, not the query string, so it doesn't end up
// in access logs or browser history.
export async function GET(request: NextRequest) {
  const me = await findSession(bearerToken(request));
  if (!me) {
    // Unknown/expired session (e.g. reaped while the tab was throttled).
    // Reveal nothing; the client re-joins.
    const empty: PollResponse = { present: false, peers: [], signals: [] };
    return Response.json(empty, { headers: { "Cache-Control": "no-store" } });
  }

  const now = Date.now();
  const staleCutoff = new Date(now - STALE_MS);
  const signalCutoff = new Date(now - SIGNAL_TTL_MS);

  // 1) Heartbeat — only the caller's own row. (Refreshing every row kept dots
  // of users who had closed the app alive forever.)
  await prisma.presence.update({
    where: { id: me.id },
    data: { lastSeen: new Date(now) },
  });

  // 2) Reap stale presence rows (and release anyone paired with them) and
  // orphaned signals. Independent statements — no transactions over a pooler.
  const stale = await prisma.presence.findMany({
    where: { lastSeen: { lt: staleCutoff } },
    select: { id: true },
  });
  if (stale.length > 0) {
    const staleIds = stale.map((s) => s.id);
    await prisma.presence.updateMany({
      where: { OR: [{ partnerId: { in: staleIds } }, { pendingTo: { in: staleIds } }] },
      data: { busy: false, partnerId: null, pendingTo: null },
    });
    await prisma.presence.deleteMany({ where: { id: { in: staleIds } } });
  }
  await prisma.signal.deleteMany({ where: { createdAt: { lt: signalCutoff } } });

  // 3) Online peers, excluding self. Only public fields leave the server.
  const peers = await prisma.presence.findMany({
    where: { id: { not: me.id }, lastSeen: { gte: staleCutoff } },
    select: { id: true, lat: true, lng: true, busy: true },
  });

  // 4) Drain this user's mailbox: read, then delete exactly what we read so a
  // concurrently-inserted signal is never lost.
  const inbox = await prisma.signal.findMany({
    where: { toId: me.id },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  if (inbox.length > 0) {
    await prisma.signal.deleteMany({
      where: { id: { in: inbox.map((s) => s.id) } },
    });
  }

  const response: PollResponse = {
    present: true,
    peers,
    signals: inbox.map((s) => ({
      id: s.id,
      fromId: s.fromId,
      toId: s.toId,
      type: s.type as PollResponse["signals"][number]["type"],
      payload: s.payload,
      createdAt: s.createdAt.toISOString(),
    })),
  };

  return Response.json(response, { headers: { "Cache-Control": "no-store" } });
}
