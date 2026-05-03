import { MOODS } from "./moods";

const KNOWN_MOODS = new Set(MOODS.map((m) => m.id));
const TYPES = new Set(["movie", "tv", "either"]);
const TIMES = new Set(["any", "short"]);
const MAX_SEEDS = 5;
const MAX_MOODS = 2;

const isPositiveIntString = (s) => /^\d+$/.test(s) && Number(s) > 0;

const uniq = (a) => [...new Set(a)];

// Values here are our own tokens (media types, digits, mood ids), so only
// the separators need to stay readable. Commas and colons stay literal.
const encodeValue = (v) =>
  encodeURIComponent(v).replace(/%2C/g, ",").replace(/%3A/g, ":");

export function encodeRecState(state) {
  const parts = [];
  if (state.seeds.length > 0) {
    parts.push(
      `seeds=${state.seeds
        .map((s) => encodeValue(`${s.mediaType}:${s.id}`))
        .join(",")}`
    );
  }
  if (state.moods.length > 0) {
    parts.push(`mood=${state.moods.map(encodeValue).join(",")}`);
  }
  parts.push(`type=${encodeValue(state.type)}`);
  parts.push(`time=${encodeValue(state.time)}`);
  if (state.providers.length > 0) {
    parts.push(`providers=${state.providers.map(String).join(",")}`);
  }
  return parts.join("&");
}

export function decodeRecState(search) {
  const params = new URLSearchParams(search);
  const splitList = (key) =>
    (params.get(key) ?? "").split(",").filter(Boolean);

  const seeds = splitList("seeds")
    .flatMap((token) => {
      const [mediaType, id] = token.split(":");
      if (
        (mediaType !== "movie" && mediaType !== "tv") ||
        !isPositiveIntString(id ?? "")
      ) {
        return [];
      }
      return [{ mediaType, id: Number(id) }];
    })
    .filter(
      (seed, i, all) =>
        all.findIndex(
          (s) => s.mediaType === seed.mediaType && s.id === seed.id
        ) === i
    )
    .slice(0, MAX_SEEDS);

  const moods = uniq(splitList("mood"))
    .filter((id) => KNOWN_MOODS.has(id))
    .slice(0, MAX_MOODS);

  const providers = uniq(
    splitList("providers").filter(isPositiveIntString).map(Number)
  );

  const type = params.get("type");
  const time = params.get("time");

  return {
    seeds,
    moods,
    type: TYPES.has(type) ? type : "either",
    time: TIMES.has(time) ? time : "any",
    providers,
  };
}
