# NOTES

Pulse take-home — what I changed, why, and what I'd do next.

**Live:** https://pulse-technical-assessment-seven-lemon.vercel.app
**Repo:** https://github.com/iamnotking21/pulse-technical-assessment
Each fix is its own commit, so `git log` reads as the changelog.

> Tooling: I used Claude Code as a pair programmer (allowed per the README).
> Decisions, trade-offs and the Phase 4 concept are mine; I'm happy to walk
> through any line.

---

## Phase 1 — Make it run

Found by reading each request path end-to-end, then reproducing with two
sessions (two browser tabs + `curl` against the API to isolate server vs
client).

| # | Symptom | Cause | Fix |
|---|---------|-------|-----|
| 1 | Dots of people who left stay "online" forever (the README example) | `/api/poll` heartbeat ran `updateMany({ where: {} })` — every poll refreshed **everyone's** `lastSeen`, so the stale reaper never fired | Heartbeat only the caller's row |
| 2 | After one chat, both users can never connect again (every request auto-declined) | `end` never cleared the `busy` flag (only `decline` did) | `end` frees both peers |
| 3 | Chat messages never appear on the other side | Sender sent `{ t: "msg" }`, receiver only accepts `t === "chat"` | Use `"chat"` |
| 4 | Connections flaky / fail to establish | Queued ICE candidates were flushed **before** `setRemoteDescription`, so `addIceCandidate` threw (silently swallowed) and early candidates were lost | Flush after the remote description is set; guard late/duplicate answers |
| 5 | Map never loads, no hint why | A fake fallback Mapbox token made the "set your token" message unreachable | Remove fallback |
| 6 | Other side stuck in an open chat when a peer closes the tab | `/api/leave` deletes the leaver's pending `end` signal; WebRTC can take ~30 s to report failure | Each poll tears down if the peer is no longer present; send `end` on connection failure too |
| 7 | User vanishes permanently after the tab sits in the background | Browsers throttle background timers → missed heartbeat → reaped → poll only *updates* existing rows, so they never come back | Poll returns `present`; client re-joins |

Also removed a leftover `allowedDevOrigins` entry trusting a third-party
ngrok host.

## Phase 2 — Make it good

Direction: **the night side of Earth.** Deep space ink, glass surfaces floating
over the map, and one electric mint "signal" colour reserved for anything
alive. An editorial serif (Instrument Serif) for the voice, Geist for UI.

- **Entry**: orbiting pulse, staggered reveal, privacy promises in plain
  language up front (fuzzed 1–3 km / no account / peer-to-peer). Friendly,
  actionable errors for denied location and offline, with retry.
- **Globe**: Mapbox globe projection with atmosphere + stars; arrive "from
  orbit" and glide to your area. Dots glow and ripple out of sync so the
  planet breathes. Each stranger has a stable hue that follows them into the
  request card and chat (orb avatar), so you always know who's who.
- **Flow feedback**: countdown ring while calling, expiry bar on incoming
  requests, approximate distance ("~1,250 km away" — rounded, never more
  precise than the fuzzed data), busy dots dimmed, the active dot emphasised,
  live/free counts, and an empty state for the first person online.
- **Chat**: side panel on desktop, bottom sheet on mobile, grouped bubbles,
  icebreakers to beat the blank-page moment, autofocus, 500-char cap.
- **Video**: full-bleed remote, mirrored self-view, dock with mic/camera
  toggles (no renegotiation — `track.enabled`).
- Accessibility: focusable dots with labels, `aria-live` counts and toasts,
  Escape to decline, `prefers-reduced-motion` honoured, safe-area insets.

## Phase 3 — Make it secure

Ranked by impact:

1. **Critical — no session ownership → call hijacking.** Ids were chosen by
   the client, broadcast to everyone by `/api/poll`, and trusted everywhere.
   Anyone could poll as you (stealing your incoming WebRTC offer), send
   signals "from" you, or inject their own SDP into someone else's call to
   receive their video/chat.
   **Fixed:** server mints a public `id` + secret `token` on join; only
   `sha256(token)` is stored; poll/signal/leave require it
   (`Authorization` header, body for `sendBeacon`); sender is derived from
   the token, never the body. Token lives only in memory (not URL/storage).
2. **High — no state machine.** Anyone could message anyone before they
   accepted (violating the requirements), fake `accept` to lock two people
   "busy", or `end`/`leave` other people's sessions.
   **Fixed:** every signal type is validated against the connection state —
   request → accept/decline (only replying to a real pending request) →
   offer/answer/ice (only to your partner) → end. Conditional updates prevent
   double-accept races; partners are released on leave and on stale reaping.
