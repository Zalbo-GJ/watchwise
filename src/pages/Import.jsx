import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiUploadCloud, FiArrowRight, FiCheck } from "react-icons/fi";
import { useShelf } from "../shelf/ShelfContext";
import { readExport, mergeCandidates } from "../import/sources";
import { matchAll, toEntries } from "../import/match";
import { img, titleKey } from "../api/tmdb";

const SOURCE_NAME = { imdb: "IMDb", letterboxd: "Letterboxd", netflix: "Netflix", trakt: "Trakt" };
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

const readText = (file) =>
  file.text ? file.text() : new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsText(file);
  });

function HowTo() {
  return (
    <div className="import-howto">
      <div>
        <h2>Letterboxd</h2>
        <p>
          Go to <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noreferrer">Settings → Data</a>{" "}
          and export your data. Unzip it and choose <code>watched.csv</code>, <code>ratings.csv</code>,{" "}
          <code>diary.csv</code> and <code>watchlist.csv</code> together.
        </p>
      </div>
      <div>
        <h2>IMDb</h2>
        <p>
          Open <a href="https://www.imdb.com/list/ratings" target="_blank" rel="noreferrer">Your ratings</a> and your
          Watchlist, and use Export on each. Choose both CSV files.
        </p>
      </div>
      <div>
        <h2>Netflix</h2>
        <p>
          Open <a href="https://www.netflix.com/viewingactivity" target="_blank" rel="noreferrer">Viewing activity</a>{" "}
          and choose Download all at the bottom. Choose <code>NetflixViewingHistory.csv</code>. Netflix doesn't say
          which episode you watched, so shows are placed by the number of episodes seen.
        </p>
      </div>
      <div>
        <h2>Trakt</h2>
        <p>
          Export your data from <a href="https://trakt.tv/settings/data" target="_blank" rel="noreferrer">Settings → Data</a>.
          Choose the <code>watched-movies.json</code>, <code>watched-shows.json</code>, <code>ratings-*.json</code>{" "}
          and <code>watchlist*.json</code> files together.
        </p>
      </div>
    </div>
  );
}

