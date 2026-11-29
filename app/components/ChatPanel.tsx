"use client";

import { useEffect, useRef, useState } from "react";
import { IconBan, IconPhoneOff, IconSend, IconVideo } from "./Icons";

export interface ChatMessage {
  id: number;
  mine: boolean;
  text: string;
}

const ICEBREAKERS = [
  "Hey 👋 what time is it there?",
  "What's the view outside your window?",
  "What are you listening to lately?",
  "Best food where you are?",
];

const MAX_LEN = 500;

export default function ChatPanel({
  messages,
  connected,
  videoBusy,
  hue,
  distanceLabel,
  onSend,
  onStartVideo,
  onBlock,
  onEnd,
}: {
  messages: ChatMessage[];
  connected: boolean;
  videoBusy: boolean;
  hue: number;
  distanceLabel: string | null;
  onSend: (text: string) => void;
  onStartVideo: () => void;
  onBlock: () => void;
  onEnd: () => void;
}) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  useEffect(() => {
    if (connected) inputRef.current?.focus();
  }, [connected]);

  function send(text: string) {
    const clean = text.trim().slice(0, MAX_LEN);
    if (!clean || !connected) return;
    onSend(clean);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    send(draft);
    setDraft("");
  }

  return (
    <aside className="chat glass" aria-label="Chat with stranger">
      <header className="chat-head">
        <div className="orb" style={{ "--h": hue } as React.CSSProperties} />
        <div className="who">
          <p className="display name">Stranger</p>
          <p className="meta">
            {connected ? (
              <>
                <span className="live-dot" style={{ width: 6, height: 6 }} />
                <span className="ok">Connected</span>
                <span>· peer-to-peer{distanceLabel ? ` · ${distanceLabel}` : ""}</span>
              </>
            ) : (
              <>
                <span className="spinner" style={{ width: 10, height: 10, borderWidth: 1.5 }} />
                <span>Opening a direct line…</span>
              </>
            )}
          </p>
        </div>
        <div className="actions">
          <button
            onClick={onStartVideo}
            disabled={!connected || videoBusy}
            className="btn btn-ghost btn-icon"
            aria-label="Start video call"
            title="Start video call"
          >
            <IconVideo />
          </button>
          <button
            onClick={onBlock}
            className="btn btn-ghost btn-icon"
            aria-label="Block this stranger"
            title="Block — end now and never see them again this session"
          >
            <IconBan />
          </button>
          <button
            onClick={onEnd}
            className="btn btn-danger btn-icon"
            aria-label="End conversation"
            title="End conversation"
          >
            <IconPhoneOff />
          </button>
        </div>
      </header>

      <div className="chat-body" aria-live="polite">
        {messages.length === 0 && (
          <div className="chat-empty">
            <p className="display title">Say hello.</p>
            <p>
              Messages go straight to them — never stored, gone when either of
              you leaves.
            </p>
            <div className="icebreakers">
              {ICEBREAKERS.map((line) => (
                <button key={line} disabled={!connected} onClick={() => send(line)}>
                  {line}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={m.id}
            className={`bubble-row ${m.mine ? "mine" : "theirs"} ${
              i > 0 && messages[i - 1].mine === m.mine ? "same" : ""
            }`}
          >
            <span className="bubble">{m.text}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="chat-compose">
        <label htmlFor="chat-input" className="sr-only">
          Message
        </label>
        <input
          id="chat-input"
          ref={inputRef}
          value={draft}
          maxLength={MAX_LEN}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          placeholder={connected ? "Write something…" : "Connecting…"}
          disabled={!connected}
        />
        <button
          type="submit"
          disabled={!connected || !draft.trim()}
          className="btn btn-primary"
          aria-label="Send"
        >
          <IconSend />
        </button>
      </form>
    </aside>
  );
}
