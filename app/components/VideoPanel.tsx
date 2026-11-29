"use client";

import { useEffect, useRef } from "react";
import { IconMic, IconMicOff, IconPhoneOff, IconVideo, IconVideoOff } from "./Icons";

export default function VideoPanel({
  localStream,
  remoteStream,
  micOn,
  camOn,
  onToggleMic,
  onToggleCam,
  onEnd,
}: {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onEnd: () => void;
}) {
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);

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

      <div className="video-self">
        <video ref={localRef} autoPlay playsInline muted />
        <span className="tag">{camOn ? "You" : "Camera off"}</span>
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
        <button onClick={onEnd} className="btn btn-danger" style={{ height: 56, padding: "0 24px" }}>
          <IconPhoneOff size={20} /> End video
        </button>
      </div>
    </section>
  );
}
