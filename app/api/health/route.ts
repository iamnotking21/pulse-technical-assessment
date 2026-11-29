import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/health — cheap DB round-trip.
// The entry gate calls this on mount so a cold serverless function and a
// scaled-to-zero Neon database wake up while the visitor is still reading the
// landing page, instead of during "Finding you on the globe…" (we measured
// 10s+ on the first join after idle vs ~0.6s warm).
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
