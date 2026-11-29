"use client";

import { useEffect, useRef, useState } from "react";
import "mapbox-gl/dist/mapbox-gl.css";
import type { Map as MapboxMap, Marker } from "mapbox-gl";
import type { PeerDot } from "@/lib/types";
import { peerColor } from "@/lib/color";

// No fallback: a hard-coded placeholder token made `!TOKEN` always false, so
// the map silently failed to load instead of telling the developer what's missing.
const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

function prefersReducedMotion() {
  return typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function WorldMap({
  peers,
  me,
  onPeerClick,
  canConnect,
  activePeerId,
}: {
  peers: PeerDot[];
  me: { lat: number; lng: number } | null;
  onPeerClick: (id: string) => void;
  canConnect: boolean;
  /** The stranger we're requesting / talking to — their dot is emphasised. */
  activePeerId: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const meMarkerRef = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);

  // Marker click handlers are bound once, so read the live click handler +
  // connectability through refs (synced in an effect, never during render).
  const onPeerClickRef = useRef(onPeerClick);
  const canConnectRef = useRef(canConnect);
  useEffect(() => {
    onPeerClickRef.current = onPeerClick;
    canConnectRef.current = canConnect;
  });

  // Initialise the map once.
  useEffect(() => {
    if (!TOKEN || !containerRef.current) return;
    let cancelled = false;
    const markers = markersRef.current;

    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !containerRef.current) return;
      mapboxgl.accessToken = TOKEN;
      const center: [number, number] = me ? [me.lng, me.lat] : [0, 20];
      const map = new mapboxgl.Map({
        container: containerRef.current,
        style: "mapbox://styles/mapbox/dark-v11",
        projection: "globe",
        center,
        zoom: 1.15,
        attributionControl: false,
      });
      map.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");
      map.on("style.load", () => {
        // Night-side atmosphere: thin glowing horizon, deep space, faint stars.
        map.setFog({
          color: "rgb(14, 18, 32)",
          "high-color": "rgb(30, 52, 92)",
          "horizon-blend": 0.06,
          "space-color": "rgb(4, 5, 10)",
          "star-intensity": 0.45,
        });
      });
      map.on("load", () => {
        if (cancelled) return;
        setReady(true);
        // Arrive from orbit: start on the whole globe, then glide down to the user.
        if (me) {
          map.flyTo({
            center,
            zoom: 3.3,
            duration: prefersReducedMotion() ? 0 : 2800,
            curve: 1.6,
            essential: false,
          });
        }
      });
      mapRef.current = map;
    })();

    return () => {
      cancelled = true;
      markers.forEach((m) => m.remove());
      markers.clear();
      meMarkerRef.current?.remove();
      meMarkerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      setReady(false);
    };
    // `me` is only read for the initial center; we don't want to re-init on change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Show / move the user's own "you are here" marker. This uses the real
  // location, but it is only ever rendered locally — peers see the fuzzed dot.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !me) return;
    let cancelled = false;

    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled) return;
      if (!meMarkerRef.current) {
        const el = document.createElement("div");
        el.className = "me-marker";
        el.setAttribute("aria-label", "You are here");
        el.innerHTML =
          '<span class="me-ring"></span><span class="me-core"></span><span class="me-label">You</span>';
        meMarkerRef.current = new mapboxgl.Marker({ element: el })
          .setLngLat([me.lng, me.lat])
          .addTo(map);
      } else {
        meMarkerRef.current.setLngLat([me.lng, me.lat]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [me, ready]);

  // Reconcile markers whenever the peer list changes (or the map becomes ready).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let cancelled = false;

    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled) return;
      const markers = markersRef.current;
      const seen = new Set<string>();

      for (const peer of peers) {
        seen.add(peer.id);
        let marker = markers.get(peer.id);
        if (!marker) {
          const el = document.createElement("button");
          el.type = "button";
          el.className = "pulse-dot is-new";
          el.style.setProperty("--c", peerColor(peer.id));
          // De-sync the ripples so the globe "breathes" rather than blinks.
          el.style.setProperty("--delay", `${(Math.random() * 2.8).toFixed(2)}s`);
          el.innerHTML = '<span class="core"></span>';
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            if (canConnectRef.current && !el.classList.contains("is-busy")) {
              onPeerClickRef.current(peer.id);
            }
          });
          marker = new mapboxgl.Marker({ element: el })
            .setLngLat([peer.lng, peer.lat])
            .addTo(map);
          markers.set(peer.id, marker);
          window.setTimeout(() => el.classList.remove("is-new"), 700);
        }
        // A peer that re-joined gets a fresh privacy offset — move the dot.
        marker.setLngLat([peer.lng, peer.lat]);
        const el = marker.getElement();
        el.classList.toggle("is-busy", peer.busy && peer.id !== activePeerId);
        el.classList.toggle("is-active", peer.id === activePeerId);
        el.setAttribute(
          "aria-label",
          peer.busy ? "Stranger — in a conversation" : "Stranger — tap to connect",
        );
        el.title = peer.busy ? "In a conversation" : "Tap to connect";
      }

      // Drop markers for peers that went offline / got filtered out.
      for (const [id, marker] of markers) {
        if (!seen.has(id)) {
          marker.remove();
          markers.delete(id);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [peers, ready, activePeerId]);

  return (
    <div className="map-root" data-locked={!canConnect}>
      <div ref={containerRef} className="h-full w-full" />

      {!TOKEN && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <p className="glass max-w-md rounded-2xl p-5 text-sm text-zinc-200">
            Set <code className="text-emerald-300">NEXT_PUBLIC_MAPBOX_TOKEN</code> in{" "}
            <code>.env</code> (then restart the dev server) to load the map.
          </p>
        </div>
      )}
    </div>
  );
}
