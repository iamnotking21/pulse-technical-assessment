// Client-side helpers for talking to the coordination API.
//
// The secret session token lives only in this module's memory (never in
// localStorage or the URL), so it disappears with the tab — matching the
// "nothing persists" design — and can't be read back by other tabs.
import type { PollResponse, SignalType } from "@/lib/types";

let token: string | null = null;

function authHeaders(): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Create a session. Returns the public id other users will see. */
export async function join(lat: number, lng: number): Promise<string> {
  const res = await fetch("/api/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lat, lng }),
  });
  if (!res.ok) throw new Error(`join failed: ${res.status}`);
  const data = (await res.json()) as { id: string; token: string };
  token = data.token;
  return data.id;
}

export async function poll(): Promise<PollResponse> {
  const res = await fetch("/api/poll", {
    cache: "no-store",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`poll failed: ${res.status}`);
  return res.json();
}

export async function sendSignal(
  toId: string,
  type: SignalType,
  payload?: string,
): Promise<void> {
  await fetch("/api/signal", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ toId, type, payload }),
  });
}

// Fire-and-forget leave that survives the tab closing. sendBeacon can't set
// headers, so the token goes in the body.
export function leave(): void {
  if (!token) return;
  const body = JSON.stringify({ token });
  if (typeof navigator !== "undefined" && navigator.sendBeacon) {
    navigator.sendBeacon("/api/leave", body);
  } else {
    void fetch("/api/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    });
  }
}
