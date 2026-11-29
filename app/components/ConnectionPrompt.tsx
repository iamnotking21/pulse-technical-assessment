"use client";

import { useEffect, useRef } from "react";

// Centered prompt for "someone wants to connect" / "start video?".
export default function ConnectionPrompt({
  title,
  subtitle,
  hue,
  acceptLabel,
  declineLabel,
  onAccept,
  onDecline,
  extra,
  timeoutMs,
}: {
  title: string;
  subtitle?: string;
  /** Stranger's hue, so the card matches their dot on the map. */
  hue?: number;
  acceptLabel: string;
  declineLabel: string;
  onAccept: () => void;
  onDecline: () => void;
  /** Optional tertiary action (e.g. "Decline & block"). */
  extra?: { label: string; onClick: () => void };
  /** Shows a draining bar so the user knows the request will expire. */
  timeoutMs?: number;
}) {
  const acceptRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    acceptRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDecline();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDecline]);

  return (
    <div className="scrim">
      <div
        className="prompt glass"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="prompt-title"
      >
        {hue !== undefined && (
          <div className="prompt-orb">
            <div className="orb orb-lg orb-breathe" style={{ "--h": hue } as React.CSSProperties} />
          </div>
        )}
        <h2 id="prompt-title" className="display">
          {title}
        </h2>
        {subtitle && <p>{subtitle}</p>}
        <div className="prompt-actions">
          <button onClick={onDecline} className="btn btn-ghost">
            {declineLabel}
          </button>
          <button ref={acceptRef} onClick={onAccept} className="btn btn-primary">
            {acceptLabel}
          </button>
        </div>
        {extra && (
          <div className="prompt-extra">
            <button onClick={extra.onClick} className="btn btn-quiet">
              {extra.label}
            </button>
          </div>
        )}
        {timeoutMs && (
          <div className="prompt-timer" style={{ animationDuration: `${timeoutMs}ms` }} />
        )}
      </div>
    </div>
  );
}
