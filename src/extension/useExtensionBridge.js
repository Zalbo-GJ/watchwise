import { useEffect, useRef } from "react";
import { useAuth } from "../auth/AuthContext";
import { useShelf } from "../shelf/ShelfContext";
import { applyDetection } from "./apply";
import { searchMulti, getDetails, tmdbGet } from "../api/tmdb";
import { airedSeasons, airedInSeason } from "../shelf/progress";
import { markProcessed, unmarkProcessed, markSeen } from "./inboxStore";

const post = (msg) => window.postMessage(msg, window.location.origin);
const ack = (id, result) => post({ source: "watchwise-app", type: "ack", id, result });

const hasShow = (d) => typeof d.show === "string" && d.show.trim() !== "";

function valid(d) {
  if (d.action === "rate") {
    return d.ref != null && d.ref !== "" && Number.isInteger(d.rating) && d.rating >= 1 && d.rating <= 5;
  }
  if (d.action === "want") {
    return (
      hasShow(d) ||
      (typeof d.tmdbId === "number" && (d.mediaType === "movie" || d.mediaType === "tv")) ||
      (typeof d.imdbId === "string" && d.imdbId !== "")
    );
  }
  if (d.action != null) return false;
  return (d.kind === "episode" || d.kind === "movie") && hasShow(d);
}

async function answer(msg) {
  if (msg.op === "search") {
    const query = String(msg.query || "").trim();
    if (!query) return [];
    const results = await searchMulti(query);
    return results.slice(0, 6).map((t) => ({
      id: t.id,
      mediaType: t.mediaType,
      title: t.title,
      year: t.year,
      posterPath: t.posterPath,
    }));
  }
  if (msg.op === "seasons" && typeof msg.tvId === "number") {
    const details = await getDetails("tv", msg.tvId);
    return Promise.all(
      airedSeasons(details).map(async (s) => {
        const data = await tmdbGet(`/tv/${msg.tvId}/season/${s.season}`);
        const aired = airedInSeason(details, s.season);
        const episodes = (data.episodes || [])
          .filter((e) => e.episode_number <= aired)
          .map((e) => ({ episode: e.episode_number, name: e.name || "" }));
        return { season: s.season, name: s.name, episodes };
      })
    );
  }
  return null;
}

async function respond(msg) {
  const base = { source: "watchwise-app", type: "response", reqId: msg.reqId };
  if (msg.op !== "search" && msg.op !== "seasons") {
    return post({ ...base, ok: false, error: "bad-request" });
  }
  try {
    const data = await answer(msg);
    post(data ? { ...base, ok: true, data } : { ...base, ok: false, error: "bad-request" });
  } catch (e) {
    post({ ...base, ok: false, error: "tmdb" });
  }
}

// Receives queued detections from the extension (window.postMessage), applies
// them one at a time to the active shelf, and acks each. Waits for auth to
// finish loading AND the shelf to be ready (ready alone is true during auth load).
export function useExtensionBridge() {
  const { loading } = useAuth();
  const shelf = useShelf();
  const canSave = !loading && !!shelf.ready;

  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;
  const canSaveRef = useRef(canSave);
  canSaveRef.current = canSave;
  const pending = useRef([]);
  const inFlight = useRef(new Set());
  const draining = useRef(false);

  const drainRef = useRef(null);
  drainRef.current = async () => {
    if (draining.current) return;
    draining.current = true;
    try {
      while (canSaveRef.current && pending.current.length) {
        const d = pending.current.shift();
        let claimed = false;
        try {
          if (!valid(d)) {
            ack(d.id, "skipped");
          } else if (!markProcessed(d.id)) {
            // claimed first (fresh storage read): another tab or an earlier run has it
            ack(d.id, "duplicate");
          } else {
            claimed = true;
            const { entries, restoreEntry } = shelfRef.current;
            const res = await applyDetection(d, { entries, restoreEntry });
            ack(d.id, res.result);
          }
        } catch (e) {
          // release the claim, no ack: the extension resends it next sync
          if (claimed) unmarkProcessed(d.id);
          console.warn("Watchwise: could not apply detection", d && d.id, e);
        } finally {
          inFlight.current.delete(d.id);
        }
      }
    } finally {
      draining.current = false;
    }
  };

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || msg.source !== "watchwise-ext") return;
      // Any valid extension message proves it's installed: `hello` is posted at
      // document_start, usually before this listener exists, so queue counts too.
      if (msg.type === "hello" || (msg.type === "queue" && Array.isArray(msg.items))) markSeen();
      if (msg.type === "request") {
        respond(msg);
        return;
      }
      if (msg.type === "hello") {
        if (canSaveRef.current) post({ source: "watchwise-app", type: "ready" });
      } else if (msg.type === "queue" && Array.isArray(msg.items)) {
        msg.items.forEach((d) => {
          if (!d || d.id == null || inFlight.current.has(d.id)) return;
          inFlight.current.add(d.id);
          pending.current.push(d);
        });
        drainRef.current();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!canSave) return;
    post({ source: "watchwise-app", type: "ready" });
    drainRef.current();
  }, [canSave]);
}
