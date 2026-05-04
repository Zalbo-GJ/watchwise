import { encodeRecState, decodeRecState } from "./urlState";

const full = {
  seeds: [
    { mediaType: "movie", id: 603 },
    { mediaType: "tv", id: 1399 },
  ],
  moods: ["feelgood", "edge"],
  type: "either",
  time: "any",
  providers: [8, 9],
};

test("round-trips a full state", () => {
  expect(decodeRecState(encodeRecState(full))).toEqual(full);
});

test("encodes the documented example shape", () => {
  expect(encodeRecState(full)).toBe(
    "seeds=movie:603,tv:1399&mood=feelgood,edge&type=either&time=any&providers=8,9"
  );
});

test("omits seeds, mood and providers when empty", () => {
  const empty = {
    seeds: [],
    moods: [],
    type: "movie",
    time: "short",
    providers: [],
  };
  expect(encodeRecState(empty)).toBe("type=movie&time=short");
});

test("accepts a search string with or without a leading '?'", () => {
  const query = encodeRecState(full);
  expect(decodeRecState(`?${query}`)).toEqual(full);
  expect(decodeRecState(query)).toEqual(full);
});

test("sanitizes garbage", () => {
  expect(
    decodeRecState(
      "seeds=movie:abc,foo:1,tv:-3,movie:5,movie:5&mood=laugh,nope,cry,edge&type=x&time=y&providers=8,z"
    )
  ).toEqual({
    seeds: [{ mediaType: "movie", id: 5 }],
    moods: ["laugh", "cry"],
    type: "either",
    time: "any",
    providers: [8],
  });
});

test("caps seeds at 5", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `movie:${i + 1}`).join(",");
  expect(decodeRecState(`seeds=${nine}`).seeds).toHaveLength(5);
});

test("dedupes moods before keeping the first 2 known ones", () => {
  expect(decodeRecState("mood=laugh,laugh,cry,edge").moods).toEqual([
    "laugh",
    "cry",
  ]);
});

test("dedupes providers and keeps their order", () => {
  expect(decodeRecState("providers=9,8,9,8").providers).toEqual([9, 8]);
});

test("returns defaults for an empty search string", () => {
  expect(decodeRecState("")).toEqual({
    seeds: [],
    moods: [],
    type: "either",
    time: "any",
    providers: [],
  });
});
