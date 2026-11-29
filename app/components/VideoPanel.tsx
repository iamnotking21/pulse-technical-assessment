"use client";

import { useEffect, useRef } from "react";
import {
  IconBan,
  IconEye,
  IconEyeOff,
  IconMic,
  IconMicOff,
  IconPhoneOff,
  IconShield,
  IconVideo,
  IconVideoOff,
} from "./Icons";

export default function VideoPanel({
  localStream,
  remoteStream,
  micOn,
  camOn,
  myReveal,
  peerReveal,
  onToggleMic,
  onToggleCam,
  onToggleReveal,
  onBlock,
  onEnd,
}: {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  /** Safe Start: have I opted in to unblur? */
  myReveal: boolean;
  /** Safe Start: has the stranger opted in? */
  peerReveal: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleReveal: () => void;
  onBlock: () => void;
  onEnd: () => void;
}) {
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const revealed = myReveal && peerReveal;

  useEffect(() => {
    if (localRef.current && localRef.current.srcObject !== localStream) {
      localRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteRef.current && remoteRef.current.srcObject !== remoteStream) {
      remoteRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  return (
    <section className="video" aria-label="Video call">
      <video ref={remoteRef} autoPlay playsInline className="video-remote" />
      {!remoteStream && (
        <div className="video-waiting">
          <span className="spinner" style={{ width: 28, height: 28 }} />
          <span>Waiting for the stranger&rsquo;s camera…</span>
        </div>
      )}

      {!revealed && (
        <div className="safe-start glass" role="status">
          <div className="safe-start-head">
            <IconShield size={18} />
            <strong>Safe Start</strong>
          </div>
          <p>
            Video stays blurred — on both ends, before it ever leaves the
            device — until you <em>both</em> tap Reveal.
          </p>
          <div className="consent">
            <span className={myReveal ? "on" : ""}>
              <i /> You {myReveal ? "· ready" : "· not yet"}
            </span>
            <span className={peerReveal ? "on" : ""}>
              <i /> Stranger {peerReveal ? "· ready" : "· not yet"}
            </span>
          </div>
        </div>
      )}

      <div className={`video-self ${revealed ? "" : "is-blurred"}`}>
        <video ref={localRef} autoPlay playsInline muted />
        <span className="tag">
          {!camOn ? "Camera off" : revealed ? "You" : "They see you blurred"}
        </span>
      </div>

      <div className="video-dock glass">
        <button
          onClick={onToggleMic}
          className="btn btn-ghost btn-round"
          aria-pressed={micOn}
          aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
          title={micOn ? "Mute" : "Unmute"}
        >
          {micOn ? <IconMic size={22} /> : <IconMicOff size={22} />}
        </button>
        <button
          onClick={onToggleCam}
          className="btn btn-ghost btn-round"
          aria-pressed={camOn}
          aria-label={camOn ? "Turn camera off" : "Turn camera on"}
          title={camOn ? "Camera off" : "Camera on"}
        >
          {camOn ? <IconVideo size={22} /> : <IconVideoOff size={22} />}
        </button>
        <button
          onClick={onToggleReveal}
          className={`btn reveal-btn ${myReveal ? "btn-ghost" : "btn-primary"}`}
          aria-pressed={myReveal}
        >
          {myReveal ? <IconEyeOff size={20} /> : <IconEye size={20} />}
          {revealed ? "Blur me" : myReveal ? "Waiting… undo" : "Reveal me"}
        </button>
        <button
          onClick={onBlock}
          className="btn btn-ghost btn-round"
          aria-label="Block this stranger"
          title="Block — end now and never see them again this session"
        >
          <IconBan size={22} />
        </button>
        <button
          onClick={onEnd}
          className="btn btn-danger btn-round"
          aria-label="End video"
          title="End video"
        >
          <IconPhoneOff size={22} />
        </button>
      </div>
    </section>
  );
}
