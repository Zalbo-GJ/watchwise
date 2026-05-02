import { useEffect, useState } from "react";
import { getProviderList, img } from "../../api/tmdb";

const TYPES = [
  ["movie", "Movie"],
  ["tv", "Series"],
  ["either", "Either"],
];

const TIME_LABEL = {
  movie: "Under 2h",
  tv: "Finish in a weekend",
  either: "Under 2h / Finish in a weekend",
};

async function loadProviders(type, region) {
  const types = type === "either" ? ["movie", "tv"] : [type];
  const lists = await Promise.all(
    types.map((t) => getProviderList(t, region).catch(() => []))
  );
  const byId = new Map();
  for (const p of lists.flat()) if (!byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.priority - b.priority);
}

const TOP = 12;

// The top services, plus any selected ones that fall outside them.
const visibleProviders = (list, selected) => [
  ...list.slice(0, TOP),
  ...list.slice(TOP).filter((p) => selected.includes(p.id)),
];

function FiltersBar({ type, time, providers, region, onChange }) {
  const [list, setList] = useState([]);

  useEffect(() => {
    let cancelled = false;
    loadProviders(type, region).then((l) => {
      if (!cancelled) setList(l);
    });
    return () => {
      cancelled = true;
    };
  }, [type, region]);

  const shown = visibleProviders(list, providers);

  const toggleProvider = (id) =>
    onChange({
      providers: providers.includes(id)
        ? providers.filter((p) => p !== id)
        : [...providers, id],
    });

  return (
    <div className="rec-section">
      <h2 className="rec-h">Filters</h2>
      <div className="rec-chips" role="group" aria-label="Type">
        {TYPES.map(([value, label]) => (
          <button
            type="button"
            key={value}
            className={`rec-chip${type === value ? " on" : ""}`}
            aria-pressed={type === value}
            onClick={() => onChange({ type: value })}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`rec-chip${time === "short" ? " on" : ""}`}
          aria-pressed={time === "short"}
          onClick={() => onChange({ time: time === "short" ? "any" : "short" })}
        >
          {TIME_LABEL[type]}
        </button>
      </div>
      {shown.length > 0 && (
        <>
          <p className="rec-sub">Only on my services</p>
          <div className="rec-chips">
            {shown.map((p) => {
              const on = providers.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  title={p.name}
                  aria-label={p.name}
                  aria-pressed={on}
                  className={`rec-logo${on ? " on" : ""}`}
                  onClick={() => toggleProvider(p.id)}
                >
                  {p.logoPath ? <img src={img(p.logoPath, "w92")} alt="" /> : p.name}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export default FiltersBar;
