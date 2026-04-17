import Browse from "./Browse";

function Movies() {
  return (
    <Browse
      mediaType="movie"
      heading="Movies"
      blurb="The films everyone is watching this week, ranked by TMDB popularity."
    />
  );
}

export default Movies;
