import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Swiper, SwiperSlide } from "swiper/react";
import { Autoplay, A11y, EffectFade } from "swiper";
import "swiper/css";
import "swiper/css/effect-fade";
import { AiFillStar } from "react-icons/ai";
import { FiInfo, FiZap } from "react-icons/fi";
import { getUpcoming, img } from "../api/tmdb";

const DELAY = 7000;
const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad = (n) => String(n).padStart(2, "0");

function Pop() {
  const [movies, setMovies] = useState(null);
  const [swiper, setSwiper] = useState(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getUpcoming()
      .then((r) => !cancelled && setMovies(r.filter((m) => m.backdropPath).slice(0, 6)))
      .catch(() => !cancelled && setMovies([]));
    return () => {
      cancelled = true;
    };
  }, []);

  if (movies === null) return <section className="hero hero-skeleton shimmer" aria-hidden="true" />;
  if (!movies.length) return null;
  const still = reducedMotion();

  return (
    <section className="hero" aria-label="Coming soon" style={{ "--slide-ms": `${DELAY}ms` }}>
      <Swiper
        modules={[Autoplay, A11y, EffectFade]}
        effect="fade"
        fadeEffect={{ crossFade: true }}
        speed={900}
        autoplay={still ? false : { delay: DELAY, disableOnInteraction: false }}
        loop={movies.length > 1}
        slidesPerView={1}
        onSwiper={setSwiper}
        onSlideChange={(s) => setActive(s.realIndex)}
      >
        {movies.map((m, i) => (
          <SwiperSlide key={m.id}>
            <div className="hero-slide">
              <img
                className="hero-bg"
                src={img(m.backdropPath, "original")}
                alt=""
                loading={i === 0 ? "eager" : "lazy"}
              />
              <div className="container">
                <div className="hero-content">
                  <p className="eyebrow">Coming to theaters</p>
                  <h2 className="hero-title">{m.title}</h2>
                  <div className="hero-meta">
                    {m.voteAverage > 0 && (
                      <span className="rating">
                        <AiFillStar aria-hidden="true" />
                        {m.voteAverage.toFixed(1)}
                      </span>
                    )}
                    {m.year && <span>{m.year}</span>}
                    <span>Movie</span>
                  </div>
                  <p className="hero-overview">{m.overview}</p>
                  <div className="hero-actions">
                    <Link className="btn btn-primary btn-lg" to={`/title/movie/${m.id}`}>
                      <FiInfo aria-hidden="true" /> View details
                    </Link>
                    <Link className="btn btn-glass btn-lg" to="/recommend">
                      <FiZap aria-hidden="true" /> Pick for me
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </SwiperSlide>
        ))}
      </Swiper>

      {movies.length > 1 && (
        <div className="container hero-nav">
          <span className="hero-count" aria-hidden="true">
            <b>{pad(active + 1)}</b> / {pad(movies.length)}
          </span>
          <div className="hero-progress" role="tablist" aria-label="Choose slide">
            {movies.map((m, i) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={i === active}
                aria-label={`Show ${m.title}`}
                className={`hero-bar${i === active ? " is-active" : ""}${still ? " is-still" : ""}`}
                onClick={() => swiper && swiper.slideToLoop(i)}
              >
                <span key={i === active ? `on-${active}` : "off"} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default Pop;