function Import() {
  const { entries, importEntries, guest } = useShelf();
  const [step, setStep] = useState("pick");
  const [files, setFiles] = useState([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState(null);
  const [added, setAdded] = useState(0);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => () => {
    cancelled.current = true;
  }, []);

  const candidates = mergeCandidates(files.flatMap((f) => f.candidates));

  const addFiles = async (list) => {
    setError(null);
    const read = await Promise.all(
      [...list].map(async (f) => {
        try {
          return readExport(f.name, await readText(f));
        } catch (e) {
          return { fileName: f.name, source: null, candidates: [], skipped: 0 };
        }
      }),
    );
    setFiles((cur) => [...cur.filter((c) => !read.some((r) => r.fileName === c.fileName)), ...read]);
  };

  const startMatching = async () => {
    cancelled.current = false;
    setStep("matching");
    setProgress({ done: 0, total: candidates.length });
    const out = await matchAll(
      candidates,
      (done, total) => !cancelled.current && setProgress({ done, total }),
      () => cancelled.current,
    );
    if (cancelled.current) return;
    setResult(out);
    setStep("review");
  };

  const fresh = result ? result.matched.filter((m) => !entries.has(titleKey(m.title))) : [];
  const kept = result ? result.matched.length - fresh.length : 0;
  const watched = fresh.filter((m) => m.candidate.status === "watched").length;
  const rated = fresh.filter((m) => m.candidate.rating).length;

  const save = async () => {
    setStep("saving");
    try {
      await importEntries(await toEntries(fresh));
      setAdded(fresh.length);
      setStep("done");
    } catch (e) {
      setError("Couldn't save the import. Check your connection and try again.");
      setStep("review");
    }
  };

  const reset = () => {
    cancelled.current = true;
    setFiles([]);
    setResult(null);
    setError(null);
    setStep("pick");
  };

  return (
    <div className="shelf-page import-page">
      <h1 className="shelf-title">Import your history</h1>
      <p className="import-lede">
        Bring your ratings, watched films and watchlist from Letterboxd, IMDb, Netflix or Trakt. Everything is read in your browser;
        only the matched titles are saved to your shelf.
      </p>

      {step === "pick" && (
        <>
          <HowTo />
          <label
            className={`dropzone${dragging ? " is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <FiUploadCloud aria-hidden="true" />
            <span><strong>Choose CSV files</strong> or drop them here</span>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              multiple
              className="sr-only"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>

          {files.length > 0 && (
            <ul className="import-files">
              {files.map((f) => (
                <li key={f.fileName} className={f.source ? "" : "is-skipped"}>
                  <span className="import-file-name">{f.fileName}</span>
                  <span>
                    {f.source
                      ? `${SOURCE_NAME[f.source]} · ${plural(f.candidates.length, "title")}${f.skipped ? ` · ${f.skipped} episodes or other rows skipped` : ""}`
                      : "Not a Letterboxd, IMDb, Netflix or Trakt list, skipped"}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="import-actions">
            <button type="button" className="btn btn-primary" disabled={!candidates.length} onClick={startMatching}>
              Match {candidates.length ? plural(candidates.length, "title") : "titles"} <FiArrowRight aria-hidden="true" />
            </button>
            {files.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={reset}>Clear</button>
            )}
          </div>
        </>
      )}

      {step === "matching" && (
        <div className="import-panel" role="status" aria-live="polite">
          <p className="import-count">
            Matching {progress.done.toLocaleString()} of {plural(progress.total, "title")}…
          </p>
          <div className="import-bar" aria-hidden="true">
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
          <p className="stat-note">Each title is looked up on TMDB. Large libraries take a minute or two.</p>
          <button type="button" className="btn btn-ghost" onClick={reset}>Cancel</button>
        </div>
      )}

      {(step === "review" || step === "saving") && result && (
        <div className="import-panel">
          <div className="stat-tiles">
            <div className="stat-tile">
              <p className="stat-label">New to your shelf</p>
              <p className="stat-value">{fresh.length.toLocaleString()}</p>
              <p className="stat-note">{watched} watched · {fresh.length - watched} to watch · {rated} rated</p>
            </div>
            <div className="stat-tile">
              <p className="stat-label">Already on your shelf</p>
              <p className="stat-value">{kept.toLocaleString()}</p>
              <p className="stat-note">Left exactly as they are</p>
            </div>
            <div className="stat-tile">
              <p className="stat-label">Couldn't match</p>
              <p className="stat-value">{result.unmatched.length.toLocaleString()}</p>
              <p className="stat-note">{result.unmatched.length ? "Listed below" : "Everything was found"}</p>
            </div>
          </div>

          {fresh.length > 0 && (
            <ul className="import-posters" aria-label="Some of the titles to add">
              {fresh.slice(0, 16).map((m) => (
                <li key={titleKey(m.title)} title={m.title.year ? `${m.title.title} (${m.title.year})` : m.title.title}>
                  {img(m.title.posterPath, "w154") ? (
                    <img src={img(m.title.posterPath, "w154")} alt={m.title.title} loading="lazy" />
                  ) : (
                    <span className="poster-placeholder">{m.title.title}</span>
                  )}
                  {m.candidate.rating && <span className="import-stars">{"★".repeat(m.candidate.rating)}</span>}
                </li>
              ))}
            </ul>
          )}

          {result.unmatched.length > 0 && (
            <details className="import-unmatched">
              <summary>Show the {plural(result.unmatched.length, "title")} we couldn't match</summary>
              <ul>
                {result.unmatched.map((c) => (
                  <li key={`${c.source}:${c.id}`}>
                    {c.name} {c.year && <span>({c.year})</span>} <small>{SOURCE_NAME[c.source]}</small>
                  </li>
                ))}
              </ul>
              <p className="stat-note">You can add these by hand from search.</p>
            </details>
          )}

          {guest && fresh.length > 0 && (
            <p className="stat-note">You're not signed in, so these are saved on this device. Sign in later to move them into your account.</p>
          )}
          {error && <p className="tracker-note" role="alert">{error}</p>}

          <div className="import-actions">
            <button type="button" className="btn btn-primary" disabled={!fresh.length || step === "saving"} onClick={save}>
              {step === "saving" ? "Saving…" : `Add ${plural(fresh.length, "title")} to my shelf`}
            </button>
            <button type="button" className="btn btn-ghost" onClick={reset}>Start over</button>
          </div>
        </div>
      )}

      {step === "done" && (
        <div className="import-panel import-done" role="status">
          <FiCheck aria-hidden="true" />
          <h2>Added {plural(added, "title")} to your shelf.</h2>
          <div className="import-actions">
            <Link to="/shelf" className="btn btn-primary">Open My shelf</Link>
            <Link to="/stats" className="btn btn-ghost">See your stats</Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default Import;
