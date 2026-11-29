"use client";

import { useEffect, useRef, useState } from "react";
import EntryGate from "./components/EntryGate";
import WorldMap from "./components/WorldMap";
import ConnectionPrompt from "./components/ConnectionPrompt";
import ChatPanel, { type ChatMessage } from "./components/ChatPanel";
import VideoPanel from "./components/VideoPanel";
import { IconShield } from "./components/Icons";
import { join, leave, poll, sendSignal } from "@/lib/api";
import { PeerSession, type DescType, type PeerControl } from "@/lib/webrtc";
import { POLL_INTERVAL_MS } from "@/lib/presence";
import { peerHue } from "@/lib/color";
import { distanceKm, formatDistance } from "@/lib/geo";
import { type PeerDot, type SignalMsg } from "@/lib/types";

type Conn =
  | { kind: "idle" }
  | { kind: "requesting"; peerId: string }
  | { kind: "incoming"; peerId: string }
  | { kind: "connecting"; peerId: string }
  | { kind: "connected"; peerId: string };

type VideoState = "none" | "requesting" | "incoming" | "active";

const REQUEST_TIMEOUT_MS = 30_000;

export default function Home() {
  const [phase, setPhase] = useState<"gate" | "live">("gate");
  // Public id + secret token are minted by the server on join (see lib/api.ts).
  const [, setSessionId] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerDot[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  // Safe Start consent flags. Raw video is only sent when BOTH are true.
  const [myReveal, setMyReveal] = useState(false);
  const [peerReveal, setPeerReveal] = useState(false);
  // Strangers blocked this session (ids are per-session, so nothing persists).
  const [blocked, setBlocked] = useState<ReadonlySet<string>>(new Set());
  const blockedRef = useRef<ReadonlySet<string>>(blocked);
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(
    null,
  );

  const [conn, _setConn] = useState<Conn>({ kind: "idle" });
  const connRef = useRef<Conn>(conn);
  const setConn = (c: Conn) => {
    connRef.current = c;
    _setConn(c);
  };

  const [video, _setVideo] = useState<VideoState>("none");
  const videoRef = useRef<VideoState>(video);
  const setVideo = (v: VideoState) => {
    videoRef.current = v;
    _setVideo(v);
  };

  const peerRef = useRef<PeerSession | null>(null);
  const myLocationRef = useRef<{ lat: number; lng: number } | null>(null);
  const msgId = useRef(0);
  const noticeId = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showNotice(text: string) {
    // Each notice owns its own timer, so a newer notice isn't cut short by an
    // older one's timeout.
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ id: noticeId.current++, text });
    noticeTimer.current = setTimeout(() => setNotice(null), 3500);
  }

  function addMessage(mine: boolean, text: string) {
    setMessages((prev) => [...prev, { id: msgId.current++, mine, text }]);
  }

  function resetVideoState() {
    setLocalStream(null);
    setRemoteStream(null);
    setMicOn(true);
    setCamOn(true);
    setMyReveal(false);
    setPeerReveal(false);
    setVideo("none");
  }

  function teardown(message?: string) {
    if (requestTimer.current) clearTimeout(requestTimer.current);
    peerRef.current?.close();
    peerRef.current = null;
    resetVideoState();
    setMessages([]);
    setConn({ kind: "idle" });
    if (message) showNotice(message);
  }

  function startPeer(peerId: string, initiator: boolean) {
    const ps = new PeerSession(initiator, {
      onSignal: (type: DescType, payload: string) => {
        void sendSignal(peerId, type, payload);
      },
      onChat: (text) => addMessage(false, text),
      onControl: (ctrl) => handleControl(ctrl),
      onRemoteStream: (stream) => setRemoteStream(stream),
      onConnectionState: (state) => {
        if (state === "failed") {
          // Tell the other side too, so the server frees both busy flags.
          void sendSignal(peerId, "end");
          teardown("Connection failed — the network blocked a direct link.");
        }
      },
      onChannelOpen: () => {
        setConn({ kind: "connected", peerId });
      },
    });
    peerRef.current = ps;
  }

  function handleControl(ctrl: PeerControl) {
    const ps = peerRef.current;
    switch (ctrl) {
      case "video-request":
        if (videoRef.current === "none") setVideo("incoming");
        break;
      case "video-accept":
        if (videoRef.current === "requesting" && ps) {
          ps.startVideo()
            .then((stream) => {
              setLocalStream(stream);
              setVideo("active");
            })
            .catch(() => {
              setVideo("none");
              ps.sendControl("video-end");
              showNotice("Camera unavailable.");
            });
        }
        break;
      case "video-decline":
        if (videoRef.current === "requesting") {
          setVideo("none");
          showNotice("They'd rather keep it to text.");
        }
        break;
      case "video-end":
        ps?.stopVideo();
        resetVideoState();
        break;
      case "reveal-on":
        setPeerReveal(true);
        break;
      case "reveal-off":
        setPeerReveal(false);
        break;
    }
  }

  function requestConnection(peerId: string) {
    if (connRef.current.kind !== "idle") return;
    setConn({ kind: "requesting", peerId });
    void sendSignal(peerId, "request");
    requestTimer.current = setTimeout(() => {
      if (
        connRef.current.kind === "requesting" &&
        connRef.current.peerId === peerId
      ) {
        void sendSignal(peerId, "end");
        teardown("No answer this time.");
      }
    }, REQUEST_TIMEOUT_MS);
  }

  function cancelRequest() {
    if (connRef.current.kind === "requesting") {
      void sendSignal(connRef.current.peerId, "end");
    }
    teardown();
  }

  function acceptIncoming() {
    if (connRef.current.kind !== "incoming") return;
    const peerId = connRef.current.peerId;
    startPeer(peerId, false);
    void sendSignal(peerId, "accept");
    setConn({ kind: "connecting", peerId });
  }

  function declineIncoming() {
    if (connRef.current.kind !== "incoming") return;
    void sendSignal(connRef.current.peerId, "decline");
    setConn({ kind: "idle" });
  }

  function endConnection() {
    const c = connRef.current;
    if (c.kind === "connecting" || c.kind === "connected") {
      void sendSignal(c.peerId, "end");
    }
    teardown();
  }

  function startVideoRequest() {
    if (videoRef.current !== "none" || !peerRef.current) return;
    setVideo("requesting");
    peerRef.current.sendControl("video-request");
  }

  function acceptVideo() {
    const ps = peerRef.current;
    if (!ps) return;
    ps.startVideo()
      .then((stream) => {
        setLocalStream(stream);
        ps.sendControl("video-accept");
        setVideo("active");
      })
      .catch(() => {
        ps.sendControl("video-decline");
        setVideo("none");
        showNotice("Camera unavailable.");
      });
  }

  function declineVideo() {
    peerRef.current?.sendControl("video-decline");
    setVideo("none");
  }

  function endVideo() {
    const ps = peerRef.current;
    ps?.stopVideo();
    ps?.sendControl("video-end");
    resetVideoState();
  }

  function toggleMic() {
    const next = !micOn;
    peerRef.current?.setMicEnabled(next);
    setMicOn(next);
  }

  function toggleCam() {
    const next = !camOn;
    peerRef.current?.setCamEnabled(next);
    setCamOn(next);
  }

  function toggleReveal() {
    const next = !myReveal;
    setMyReveal(next);
    peerRef.current?.sendControl(next ? "reveal-on" : "reveal-off");
  }

  function blockPeer() {
    const c = connRef.current;
    if (c.kind === "idle") return;
    const next = new Set(blockedRef.current).add(c.peerId);
    blockedRef.current = next;
    setBlocked(next);
    if (c.kind === "incoming") {
      void sendSignal(c.peerId, "decline");
      setConn({ kind: "idle" });
    } else {
      void sendSignal(c.peerId, "end");
      teardown();
    }
    showNotice("Blocked. You won't see or hear from them again.");
  }

  function processSignal(sig: SignalMsg) {
    switch (sig.type) {
      case "request": {
        if (blockedRef.current.has(sig.fromId)) {
          // Silently turn away blocked strangers — they just see "not free".
          void sendSignal(sig.fromId, "decline");
        } else if (connRef.current.kind === "idle") {
          setConn({ kind: "incoming", peerId: sig.fromId });
        } else {
          void sendSignal(sig.fromId, "decline");
        }
        break;
      }
      case "accept": {
        const c = connRef.current;
        if (c.kind === "requesting" && c.peerId === sig.fromId) {
          if (requestTimer.current) clearTimeout(requestTimer.current);
          startPeer(sig.fromId, true);
          setConn({ kind: "connecting", peerId: sig.fromId });
        }
        break;
      }
      case "decline": {
        const c = connRef.current;
        if (c.kind === "requesting" && c.peerId === sig.fromId) {
          if (requestTimer.current) clearTimeout(requestTimer.current);
          teardown("They're not free right now.");
        }
        break;
      }
      case "offer":
      case "answer":
      case "ice": {
        const c = connRef.current;
        const peerId =
          c.kind === "connecting" || c.kind === "connected" ? c.peerId : null;
        if (peerRef.current && peerId === sig.fromId) {
          void peerRef.current.handleSignal(
            sig.type as DescType,
            sig.payload ?? "",
          );
        }
        break;
      }
      case "end": {
        const c = connRef.current;
        if (
          (c.kind === "incoming" ||
            c.kind === "connecting" ||
            c.kind === "connected") &&
          c.peerId === sig.fromId
        ) {
          if (c.kind === "incoming") setConn({ kind: "idle" });
          else teardown("The stranger left the conversation.");
        }
        break;
      }
    }
  }

  // If the person we're talking to vanishes from presence (tab closed, network
  // gone), end our side. Their /api/leave deletes any "end" signal they sent,
  // and WebRTC can take ~30s to report "failed", so presence is the reliable cue.
  function checkPeerStillOnline(online: PeerDot[]) {
    const c = connRef.current;
    if (c.kind === "idle") return;
    if (online.some((p) => p.id === c.peerId)) return;
    if (c.kind === "incoming") setConn({ kind: "idle" });
    else teardown(c.kind === "requesting" ? "They went offline." : "The stranger left the conversation.");
  }

  // Apply Safe Start consent to the outgoing video whenever either side's
  // choice changes (or video (re)starts). Mutual: one "no" keeps it blurred.
  useEffect(() => {
    if (video !== "active") return;
    void peerRef.current?.setRevealed(myReveal && peerReveal);
  }, [myReveal, peerReveal, video]);

  const processSignalRef = useRef(processSignal);
  const checkPeerRef = useRef(checkPeerStillOnline);
  useEffect(() => {
    processSignalRef.current = processSignal;
    checkPeerRef.current = checkPeerStillOnline;
  });

  useEffect(() => {
    if (phase !== "live") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const data = await poll();
        if (!active) return;
        // Background tabs get their timers throttled (Chrome: ~1/min), so the
        // server may have reaped us as stale. Re-join instead of staying invisible.
        if (!data.present && myLocationRef.current) {
          const { lat, lng } = myLocationRef.current;
          setSessionId(await join(lat, lng));
        }
        setPeers(data.peers);
        for (const s of data.signals) processSignalRef.current(s);
        checkPeerRef.current(data.peers);
      } catch {}
      if (active) timer = setTimeout(tick, POLL_INTERVAL_MS);
    };
    tick();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "live") return;
    const onLeave = () => leave();
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [phase]);

  async function handleReady(lat: number, lng: number) {
    setSessionId(await join(lat, lng));
    setMyLocation({ lat, lng });
    myLocationRef.current = { lat, lng };
    setPhase("live");
  }

  if (phase === "gate") {
    return <EntryGate onReady={handleReady} />;
  }

  const activePeerId = conn.kind === "idle" ? null : conn.peerId;
  const activePeer = activePeerId ? peers.find((p) => p.id === activePeerId) : undefined;
  const activeHue = activePeerId ? peerHue(activePeerId) : 0;
  const distanceLabel =
    activePeer && myLocation ? formatDistance(distanceKm(myLocation, activePeer)) : null;
  const inChat = conn.kind === "connecting" || conn.kind === "connected";
  const visiblePeers = peers.filter((p) => !blocked.has(p.id));
  const freeCount = visiblePeers.filter((p) => !p.busy).length;

  return (
    <main className="fixed inset-0 overflow-hidden">
      <WorldMap
        peers={visiblePeers}
        me={myLocation}
        onPeerClick={requestConnection}
        canConnect={conn.kind === "idle"}
        activePeerId={activePeerId}
      />

      <header className="hud">
        <div className="hud-brand glass">
          <span className="display wordmark">Pulse</span>
          <span className="hud-count" aria-live="polite">
            <span className="live-dot" />
            {visiblePeers.length === 0
              ? "Just you"
              : `${visiblePeers.length + 1} online${freeCount !== visiblePeers.length ? ` · ${freeCount} free` : ""}`}
          </span>
        </div>
        <div className="hud-chip glass" title="Other people see your dot 1–3 km from your real location">
          <IconShield size={16} />
          <span>
            Fuzzed<span className="long"> 1–3 km · never stored</span>
          </span>
        </div>
      </header>

      <div className="toast-stack" role="status">
        {conn.kind === "requesting" && (
          <div className="toast glass">
            <svg className="ring-timer" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <circle cx="11" cy="11" r="9" className="track" />
              <circle
                cx="11"
                cy="11"
                r="9"
                className="bar"
                style={{ animationDuration: `${REQUEST_TIMEOUT_MS}ms` }}
              />
            </svg>
            <span>
              Calling a stranger{distanceLabel ? ` ${distanceLabel}` : ""}…
            </span>
            <button onClick={cancelRequest} className="btn btn-ghost" style={{ height: 32 }}>
              Cancel
            </button>
          </div>
        )}
        {video === "requesting" && (
          <div className="toast glass plain">
            <span className="spinner" /> Waiting for them to accept video…
          </div>
        )}
        {notice && (
          <div key={notice.id} className="toast glass plain">
            {notice.text}
          </div>
        )}
      </div>

      {visiblePeers.length === 0 && conn.kind === "idle" && (
        <p className="empty-hint glass">
          <strong>It&rsquo;s quiet right now.</strong>{" "}You&rsquo;re on the map —
          the moment someone joins, their dot lights up. Testing? Open Pulse in a
          private window too.
        </p>
      )}

      {conn.kind === "incoming" && (
        <ConnectionPrompt
          title="Someone wants to talk"
          subtitle={`A stranger ${distanceLabel ?? "somewhere on the globe"} tapped your dot.`}
          hue={activeHue}
          acceptLabel="Say hi"
          declineLabel="Not now"
          onAccept={acceptIncoming}
          onDecline={declineIncoming}
          extra={{ label: "Block this stranger", onClick: blockPeer }}
          timeoutMs={REQUEST_TIMEOUT_MS}
        />
      )}

      {inChat && (
        <ChatPanel
          messages={messages}
          connected={conn.kind === "connected"}
          videoBusy={video !== "none"}
          hue={activeHue}
          distanceLabel={distanceLabel}
          onSend={(text) => {
            peerRef.current?.sendChat(text);
            addMessage(true, text);
          }}
          onStartVideo={startVideoRequest}
          onBlock={blockPeer}
          onEnd={endConnection}
        />
      )}

      {video === "incoming" && (
        <ConnectionPrompt
          title="Turn on video?"
          subtitle="Safe Start is on: you'll both appear blurred until you each choose to reveal. Camera off or end anytime."
          hue={activeHue}
          acceptLabel="Start video"
          declineLabel="Keep texting"
          onAccept={acceptVideo}
          onDecline={declineVideo}
        />
      )}

      {video === "active" && (
        <VideoPanel
          localStream={localStream}
          remoteStream={remoteStream}
          micOn={micOn}
          camOn={camOn}
          myReveal={myReveal}
          peerReveal={peerReveal}
          onToggleMic={toggleMic}
          onToggleCam={toggleCam}
          onToggleReveal={toggleReveal}
          onBlock={blockPeer}
          onEnd={endVideo}
        />
      )}
    </main>
  );
}
