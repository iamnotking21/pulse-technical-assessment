import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { bearerToken, findSession, readJson, unauthorized } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/leave — removes the caller's presence and pending signals.
// Called via navigator.sendBeacon on tab close, which can't set headers, so
// the secret token may arrive in the body ({ token }) as text/plain.
export async function POST(request: NextRequest) {
  let token: unknown = bearerToken(request);
  if (!token) {
    try {
      token = ((await readJson(request, 512)) as { token?: unknown })?.token;
    } catch {
      token = undefined;
    }
  }

  const me = await findSession(token);
  if (!me) return unauthorized();

  // Free whoever we were connected to (or had a pending request with), so
  // they don't stay "busy" until their own client notices we're gone.
  await prisma.presence.updateMany({
    where: { OR: [{ partnerId: me.id }, { pendingTo: me.id }] },
    data: { busy: false, partnerId: null, pendingTo: null },
  });
  await prisma.signal.deleteMany({
    where: { OR: [{ toId: me.id }, { fromId: me.id }] },
  });
  await prisma.presence.deleteMany({ where: { id: me.id } });

  return Response.json({ ok: true });
}
