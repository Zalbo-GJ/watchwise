# Watchwise Autotrack (Chrome extension)

A Manifest V3 extension that notices what you watch (Netflix, plus other sites
you switch on) and queues it for your Watchwise shelf. This folder is built up
task by task.

## Load unpacked

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this `extension/` folder.

After editing files, press the reload icon on the extension's card.

## Tests

```
cd extension
npm test
```

Uses Node's built-in test runner (Node 20+), no dependencies.

## Files

- `parse.js`: title parser (`globalThis.Watchwise.parseCandidates`), a classic
  script shared with content scripts.
- `manifest.json`: MV3 manifest. Static access to Netflix and
  `http://localhost:3010/*`; every other site is an optional permission.
- `popup.html/js/css`, `sites.js`: toolbar popup and the per-site switch (`sites.js` is
  the pure grant/revoke planning, tested in `sites.test.js`).
- `background.js`, `readers/*`, `bridge.js`: see their own tasks. Netflix pages load
  `parse.js`, `readers/netflix-dom.js`, `readers/video.js`, `readers/netflix.js` and
  `prompt.js` (+ `prompt.css`) from the static manifest; the card is used when only the
  media session names the title.
- `readers/general.js`, `prompt.js`, `prompt.css`: the general-site reader and the
  in-page "Mark as watched?" card. Not in the static manifest; they are registered
  per site with `chrome.scripting.registerContentScripts`. Order matters:
  top frame `js: ["parse.js", "readers/general.js", "prompt.js"]` with
  `css: ["prompt.css"]`, and all frames `js: ["readers/video.js"]`.
- `manual.js`: pure logic for logging by hand (form prefill, validation, site naming,
  shortcut and right-click choices), tested in `manual.test.js`. `background.test.js`
  drives the service worker against a fake `chrome.*`.
- `fixtures/general.html`: manual test page (see checks below).
- `icons/`: placeholder violet squares.

## Logging by hand

Three ways to log something the extension didn't catch (or caught without a season):

- **Popup**: "Log now" on the Now watching card logs what's playing; "Not right?" or
  "＋ Log something else" opens the form (Title, Episode/Film, Season and Episode). It is
  filled in from what the tab is playing; with nothing detected, from the tab title. Log
  queues it as confirmed (`source: "manual"`), so the app saves it on a sure match and puts
  anything unsure in the Shelf inbox. The 12-hour dedupe still applies.
- **Alt+Shift+W**: if the tab already knows the full title (an episode with a season, or a
  film) on Netflix or a switched-on site, the "Mark … as watched?" card appears right away.
  Otherwise the popup form opens. Change the key at `chrome://extensions/shortcuts`.
  Opening the popup from the shortcut needs Chrome 127+.
- **Right-click > Log to Watchwise** (page, selected text, video or link): opens the form
  filled with the selected text, or the detected show, or the parsed tab title. If Chrome
  can't open the toolbar popup, the form opens in a small window instead.

## Title search in the popup

The Title box searches TMDB through the open Watchwise tab (popup → worker → `bridge.js` →
app; the extension holds no TMDB key). It searches after 2 letters and a 300 ms pause and
shows up to 6 results (poster, title, year, `Series`/`Film`); only the newest search's
answer is used. Picking a series turns Season and Episode into lists of its aired seasons
and episodes (`Episode 6 · Red Handed`); picking a film hides them. Log then sends the
TMDB id and type (`tmdbId`, `mediaType`), so the app saves straight to that title. Editing
the title drops the pick and the form works as free text again. With no Watchwise tab:
"Open Watchwise to search" and a button; no answer within 5 s: "Watchwise didn't answer". Watchwise open but not answering (e.g. after reloading the extension): "Reload the Watchwise tab".
Posters load from `https://image.tmdb.org` (no custom CSP in the manifest, so nothing to
add). The pure parts (`latestOnly`, `pickDefault`, `episodeOptions`, `seasonOptions`,
`searchView`, `posterUrl`) are in `manual.js`.

## Netflix season

