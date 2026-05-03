import ResultCard from "./ResultCard";

function SurpriseModal({ pick, moodLabels, onReject, onAnother, onClose }) {
  return (
    <div className="rec-overlay" onClick={onClose}>
      <div
        className="rec-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Surprise pick"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="rec-h">Tonight, watch this</h2>
        <ResultCard pick={pick} moodLabels={moodLabels} onReject={onReject} />
        <div className="rec-actions">
          <button type="button" className="rec-btn" onClick={onAnother}>
            Another one
          </button>
          <button type="button" className="rec-btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default SurpriseModal;
