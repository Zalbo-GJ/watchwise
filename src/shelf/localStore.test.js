import * as guest from "./localStore";

beforeEach(() => {
  window.localStorage.clear();
  guest._reset();
});

test("removeEntry deletes the title, persists, and notifies subscribers", async () => {
  await guest.saveEntry({ mediaType: "tv", tmdbId: 7, title: "S", status: "want" });
  const cb = jest.fn();
  const off = guest.subscribe(cb);
  cb.mockClear();
  await guest.removeEntry("tv", 7);
  expect(guest.readEntries().has("tv_7")).toBe(false);
  expect(cb).toHaveBeenCalledTimes(1);
  expect(cb.mock.calls[0][0].entries.has("tv_7")).toBe(false);
  expect(JSON.parse(window.localStorage.getItem(guest.STORAGE_KEY)).titles).toEqual({});
  off();
});
