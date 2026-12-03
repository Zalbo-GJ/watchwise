<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
  <img src="docs/hero-light.svg" alt="Watchwise: Movie and TV gallery where &quot;Pick for me&quot; turns titles you liked into 10 picks, each with a reason." width="100%">
</picture>

<p align="center">
  <a href="https://watchwise-rho.vercel.app"><img src="https://img.shields.io/badge/▶_Open_live_demo-8b7cf6?style=for-the-badge" alt="Open live demo"></a>
  <a href="#-quick-start"><img src="https://img.shields.io/badge/Quick_start-30363d?style=for-the-badge" alt="Quick start"></a>
  <br>
  <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React"> <img src="https://img.shields.io/badge/Firebase-DD2C00?style=flat-square&logo=firebase&logoColor=white" alt="Firebase"> <img src="https://img.shields.io/badge/TMDB_API-01B4E4?style=flat-square&logo=themoviedatabase&logoColor=white" alt="TMDB API">
</p>

<table>
  <tr>
    <td width="50%" valign="top">🎬&nbsp; <b>Pick for me:</b> up to 5 seed titles, 2 moods, a time limit and your services give 10 picks with reasons</td>
    <td width="50%" valign="top">🔎&nbsp; Reject, shuffle or take one surprise pick; the search lives in the URL so you can share it</td>
  </tr>
  <tr>
    <td width="50%" valign="top">⭐&nbsp; <b>My shelf:</b> Want, Watching or Watched, star ratings and a next-episode tracker</td>
    <td width="50%" valign="top">🔐&nbsp; Google sign-in syncs the shelf across devices; it also works without an account</td>
  </tr>
  <tr>
    <td width="50%" valign="top">📺&nbsp; Where to watch for your region plus a trailer on every title</td>
    <td width="50%" valign="top">🔐&nbsp; Runs without Firebase keys; only sign-in is hidden</td>
  </tr>
</table>

<h3 align="center">📸 Screens</h3>

<table>
  <tr>
    <td width="50%" align="center" valign="top"><a href="docs/screens/01-home.jpg"><img src="docs/screens/01-home.jpg" alt="Home: Trending titles in a full-bleed carousel"></a><br><b>Home</b><br><sub>Trending titles in a full-bleed carousel</sub></td>
    <td width="50%" align="center" valign="top"><a href="docs/screens/02-pick-for-me.jpg"><img src="docs/screens/02-pick-for-me.jpg" alt="Pick for me: Seed titles you liked and pick a mood"></a><br><b>Pick for me</b><br><sub>Seed titles you liked and pick a mood</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><a href="docs/screens/03-your-picks.jpg"><img src="docs/screens/03-your-picks.jpg" alt="Your picks: 10 picks, each with the reason it was chosen"></a><br><b>Your picks</b><br><sub>10 picks, each with the reason it was chosen</sub></td>
    <td width="50%" align="center" valign="top"><a href="docs/screens/04-title-page.jpg"><img src="docs/screens/04-title-page.jpg" alt="Title page: Where to watch, trailer and your shelf"></a><br><b>Title page</b><br><sub>Where to watch, trailer and your shelf</sub></td>
  </tr>
</table>

<a id="-quick-start"></a>

<details>
<summary><b>🚀 Quick start</b></summary>

```bash
cp .env.example .env   # set REACT_APP_API_KEY (TMDB)
npm install && npm start
```

Optional: add the `REACT_APP_FIREBASE_*` values for Google sign-in and a synced shelf. Run tests with `npm test`.

</details>

<details>
<summary><b>🧰 Tech stack</b></summary>

| Layer | Tools |
| --- | --- |
| UI | React 18, React Router 6 (hash routing) |
| Data | TMDB API, JustWatch provider data |
| Accounts | Firebase Auth (Google), Cloud Firestore |
| Tests | Jest, Testing Library |
| Hosting | Vercel |

</details>

<details>
<summary><b>📊 How ranking works</b></summary>

```mermaid
flowchart LR
  S[Seeds + moods] --> C[TMDB recommendations]
  C --> F[Filter: rating, votes,<br/>watched, blocked genres]
  F --> R[Score + rank]
  R --> P[Providers + runtime check]
  P --> O[10 picks with reasons]
```

1. Candidates come from TMDB recommendations for each seed, topped up with a mood-based discover query if fewer than 15 remain.
2. Titles under a 6.3 rating or with too few votes, plus seeds, watched or dismissed titles and blocked genres, are dropped.
3. Score = 3 × seed weight + 1.5 × mood-genre matches (max 2) + rating / 2. A 5-star seed weighs 1.0, a 4-star seed 0.6.
4. The top candidates are checked for providers and runtime, and the first 10 that pass are shown.

</details>

<sub>This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data is provided by JustWatch.</sub>

<p align="right"><sub>Made by <a href="https://github.com/Zalbo-GJ">Zalbo</a> · more projects on my profile</sub></p>
