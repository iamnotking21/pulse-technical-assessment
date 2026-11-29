export type DescType = "offer" | "answer" | "ice";
export type PeerControl =
  | "video-request"
  | "video-accept"
  | "video-decline"
  | "video-end"
  | "reveal-on" // Safe Start: "I'm happy to unblur"
  | "reveal-off"; // Safe Start: "blur me again"

const PEER_CONTROLS: readonly PeerControl[] = [
  "video-request",
  "video-accept",
  "video-decline",
  "video-end",
  "reveal-on",
  "reveal-off",
];

/**
 * Safe Start blur, applied on the SENDER side.
 *
 * Each frame is shrunk to a ~14px-wide thumbnail and scaled back up with
 * smoothing, which destroys facial detail while keeping colour and motion
 * (you can tell someone is there and moving, not who they are). Because this
 * happens before frames are encoded, raw video never leaves the device until
 * its owner consents — a tampered client on the other end can't "unblur" it,
 * unlike a CSS filter on the receiver.
 */
class BlurredCamera {
  readonly track: MediaStreamTrack;
  private readonly video: HTMLVideoElement;
  private readonly timer: number;

  constructor(camera: MediaStreamTrack) {
    const { width = 640, height = 480 } = camera.getSettings();
    const aspect = height / width || 0.75;

    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = new MediaStream([camera]);
    void this.video.play().catch(() => {});

    const small = document.createElement("canvas");
    small.width = 14;
    small.height = Math.max(1, Math.round(14 * aspect));
    const out = document.createElement("canvas");
    out.width = 320;
    out.height = Math.round(320 * aspect);
    const sctx = small.getContext("2d")!;
    const octx = out.getContext("2d")!;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = "high";

    const draw = () => {
      if (this.video.readyState >= 2) {
        sctx.drawImage(this.video, 0, 0, small.width, small.height);
        octx.drawImage(small, 0, 0, out.width, out.height);
      } else {
        octx.fillStyle = "#11141e";
        octx.fillRect(0, 0, out.width, out.height);
      }
    };
    draw();
    // setInterval rather than rAF so frames keep flowing in a background tab.
    this.timer = window.setInterval(draw, 1000 / 15);
    this.track = out.captureStream(15).getVideoTracks()[0];
  }

  stop() {
    window.clearInterval(this.timer);
    this.track.stop();
    this.video.srcObject = null;
  }
}

interface PeerCallbacks {
  onSignal: (type: DescType, payload: string) => void;
  onChat: (text: string) => void;
  onControl: (ctrl: PeerControl) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
  onChannelOpen: () => void;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

export class PeerSession {
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel | null = null;
  private readonly polite: boolean;
  private makingOffer = false;
  private ignoreOffer = false;
  private localStream: MediaStream | null = null;
  private blurred: BlurredCamera | null = null;
  private videoSender: RTCRtpSender | null = null;
  private revealed = false;
  private closed = false;
  private readonly cb: PeerCallbacks;
  private pendingCandidates: RTCIceCandidateInit[] = [];

  constructor(initiator: boolean, cb: PeerCallbacks) {
    this.cb = cb;
    this.polite = !initiator;
    this.pc = new RTCPeerConnection(ICE_CONFIG);

    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.cb.onSignal("ice", JSON.stringify(candidate));
      }
    };