3. **Medium — abuse / resource exhaustion.** No rate limiting or size caps.
   **Fixed:** 1 connection request / 2 s, max 100 queued signals per sender,
   body + payload caps, mailbox drain capped per poll.
4. **Low — clickjacking around camera prompts / headers.**
   **Fixed:** `X-Frame-Options: DENY` + `frame-ancestors 'none'`,
   `Permissions-Policy` limiting camera/mic/geo to self, `nosniff`,
   referrer policy.
5. **Low — dev server trusted a third-party ngrok origin.** Removed.

Not fixed (would do next):
- **Location averaging:** a fresh 1–3 km offset per session means someone who
  watches the same person across many sessions could average toward their
  true location. Fix: snap to a coarse grid cell before offsetting, or keep a
  per-device offset.
- Raw coordinates still travel to the server (then are fuzzed). Offsetting
  client-side would keep them on-device.
- A full CSP (needs Mapbox worker/tiles/telemetry allow-listing and testing).
- Distributed rate limiting (Upstash/Redis) instead of DB columns; a TURN
  server so strict NATs can connect.

## Phase 4 — Make it better: **Safe Start**

Pulse puts total strangers on camera. The first second of a stranger video
call is where the harm happens, and "End" is always one second too late.

**Safe Start makes video consent-first:**
- Every call starts **blurred for both people**. The blur happens on the
  **sender's device** (camera → 14 px thumbnail → upscaled canvas stream), so
  raw frames never leave your device until *you* opt in. A tampered client on
  the other side can't remove it — unlike a CSS blur on the receiver.
- Each person taps **Reveal me**. Only when **both** have opted in does each
  side swap its outgoing track to the real camera via
  `RTCRtpSender.replaceTrack` (instant, no renegotiation). Either can
  **Blur me** again at any moment; one "no" blurs both.
- Clear consent UI: you/stranger status chips and a blurred self-preview that
  shows what they're seeing.
- **Block** (incoming card, chat header, video dock): ends immediately, hides
  their dot, and silently declines their future requests for the session.

Why this one: it fits Pulse's "anonymous, no traces" promise, it's a real
safety property rather than a cosmetic one, and it composes with the Phase 3
work (only your authenticated partner can even receive your video).

Next with more time: on-device nudity/abuse detection (TF.js) that
auto-re-blurs, a "report" that ends + blocks + rate-limits the reported
session server-side, and audio-only reveal stages.

---

## How I verified

- **API (curl):** reproduced bugs 1–2 before fixing, then re-ran; attack
  script for Phase 3 (poll/kick by bare id, signals without token, offer to a
  non-partner, fake accept, second request while pending, double accept) —
  all rejected; happy path request → accept → offer → end → leave passes.
- **Browser, two tabs (Manila / Cebu mocked locations, synthetic camera):**
  both dots visible with distance; request → accept → chat both ways →
  video; Safe Start: one-sided "Reveal" keeps the receiver on the 320 px
  blurred stream, mutual Reveal switches to the 640 px raw camera, "Blur me"
  drops back instantly; Block ends the call, hides the dot, and the blocked
  user's new request is silently declined. Mobile (375 px) layout checked.
- **Production (Vercel + Neon):** same API attack/happy-path script against
  the live URL; two browser tabs connected peer-to-peer over the internet,
  chatted, and started a blurred Safe Start video call. Security headers
  confirmed on the live response.
- **Cold start:** the first join after idle took 10 s+ (Vercel function cold
  + Neon scaled to zero) vs ~0.6 s warm. Added `/api/health`, which the entry
  page pings on load so both wake up while the visitor is still reading.
- `tsc`, `eslint`, `next build` clean.

## Setup notes

- `.env`: `DATABASE_URL` (Neon/Postgres) and `NEXT_PUBLIC_MAPBOX_TOKEN`.
- Schema: `npx prisma db push` (or `npx prisma migrate deploy`; a migration
  for the new session columns is included).
- Local DB used for development: `docker run -p 5433:5432 postgres:17-alpine`.

## Assumptions / trade-offs

- Kept HTTP polling (README: no WebSockets on Vercel). 1.5 s poll is fine at
  this scale; next step would be a realtime provider or SSE.
- Sessions are intentionally not resumable across reloads (token in memory
  only) to honour "closing the tab ends everything".
- The "You" marker shows your real location — only on your own screen.
