import { Link } from "react-router-dom";
import { FiArrowRight } from "react-icons/fi";
import Pop from "./latest";
import Rail from "./Rail";
import { discover, getPopular, getTrending } from "../api/tmdb";
import { MOODS } from "../recommend/moods";
import { useAsync } from "../hooks/useAsync";
import { Reveal } from "../hooks/useReveal";
import PersonalRails from "../home/PersonalRails";

const topRated = () =>
  discover("movie", { sort_by: "vote_average.desc", "vote_count.gte": 5000 });

function Home() {
  const trending = useAsync(getTrending);
  const movies = useAsync(() => getPopular("movie"));
  const series = useAsync(() => getPopular("tv"));
  const best = useAsync(topRated);

  return (
    <>
      <Pop />
      <div className="container home">
        <Rail index="01" eyebrow="Today" title="Trending now" items={trending.data} showType />
        <PersonalRails />

        <Reveal as="section" className="promo">
          <div className="promo-copy">
            <p className="eyebrow"><span className="eyebrow-index">02</span>Can't decide?</p>
            <h2>
              Tell us what you loved.
              <br />
              We'll pick <span className="highlight">tonight's watch.</span>
            </h2>
            <p>
              Add a few favourites, choose a mood, and filter by your services and the time you
              have. Watchwise does the scrolling for you.
            </p>
            <Link to="/recommend" className="btn btn-primary btn-lg">
              Pick for me <FiArrowRight aria-hidden="true" />
            </Link>
          </div>
          <ul className="promo-moods" aria-label="Moods you can pick">
            {MOODS.map((m) => (
              <li key={m.id}>{m.label}</li>
            ))}
          </ul>
        </Reveal>

        <Rail index="03" eyebrow="In cinemas and streaming" title="Popular films" items={movies.data} seeAll="/movie" />
        <Rail index="04" eyebrow="Series" title="Shows to binge" items={series.data} seeAll="/tv" />
        <Rail index="05" eyebrow="All time" title="Highest rated films" items={best.data} />
      </div>
    </>
  );
}

export default Home;
