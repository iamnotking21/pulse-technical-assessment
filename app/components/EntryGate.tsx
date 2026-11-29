"use client";

import { useEffect, useState } from "react";

export default function EntryGate({
  onReady,
}: {
  onReady: (lat: number, lng: number) => Promise<void>;
}) {
  const [status, setStatus] = useState<"idle" | "locating" | "error">("idle");
  const [error, setError] = useState<string>("");

  // Warm the serverless function + database while the visitor reads this page.
  useEffect(() => {
    void fetch("/api/health", { cache: "no-store" }).catch(() => {});
  }, []);

  function fail(message: string) {
    setStatus("error");
    setError(message);
  }

  function enter() {
    if (!("geolocation" in navigator)) {
      fail("Your browser doesn't support location access.");
      return;
    }
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onReady(pos.coords.latitude, pos.coords.longitude).catch(() =>
          fail("Couldn't reach Pulse. Check your connection and try again."),
        );
      },
      (err) =>
        fail(
          err.code === err.PERMISSION_DENIED
            ? "Pulse needs your location to place your dot — it's fuzzed by 1–3 km and never stored. Allow location access and try again."
            : "Couldn't get your location. Please try again.",
        ),
      // High accuracy + maximumAge:0 forces a fresh fix (Wi-Fi/GPS scan)
      // instead of reusing the browser's cached IP-based location.
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  const locating = status === "locating";

  return (
    <main className="gate">
      <div className="gate-orbit rise" aria-hidden="true">
        <span />
        <span />
        <span />
        <div className="gate-core" />
      </div>

      <div>
        <p className="eyebrow rise rise-1">
          <span className="live-dot" /> Strangers, live, everywhere
        </p>
        <h1 className="display gate-title rise rise-2">
          Pulse<em>.</em>
        </h1>
        <p className="lede rise rise-3">
          A living globe of anonymous strangers. Drop onto the map, tap a dot,
          start talking.
        </p>
      </div>

      <div className="rise rise-4" style={{ display: "grid", gap: 14, justifyItems: "center" }}>
        <button onClick={enter} disabled={locating} className="btn btn-primary btn-lg">
          {locating ? (
            <>
              <span className="spinner" /> Finding you on the globe…
            </>
          ) : status === "error" ? (
            "Try again"
          ) : (
            "Enter Pulse"
          )}
        </button>
        {status === "error" && (
          <p role="alert" className="gate-error">
            {error}
          </p>
        )}
      </div>

      <ul className="gate-facts rise rise-4">
        <li>
          <strong>Fuzzed 1–3 km</strong>
          <span>Your dot lands near you, never on you.</span>
        </li>
        <li>
          <strong>No account</strong>
          <span>Close the tab and you were never here.</span>
        </li>
        <li>
          <strong>Peer-to-peer</strong>
          <span>Chat and video never touch our server.</span>
        </li>
      </ul>
    </main>
  );
}