    this.pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await this.pc.setLocalDescription();
        if (this.pc.localDescription) {
          this.cb.onSignal("offer", JSON.stringify(this.pc.localDescription));
        }
      } finally {
        this.makingOffer = false;
      }
    };

    this.pc.ontrack = ({ streams }) => {
      this.cb.onRemoteStream(streams[0] ?? null);
    };

    this.pc.onconnectionstatechange = () => {
      this.cb.onConnectionState(this.pc.connectionState);
    };

    if (initiator) {
      this.dc = this.pc.createDataChannel("chat");
      this.wireDataChannel(this.dc);
    } else {
      this.pc.ondatachannel = (e) => {
        this.dc = e.channel;
        this.wireDataChannel(this.dc);
      };
    }
  }

  private wireDataChannel(dc: RTCDataChannel) {
    dc.onopen = () => this.cb.onChannelOpen();
    dc.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string);
        if (msg.t === "chat" && typeof msg.text === "string") {
          this.cb.onChat(msg.text);
        } else if (msg.t === "ctrl" && PEER_CONTROLS.includes(msg.ctrl)) {
          this.cb.onControl(msg.ctrl as PeerControl);
        }
      } catch {}
    };
  }

  async handleSignal(type: DescType, payload: string) {
    if (this.closed) return;
    const data = JSON.parse(payload);

    if (type === "ice") {
      if (!this.pc.remoteDescription) {
        this.pendingCandidates.push(data);
        return;
      }
      try {
        await this.pc.addIceCandidate(data);
      } catch {}
      return;
    }

    const desc = data as RTCSessionDescriptionInit;
    const offerCollision =
      desc.type === "offer" &&
      (this.makingOffer || this.pc.signalingState !== "stable");
    this.ignoreOffer = !this.polite && offerCollision;
    if (this.ignoreOffer) return;

    try {
      await this.pc.setRemoteDescription(desc);
      // Candidates can only be applied once a remote description exists;
      // flushing them before this line made addIceCandidate throw (silently).
      await this.flushPendingCandidates();
      if (desc.type === "offer") {
        await this.pc.setLocalDescription();
        if (this.pc.localDescription) {
          this.cb.onSignal("answer", JSON.stringify(this.pc.localDescription));
        }
      }
    } catch (err) {
      // e.g. a duplicate/late answer arriving in the "stable" state.
      console.warn("[webrtc] failed to apply remote description", err);
    }
  }

  private async flushPendingCandidates() {
    if (this.pendingCandidates.length === 0) return;
    const queued = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const candidate of queued) {
      try {
        await this.pc.addIceCandidate(candidate);
      } catch {}
    }
  }

  sendChat(text: string) {
    // Must match the receiver's `msg.t === "chat"` check in wireDataChannel.
    this.safeSend({ t: "chat", text });
  }

  sendControl(ctrl: PeerControl) {
    this.safeSend({ t: "ctrl", ctrl });
  }

  private safeSend(obj: unknown) {
    if (this.dc && this.dc.readyState === "open") {
      this.dc.send(JSON.stringify(obj));
    }
  }

  /**
   * Start camera + mic. Video always starts in Safe Start mode: what we send is
   * the blurred rendition, never the raw camera, until setRevealed(true).
   * Returns the raw local stream for the self-view.
   */
  async startVideo(): Promise<MediaStream> {
    if (!this.localStream) {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      const [audio] = this.localStream.getAudioTracks();
      const [camera] = this.localStream.getVideoTracks();
      this.blurred = camera ? new BlurredCamera(camera) : null;
      const outgoing = new MediaStream(
        [audio, this.blurred?.track].filter(Boolean) as MediaStreamTrack[],
      );
      for (const track of outgoing.getTracks()) {
        const sender = this.pc.addTrack(track, outgoing);
        if (track.kind === "video") this.videoSender = sender;
      }
      this.revealed = false;
    }
    return this.localStream;
  }

  /**
   * Swap the outgoing video between blurred and raw without renegotiation.
   * Called with true only once BOTH people have opted in (see page.tsx).
   */
  async setRevealed(on: boolean) {
    if (on === this.revealed || !this.videoSender || !this.localStream) return;
    const camera = this.localStream.getVideoTracks()[0];
    const next = on ? camera : this.blurred?.track;
    if (!next) return;
    this.revealed = on;
    try {
      await this.videoSender.replaceTrack(next);
    } catch (err) {
      this.revealed = !on;
      console.warn("[webrtc] replaceTrack failed", err);
    }
  }

  /** Mute/unmute without renegotiating (the track keeps flowing as silence/black). */
  setMicEnabled(on: boolean) {
    this.localStream?.getAudioTracks().forEach((t) => (t.enabled = on));
  }

  setCamEnabled(on: boolean) {
    // The blurred rendition is drawn from this same track, so it goes dark too.
    this.localStream?.getVideoTracks().forEach((t) => (t.enabled = on));
  }

  stopVideo() {
    this.blurred?.stop();
    this.blurred = null;
    this.videoSender = null;
    this.revealed = false;
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      for (const sender of this.pc.getSenders()) {
        if (sender.track) {
          try {
            this.pc.removeTrack(sender);
          } catch {}
        }
      }
      this.localStream = null;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stopVideo();
    if (this.dc) {
      try {
        this.dc.close();
      } catch {}
    }
    try {
      this.pc.close();
    } catch {}
  }
}
