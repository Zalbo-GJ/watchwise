// Mood table: genre IDs to boost / block per media type (movie and TV IDs differ).
export const MOODS = [
  {
    id: "laugh",
    label: "Laugh",
    movie: { boost: [35], block: [27, 10752] },
    tv: { boost: [35], block: [10768] },
  },
  {
    id: "feelgood",
    label: "Feel-good",
    movie: { boost: [35, 10751, 10749, 16], block: [27, 10752, 53] },
    tv: { boost: [35, 10751, 16], block: [80, 10768] },
  },
  {
    id: "edge",
    label: "Edge of seat",
    movie: { boost: [53, 28, 80], block: [10751, 16] },
    tv: { boost: [80, 10759, 9648], block: [10762, 10751] },
  },
  {
    id: "mindbending",
    label: "Mind-bending",
    movie: { boost: [878, 9648], block: [10751] },
    tv: { boost: [10765, 9648], block: [10762] },
  },
  {
    id: "scary",
    label: "Scary",
    movie: { boost: [27], block: [10751, 35, 16] },
    tv: { boost: [9648], block: [10762, 10751, 35], keyword: "horror" },
  },
  {
    id: "cry",
    label: "Cry",
    movie: { boost: [18, 10749], block: [35, 27] },
    tv: { boost: [18], block: [35] },
  },
  {
    id: "epic",
    label: "Epic",
    movie: { boost: [12, 14, 36, 10752], block: [35] },
    tv: { boost: [10759, 10765, 10768], block: [35] },
  },
  {
    id: "romance",
    label: "Romance",
    movie: { boost: [10749], block: [27, 10752] },
    tv: { boost: [18], block: [80], keyword: "romance" },
  },
];

const uniq = (a) => [...new Set(a)];

export function mergeMoods(moodIds, mediaType) {
  const entries = moodIds
    .map((id) => MOODS.find((m) => m.id === id))
    .filter(Boolean)
    .map((m) => m[mediaType]);
  if (entries.length === 0) return { boost: [], block: [], keywords: [] };
  const boost = uniq(entries.flatMap((e) => e.boost));
  const block = entries
    .map((e) => e.block)
    .reduce((acc, b) => acc.filter((g) => b.includes(g)));
  const keywords = uniq(entries.map((e) => e.keyword).filter(Boolean));
  return { boost, block: uniq(block), keywords };
}
