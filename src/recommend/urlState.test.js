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
