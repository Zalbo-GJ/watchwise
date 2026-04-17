import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import TitleCard, { TitleCardSkeleton } from "./TitleCard";
import { Reveal } from "../hooks/useReveal";

function Rail({ index, eyebrow, title, items, seeAll, showType = false }) {
  const track = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const id = `rail-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, items]);

  const page = (dir) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <Reveal as="section" className="rail-section" aria-labelledby={id}>
      <div className="section-head">
        <div>
          <p className="eyebrow">
            {index && <span className="eyebrow-index">{index}</span>}
            {eyebrow}
          </p>
          <h2 id={id} className="section-title">{title}</h2>
        </div>
        <div className="rail-controls">
          {seeAll && (
            <Link to={seeAll} className="see-all">
              See all <FiArrowRight aria-hidden="true" />
            </Link>
          )}
          <button className="icon-btn" onClick={() => page(-1)} disabled={edges.start} aria-label={`Scroll ${title} left`}>
            <FiChevronLeft aria-hidden="true" />
          </button>
          <button className="icon-btn" onClick={() => page(1)} disabled={edges.end} aria-label={`Scroll ${title} right`}>
            <FiChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <ul className="rail" ref={track} onScroll={measure}>
        {(items || Array.from({ length: 8 }, () => null)).map((t, i) => (
          <li key={t ? `${t.mediaType}_${t.id}` : i}>
            {t ? <TitleCard title={t} showType={showType} /> : <TitleCardSkeleton />}
          </li>
        ))}
      </ul>
    </Reveal>
  );
}

export default Rail;