Netflix sometimes shows only "E6 · Episode name". The extension remembers the last season
per show (`chrome.storage.local` key `seasonMemory`): any Netflix "S2:E5" read, and any
Netflix episode logged by hand with a season, sets it. A season-less episode then takes the
remembered season (the next one when it's E1 after a later episode), is marked
`seasonFrom: "memory"`, and auto-saves like any Netflix episode. With no memory it waits:
the popup shows the show and episode with an empty Season field and the hint "Set the
season once — later episodes fill it in".

## Checks to do in real Chrome

- [ ] The extension loads from `chrome://extensions` with no errors on its card.
- [ ] The toolbar shows the violet placeholder icon, and clicking it opens an
      (empty) popup.
- [ ] Netflix: play an episode, open the service worker console (`chrome://extensions`
      > Inspect views) and see a `clues` message with the right show, season and episode.
      Play a film and check it arrives as a movie. If nothing arrives, the `SELECTORS`
      object at the top of `readers/netflix.js` is the first place to fix (Netflix changes
      its player markup now and then).
- [ ] Netflix, binge two episodes without touching the mouse: let episode 1 autoplay into
      episode 2. The worker console shows a `clues` message with `parsed: null` when the
      URL changes, then the new episode once its title is read; episode 2 is queued as
      itself, not as episode 1 again.
- [ ] Netflix, when the title bar shows only "E6 · Episode name" (no season) and the show
      has no remembered season: the worker console shows a `clues` message with
      `season: null`, the episode number and `episodeTitle`, and the popup reads
      "E6 · Episode name". Nothing is queued or asked at 85% (the app can't take an episode
      without a season yet); see "Netflix season" below for how it gets one.
- [ ] Netflix, when the title overlay can't be read but the media session names the title:
      the "Mark … as watched?" card appears (Netflix pages now load `prompt.js`/`prompt.css`).
- [ ] General site, films: a page titled just "Some Video" with no `og:type` queues nothing
      and shows no card, even if the player names itself to the browser (YouTube, music
      players). The same page with
      `<meta property="og:type" content="video.movie">`, or a title like "Heat (1995)", asks
      "Mark Heat as watched?". A title like "Show Episode 5" (no season) never asks.
- [ ] Dedupe: after an item has synced (it shows under "Recently synced"), watching the same
      episode again within 12 h neither asks nor queues it again.
- [ ] Any other site: serve `fixtures/` with a local mp4 of 3+ minutes saved as
      `fixtures/sample.mp4` (`cd extension/fixtures && python3 -m http.server 8000`),
      open `http://localhost:8000/general.html`, and switch the site on from the popup.
      Play past 85%: a "Mark Breaking Bad S2·E3 as watched?" card appears bottom-right.
      Yes puts the item in the popup queue; No (or Esc) queues nothing and does not ask
      again for that episode; ignoring it hides the card after 30 s and queues nothing.
      Click the fixture's Fullscreen button (the player container goes fullscreen) while the card
      is up or before it appears: the card shows inside fullscreen. With a bare `<video>` in
      native fullscreen it cannot render there and appears when you exit fullscreen.
- [ ] Popup, "Track this site": on a normal site the popup shows the switch. Turn it on:
      Chrome asks for access to the site (and any video-player domains, which the popup
      names), the switch stays on, the page needs no reload for the reader to start, and
      `chrome://extensions` > Details > Site access lists the new sites. Close and reopen
      the popup (and restart Chrome): the switch is still on and tracking still works.
- [ ] Turn the switch off: the site access entries disappear from `chrome://extensions`,
      and the reader stops on the next page load. If another switched-on site shares the
      same player domain, that domain stays granted and its tracking still works.
- [ ] Deny the permission prompt: the switch returns to off with a short message.
- [ ] Netflix tab: no switch, "Netflix is tracked automatically". A `chrome://` page, the
      Chrome Web Store and `http://localhost:3010`: "Can't track this page".
- [ ] Queue: queued items show with Remove (removes it); "Open Watchwise" opens
      `http://localhost:3010/#/shelf`; "Recently synced" lists the last 5.

- [ ] Popup form on Netflix while an "S2:E3" episode plays: Title, Episode, Season 2 and
      Episode 3 are filled in. Log: "Logged. It will save when Watchwise is open." and the
      item is in the queue. Log again: "Already logged in the last 12 hours".
- [ ] Popup form on a `chrome://` page and the Chrome Web Store: Title is empty; type a film
      and Log; the queued item has `site: "manual"` (worker console, or the app's inbox).
      Choosing Film hides Season and Episode; Tab and Space/arrow keys work through the form.
- [ ] Popup form on a normal site that isn't switched on, titled e.g. "Breaking Bad S01E02":
      Title "Breaking Bad", Season 1, Episode 2 are prefilled.
- [ ] Alt+Shift+W on Netflix mid-episode (well before 85%): the "Mark … as watched?" card
      appears. On a season-less Netflix episode, or a site that isn't switched on: the popup
      form opens (Chrome 127+). `chrome://extensions/shortcuts` lists the shortcut.
- [ ] Right-click a page, a selection ("Heat") and a video: "Log to Watchwise" is in the
      menu, and the form opens with the selection / detected show / tab title. Reopening the
      popup on another tab, or after 2 minutes, doesn't reuse that text.
- [ ] Netflix season: watch (or open) an "S2:E5" episode of a show, then one that shows only
      "E6 · name": the popup shows Season 2 with "Season 2, remembered for …" and Change
      (Change focuses the Season field), the worker console shows `seasonFrom: "memory"` on
      the queued item at 85%, and it saves. An E1 after E10 is taken as the next season.
- [ ] Netflix season, new show with only "E3 · name": the popup has an empty Season field
      and "Set the season once — later episodes fill it in". Enter 1 and Log; the next
      episode of that show fills Season 1 by itself.

- [ ] Popup "Now watching" card: while an episode plays it shows the title, `S3 · E6` (or
      `E6 · Red Handed`), the site, "Tracking", a bar with a tick labelled "logs at 85%",
      and "Log now" + "Not right?". The form is closed ("＋ Log something else") and the
      whole popup fits without scrolling (under 600px). Season-less shows say "Needs the
      season" with "Set season", which opens the form with Season focused. Once logged the
      pill says "Logged ✓" with "Undo", then "Saved ✓" (no buttons) once synced.
- [ ] Nothing playing (e.g. a `chrome://` page): no Now watching card; the form is open with
      the cursor in Title and its toggle reads "Log what I'm watching".
- [ ] Right-click > Log to Watchwise, or "Wrong?" on the page's toast, while something is
      detected: the popup opens with the form open and Title focused (Set season: Season).
- [ ] Log now: on Netflix while an episode plays, click "Log now": the pill turns to
      "Logged ✓", the badge to green `✓`, and "1 waiting to sync" appears. Clicking it again
      on the same episode isn't possible (Undo is shown instead).
- [ ] Undo: click "Undo" on the card (or next to "Logged ✓" under the form after Log): the
      item leaves the queue, the sync strip goes when the queue is empty, the card is back
      to "Tracking", and the episode is not auto-logged at 85%. Undo after the item synced
      says "Already saved — undo it in Watchwise"; after it was removed, "Already removed".
      Logging a different title while X plays and undoing it leaves X to auto-log at 85%.
- [ ] Not right?: opens the form with Title focused and selected. Log a different title:
      it is queued and the detected one is not saved at 85%.
- [ ] Sync strip: only shown with something queued ("N waiting to sync" + "Open
      Watchwise"); "Review items" lists them with Remove. Remove on the item the card shows as
      logged turns the card back to "Tracking" (no stale Undo). "Recent · Settings" (closed on
      open) holds Recently synced, "Show notes on the page" and This site.
- [ ] Disclosures: Tab to "＋ Log something else", "Review items" and "Recent · Settings";
      Enter/Space toggle them and screen readers announce expanded/collapsed. With reduced
      motion on in the OS they open without animation.
- [ ] Badge: tracking shows blue `NN%` that climbs; a season-less episode shows amber `?`;
      logged shows green `✓` (hover: "Logged … — saves when Watchwise is open"), and
      "Saved to Watchwise" once synced; a tab with nothing playing has no badge text.
- [ ] Toast, recognised: on Netflix, starting an episode shows "▶ Watchwise is tracking —
      Show · S3 E6" bottom-right for about 4 s with "Wrong?". Hovering pauses it, `×` closes
      it, Esc closes it only when focus is inside it, and it never steals focus. With
      reduced motion on in the OS it appears without animation.
- [ ] Toast, logged: at 85% (or Alt+Shift+W) a "✓ Logged — Show · S3 E6" toast appears.
- [ ] Toast without a season: "Watchwise sees Show · E6 — " with "Set season"; the button
      opens the log form (Chrome 127+). "Wrong?" on the tracking toast opens the form too.
- [ ] Toast in fullscreen: go fullscreen on Netflix and on a switched-on site; the toast is
      still visible above the player controls.
- [ ] Set season while fullscreen: on a season-less Netflix episode in fullscreen, click
      "Set season" on the toast. The form opens (Chrome may leave fullscreen) with the
      Season field focused and selected; logging S/E turns the badge green `✓`, and the
      episode isn't logged a second time at 85%.
- [ ] Set season / Wrong?: the form opens with the Season field focused (Set season).
      After "Wrong?" and logging a different episode, the wrong one isn't saved at 85%.
- [ ] Toasts off: switch off "Show notes on the page" (under "Recent · Settings") in the popup, start another episode:
      no toast, but the badge still updates. Switch it on again and toasts return.
- [ ] Autoplay: let Netflix roll into the next episode; the badge resets to the new episode
      and it gets its own "tracking" toast (once, not repeated every few seconds).
- [ ] No toast while the "Mark … as watched?" card is on screen; the card replaces a toast.

- [ ] Popup search, Watchwise open (`npm start`, any page of `http://localhost:3010/`, signed
      in or not): type "br" in Title; after a short pause up to 6 results with posters,
      year and Series/Film appear. Type quickly ("bre", "brea", "breaking"): the list ends
      up matching the last text, never an earlier one.
- [ ] ↑/↓ move through the results (screen readers announce them as a list box), Enter
      picks without logging, Esc closes the list; clicking a result picks it too.
- [ ] Pick a series: Type switches to Episode, Season/Episode become lists with only aired
      seasons and episodes ("Episode 6 · Red Handed"); changing Season refills Episode.
      Pick a film: Season/Episode disappear. Log, then check the app saved it to exactly
      that title (no "Is this the right show?").
- [ ] After picking, edit the Title: the "Picked" line goes, Season/Episode are number boxes
      again (keeping the chosen numbers) and logging works as free text.
- [ ] On Netflix while an episode plays: the detected show is searched on open and its exact
      match is pre-picked, with the detected (or remembered) season and episode selected.
- [ ] Close every Watchwise tab: typing shows "Open Watchwise to search" with an
      "Open Watchwise" button that opens the app; typing a title by hand still logs.
- [ ] Watchwise tab frozen or very slow (e.g. paused in DevTools): after 5 s the popup says
      "Watchwise didn't answer". While a search runs the note says "Searching…"; one with no
      results says "No matches. Try the original title or fewer words."
- [ ] Search "the office" (two series share the name): nothing is picked for you and a pink
      note under Season/Episode says "Pick the right title above to choose its season and
      episode." Pick the 2005 one: Season starts on Season 1 and Episode lists its episodes.
- [ ] Toolbar icon: a violet rounded square with a white play mark, sharp at 16 px on light
      and dark toolbars.

## Checks for features added later (real Chrome)

- [ ] Background-tab sync: with items queued and no Watchwise tab open, an inactive tab opens
      `http://localhost:3010/#/shelf?sync=1`, the queue drains, and the tab closes by itself.
- [ ] Badge count: the toolbar badge shows the queue length in violet (`#7c3aed`) with the
      title "N waiting to sync", and clears when the queue is empty.
- [ ] Shortcut line: the popup shows the Alt+Shift+W shortcut hint.
- [ ] Quick rating on the card: after "Mark as watched?" / logging, the card offers 1-5 stars
      ("Rate N out of 5"), rating queues the rating, and the card closes by itself after 8 s.
- [ ] Add to watchlist (right-click): "Add to watchlist" on a TMDB/IMDb page queues the title
      and shows an "Added to your watchlist" notification.
- [ ] Up next: after logging an episode, the popup offers the next episode and one click logs it.
- [ ] This-week line: the popup shows "This week: N episodes · M movies · K-day streak"
      (Monday start), and nothing when there is no history.
- [ ] New-episode alerts: with Watchwise open once and a watched series whose episode aired
      today, a "New episode" notification ("Show S2 E6 is out") appears once; clicking it opens
      `http://localhost:3010/#/title/tv/<id>`. Switching off "New episode alerts" under
      "Recent · Settings" stops them.

## End-to-end check in real Chrome

Start the app (`npm start`, port 3010) and use a clean Chrome profile with the
extension loaded unpacked. Start signed out (guest shelf).

- [ ] General site: serve `fixtures/` (see above), switch the site on from the popup
      ("Recent · Settings" > This site), play `general.html` past 85% and answer Yes. Open `http://localhost:3010/#/shelf`:
      the Shelf inbox shows "Breaking Bad S2 · E3", the show is Watching at S2·E3, the
      popup queue is empty and the item is under "Recently synced".
- [ ] Fresh profile, extension loaded, nothing queued: open the Shelf. The "Added by the
      extension" panel shows "Nothing added yet." (the app counts the queue message as
      contact, since the early `hello` is usually missed).
- [ ] Unmatched item search: for an episode only shows are offered; for a film only films.
- [ ] Undo in the inbox: the entry is removed and the panel shows it as undone.
- [ ] Open two Watchwise tabs before syncing: the item is saved once.
- [ ] Signed in, Netflix: watch an episode to 85% (or finish it). It is saved without
      asking, or you get "Is this the right show?" for an ambiguous title.
- [ ] Reload the extension while a Watchwise tab is open and reload that tab: no errors
      in the page console and the queue still syncs.
