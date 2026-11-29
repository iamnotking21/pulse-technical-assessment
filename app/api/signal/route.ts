import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { bearerToken, findSession, readJson, unauthorized } from "@/lib/session";
import type { SignalType } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_TYPES: SignalType[] = [
  "request",
  "accept",
  "decline",
  "offer",
  "answer",
  "ice",
  "end",
];

const MAX_PAYLOAD = 16 * 1024; // SDP is a few KB; ICE candidates are tiny.
const MAX_BODY = MAX_PAYLOAD + 1024;
const REQUEST_COOLDOWN_MS = 2_000; // anti-spam: one connection request per 2s
const MAX_QUEUED_PER_SENDER = 100; // undelivered signals one sender may queue

const forbidden = (error: string) => Response.json({ error }, { status: 403 });

// POST /api/signal (Authorization: Bearer <token>) — body { toId, type, payload? }
//
// The sender is derived from the token, never from the body, and every
// message type is checked against the connection state machine:
//   request  → only when both sides are free (rate-limited)
//   accept / decline → only in reply to a request the recipient actually sent
//   offer / answer / ice → only to your current partner
//   end      → only to your partner or someone you have a pending request with
// This enforces "no way to message someone before they accept" and stops
// third parties from injecting SDP (hijacking video) or faking accept/end.
export async function POST(request: NextRequest) {
  const me = await findSession(bearerToken(request));
  if (!me) return unauthorized();

  let body: unknown;
  try {
    body = await readJson(request, MAX_BODY);
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }

  const { toId, type, payload } = (body ?? {}) as Record<string, unknown>;

  if (typeof toId !== "string" || toId.length > 64 || toId === me.id) {
    return Response.json({ error: "invalid toId" }, { status: 400 });
  }
  if (typeof type !== "string" || !VALID_TYPES.includes(type as SignalType)) {
    return Response.json({ error: "invalid type" }, { status: 400 });
  }
  if (
    payload !== undefined &&
    payload !== null &&
    (typeof payload !== "string" || payload.length > MAX_PAYLOAD)
  ) {
    return Response.json({ error: "invalid payload" }, { status: 400 });
  }
  const signalType = type as SignalType;
  const needsPayload = signalType === "offer" || signalType === "answer" || signalType === "ice";
  if (needsPayload !== (typeof payload === "string")) {
    return Response.json({ error: "invalid payload" }, { status: 400 });
  }
  const payloadStr = needsPayload ? (payload as string) : null;

  const queued = await prisma.signal.count({ where: { fromId: me.id } });
  if (queued >= MAX_QUEUED_PER_SENDER) {
    return Response.json({ error: "slow down" }, { status: 429 });
  }

  const target = await prisma.presence.findUnique({ where: { id: toId } });

  switch (signalType) {
    case "request": {
      if (me.busy || me.pendingTo) return forbidden("already in a connection");
      if (me.lastRequestAt && Date.now() - me.lastRequestAt.getTime() < REQUEST_COOLDOWN_MS) {
        return Response.json({ error: "slow down" }, { status: 429 });
      }
      await prisma.presence.update({
        where: { id: me.id },
        data: { lastRequestAt: new Date() },
      });
      // Offline or busy target → auto-decline back to the initiator.
      if (!target || target.busy) {
        await deliver(toId, me.id, "decline");
        return Response.json({ ok: true, autoDeclined: true });
      }
      await prisma.presence.update({ where: { id: me.id }, data: { pendingTo: toId } });
      break;
    }

    case "accept": {
      if (!target || target.pendingTo !== me.id) return forbidden("no pending request");
      if (me.busy) return forbidden("already in a connection");
      // Conditional updates so two near-simultaneous accepts can't both win.
      const claimedMe = await prisma.presence.updateMany({
        where: { id: me.id, busy: false },
        data: { busy: true, partnerId: toId, pendingTo: null },
      });
      if (claimedMe.count === 0) return forbidden("already in a connection");
      const claimedThem = await prisma.presence.updateMany({
        where: { id: toId, pendingTo: me.id, busy: false },
        data: { busy: true, partnerId: me.id, pendingTo: null },
      });
      if (claimedThem.count === 0) {
        await prisma.presence.update({
          where: { id: me.id },
          data: { busy: false, partnerId: null },
        });
        return forbidden("request no longer pending");
      }
      break;
    }

    case "decline": {
      if (!target || target.pendingTo !== me.id) return forbidden("no pending request");
      await prisma.presence.update({ where: { id: toId }, data: { pendingTo: null } });
      break;
    }

    case "offer":
    case "answer":
    case "ice": {
      if (me.partnerId !== toId) return forbidden("not connected to this user");
      break;
    }

    case "end": {
      const related =
        me.partnerId === toId || me.pendingTo === toId || target?.pendingTo === me.id;
      if (!related) return forbidden("not connected to this user");
      // Release both sides of whatever relationship existed.
      await prisma.presence.updateMany({
        where: { id: me.id },
        data: { busy: false, partnerId: null, pendingTo: null },
      });
      await prisma.presence.updateMany({
        where: { id: toId, OR: [{ partnerId: me.id }, { pendingTo: me.id }] },
        data: { busy: false, partnerId: null, pendingTo: null },
      });
      if (!target) return Response.json({ ok: true });
      break;
    }
  }

  await deliver(me.id, toId, signalType, payloadStr);
  return Response.json({ ok: true });
}

async function deliver(
  fromId: string,
  toId: string,
  type: SignalType,
  payload: string | null = null,
) {
  await prisma.signal.create({ data: { fromId, toId, type, payload } });
}
