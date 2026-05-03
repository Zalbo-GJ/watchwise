import { MOODS } from "../moods";

function MoodPicker({ selected, max = 2, onToggle }) {
  const full = selected.length >= max;
  return (
    <div className="rec-section">
      <h2 className="rec-h">What mood are you in?</h2>
      <p className="rec-sub">Pick up to {max}.</p>
      <div className="rec-chips">
        {MOODS.map((m) => {
          const on = selected.includes(m.id);
          return (
            <button
              type="button"
              key={m.id}
              className={`rec-chip${on ? " on" : ""}`}
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => onToggle(m.id)}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default MoodPicker;
