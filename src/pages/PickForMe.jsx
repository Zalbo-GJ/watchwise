import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { encodeRecState, decodeRecState } from "../recommend/urlState";
import { buildPool, takePicks } from "../recommend/pipeline";
import { MOODS } from "../recommend/moods";
import { sessionBlockedGenres } from "../recommend/rank";
import { defaultRegion } from "../api/tmdbHelpers";
import { getDetails, normalizeTitle, titleKey } from "../api/tmdb";
import TitlePicker from "../recommend/components/TitlePicker";
import MoodPicker from "../recommend/components/MoodPicker";
import FiltersBar from "../recommend/components/FiltersBar";
import ResultCard from "../recommend/components/ResultCard";
import SurpriseModal from "../recommend/components/SurpriseModal";

const MAX_SEEDS = 5;
const MAX_MOODS = 2;
const COUNT = 10;
const NO_EXCLUDE = new Set();
const NO_PROVIDERS = [];

function PickForMe({
  exclude = NO_EXCLUDE,
  shelfSeeds,
  onReject,
  profileProviders = NO_PROVIDERS,
  region,
  onProvidersChange,
  renderActions,
}) {
  const activeRegion = region ?? defaultRegion();
  const { search } = useLocation();
  const [, setSearchParams] = useSearchParams();

  const [seeds, setSeeds] = useState([]);
  const [moods, setMoods] = useState([]);
  const [type, setType] = useState("either");
  const [time, setTime] = useState("any");
  const [providers, setProviders] = useState([]);

  const [picks, setPicks] = useState([]);
  const [status, setStatus] = useState("idle"); // idle | loading | done | error
  const [surprise, setSurprise] = useState(null);
  const [nonce, setNonce] = useState(0);

  const titleCache = useRef(new Map());
  const weights = useRef(new Map());
  const pool = useRef([]);
  const skip = useRef(new Set());
  const rejected = useRef([]);
  const blockedCount = useRef(0);
  const token = useRef(0);
  const gen = useRef(0);
  const queue = useRef(Promise.resolve());
  const picksRef = useRef([]);
  // Providers that came from a shared link are not the viewer's own choice.
  const providersFromUrl = useRef(decodeRecState(search).providers.length > 0);
  const query = useRef(null); // the state the current pool was built for

  const showPicks = (next) => {
    picksRef.current = next;
    setPicks(next);
  };

  const moodLabels = (ids) =>
    ids.map((id) => MOODS.find((m) => m.id === id)?.label).filter(Boolean);

  const absorb = (used) => used.forEach((k) => skip.current.add(k));

  const resolveSeed = useCallback(async ({ mediaType, id }) => {
    const key = `${mediaType}_${id}`;
    if (titleCache.current.has(key)) return titleCache.current.get(key);
    try {
      const title = normalizeTitle(await getDetails(mediaType, id), mediaType);
      titleCache.current.set(key, title);
      return title;
    } catch (e) {
      return null;
    }
  }, []);

  useEffect(() => {
    const myToken = ++token.current;
    const stale = () => token.current !== myToken;
    const state = decodeRecState(search);
    const effectiveProviders =
      state.providers.length > 0 ? state.providers : profileProviders;

    (async () => {
      const resolved = (await Promise.all(state.seeds.map(resolveSeed))).filter(Boolean);
      if (stale()) return;
      setSeeds(resolved);
      setMoods(state.moods);
      setType(state.type);
      setTime(state.time);
      setProviders(effectiveProviders);
      setSurprise(null);

      if (resolved.length === 0 || state.moods.length === 0) {
        showPicks([]);
        setStatus("idle");
        return;
      }

      setStatus("loading");
      gen.current += 1;
      skip.current = new Set();
      rejected.current = [];
      blockedCount.current = 0;
      query.current = {
        seeds: resolved.map((title) => ({
          title,
          weight: weights.current.get(titleKey(title)) ?? 1.0,
        })),
        moodIds: state.moods,
        type: state.type,
        time: state.time,
        providers: effectiveProviders,
      };
      try {
        pool.current = await buildPool({
          seeds: query.current.seeds,
          moodIds: state.moods,
          type: state.type,
          exclude,
        });
        if (stale()) return;
        const res = await takePicks(pool.current, {
          time: state.time,
          providers: effectiveProviders,
          region: activeRegion,
          count: COUNT,
          skip: skip.current,
        });
        if (stale()) return;
        absorb(res.used);
        showPicks(res.picks);
        setStatus("done");
      } catch (e) {
        if (!stale()) setStatus("error");
      }
    })();
    // The search runs from the URL (or a retry), not when props change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, nonce]);

  const fetchPicks = (count) =>
    takePicks(pool.current, {
      time: query.current.time,
      providers: query.current.providers,
      region: activeRegion,
      count,
      skip: skip.current,
    });

  const addSeed = (title) => {
    setSeeds((cur) =>
      cur.length >= MAX_SEEDS || cur.some((s) => titleKey(s) === titleKey(title))
        ? cur
        : [...cur, title]
    );
    titleCache.current.set(titleKey(title), title);
  };

  const addShelfSeeds = () => {
    for (const s of shelfSeeds ?? []) weights.current.set(titleKey(s.title), s.weight);
    setSeeds((cur) => {
      const next = [...cur];
      for (const s of shelfSeeds ?? []) {
        if (next.length >= MAX_SEEDS) break;
        if (!next.some((x) => titleKey(x) === titleKey(s.title))) next.push(s.title);
        titleCache.current.set(titleKey(s.title), s.title);
      }
      return next;
    });
  };

  const toggleMood = (id) =>
    setMoods((cur) =>
      cur.includes(id)
        ? cur.filter((m) => m !== id)
        : cur.length >= MAX_MOODS
        ? cur
        : [...cur, id]
    );

  const patchFilters = ({ type: t, time: tm, providers: p }) => {
    if (t !== undefined) setType(t);
    if (tm !== undefined) setTime(tm);
    if (p !== undefined) {
      setProviders(p);
      if (!providersFromUrl.current) onProvidersChange?.(p);
    }
  };

  const canFind = seeds.length >= 1 && moods.length >= 1;

  const find = () => {
    if (!canFind) return;
    const next = encodeRecState({
      seeds: seeds.map((s) => ({ mediaType: s.mediaType, id: s.id })),
      moods,
      type,
      time,
      providers,
    });
    if (encodeRecState(decodeRecState(search)) === next) {
      setNonce((n) => n + 1);
    } else {
      setSearchParams(next);
    }
  };

  // Shuffle and replacements run one at a time so each sees the skip set the
  // previous one left behind. `gen` lets a shuffle cancel queued replacements.
  const enqueue = (task) => {
    const run = queue.current.then(task, task);
    queue.current = run.catch(() => {});
    return run;
  };

  const shuffle = () => {
    const myToken = token.current;
    gen.current += 1;
    setStatus("loading");
    setSurprise(null);
    return enqueue(async () => {
      if (token.current !== myToken) return;
      try {
        const res = await fetchPicks(COUNT);
        if (token.current !== myToken) return;
        absorb(res.used);
        showPicks(res.picks);
        setStatus("done");
      } catch (e) {
        if (token.current === myToken) setStatus("error");
      }
    });
  };

  const reject = (pick) => {
    onReject?.(pick);
    const myToken = token.current;
    const myGen = gen.current;
    showPicks(picksRef.current.filter((p) => titleKey(p) !== titleKey(pick)));
    setSurprise(null);
    rejected.current = [...rejected.current, pick];
    return enqueue(async () => {
      if (token.current !== myToken || gen.current !== myGen) return;
      try {
        const blocked = sessionBlockedGenres(rejected.current);
        if (blocked.length > blockedCount.current) {
          const keep = new Set([
            ...picksRef.current.map(titleKey),
            ...rejected.current.map(titleKey),
          ]);
          const rebuilt = await buildPool({
            seeds: query.current.seeds,
            moodIds: query.current.moodIds,
            type: query.current.type,
            exclude: new Set([...exclude, ...keep]),
            extraBlockedGenres: blocked,
          });
          if (token.current !== myToken || gen.current !== myGen) return;
          blockedCount.current = blocked.length;
          pool.current = rebuilt;
          skip.current = keep;
        }
        const res = await fetchPicks(1);
        if (token.current !== myToken || gen.current !== myGen) return;
        absorb(res.used);
        showPicks([...picksRef.current, ...res.picks]);
      } catch (e) {
        // keep the cards we have; a failed replacement is not worth an error screen
      }
    });
  };

  const surpriseMe = () => {
    if (picks.length === 0) return;
    setSurprise(picks[Math.floor(Math.random() * picks.length)]);
  };

  const shownMoods = moodLabels(query.current?.moodIds ?? moods);

  return (
    <div className="rec-page">
      <h1 className="rec-title">Pick for me</h1>
      <p className="rec-lead">
        Tell us what you liked and how you feel. We'll find tonight's watch.
      </p>

      <TitlePicker
        seeds={seeds}
        max={MAX_SEEDS}
        onAdd={addSeed}
        onRemove={(key) => setSeeds((cur) => cur.filter((s) => titleKey(s) !== key))}
      >
        {shelfSeeds?.length > 0 && (
          <button type="button" className="rec-chip" onClick={addShelfSeeds}>
            + add from my 4–5★ titles
          </button>
        )}
      </TitlePicker>
      <MoodPicker selected={moods} max={MAX_MOODS} onToggle={toggleMood} />
      <FiltersBar
        type={type}
        time={time}
        providers={providers}
        region={activeRegion}
        onChange={patchFilters}
      />

      <button type="button" className="rec-go" disabled={!canFind} onClick={find}>
        Find something
      </button>

      <div className="rec-results" aria-live="polite">
        {status === "loading" && (
          <div className="rec-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <div className="rec-card rec-skeleton" key={i} />
            ))}
          </div>
        )}
        {status === "error" && (
          <div className="rec-note">
            <p>Couldn't reach the movie database — try again</p>
            <button type="button" className="rec-btn" onClick={() => setNonce((n) => n + 1)}>
              Retry
            </button>
          </div>
        )}
        {status === "done" && picks.length === 0 && (
          <div className="rec-note">
            <p>No picks left — try loosening the time or services filter</p>
            <button type="button" className="rec-btn" onClick={shuffle}>
              Shuffle
            </button>
          </div>
        )}
        {status === "done" && picks.length > 0 && (
          <>
            <div className="rec-toolbar">
              <button type="button" className="rec-btn" onClick={shuffle}>
                Shuffle
              </button>
              <button type="button" className="rec-btn ghost" onClick={surpriseMe}>
                Surprise me
              </button>
            </div>
            <div className="rec-grid">
              {picks.map((p) => (
                <ResultCard
                  key={titleKey(p)}
                  pick={p}
                  moodLabels={shownMoods}
                  onReject={() => reject(p)}
                  actionsSlot={renderActions?.(p)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {surprise && (
        <SurpriseModal
          pick={surprise}
          moodLabels={shownMoods}
          onReject={() => reject(surprise)}
          onAnother={surpriseMe}
          onClose={() => setSurprise(null)}
        />
      )}
    </div>
  );
}

export default PickForMe;
