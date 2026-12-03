# Watchwise

A movie and TV gallery with a "Pick for me" recommender and a personal watch tracker.

**Live demo:** [watchwise-rho.vercel.app](https://watchwise-rho.vercel.app)

<p align="center"><a href="https://watchwise-rho.vercel.app"><img src="docs/screenshot.jpg" alt="Watchwise home page with a featured title carousel" width="900"></a></p>

## Features

- **Pick for me.** Choose up to 5 titles you liked, up to 2 moods, a type (movie, TV or either), a time limit and your streaming services. You get 10 picks, each with a one-line reason. Reject a pick, shuffle for new ones, or take a single surprise pick. The search lives in the URL, so you can share it. Rejecting three titles in the same genre hides that genre for the session.
- **My shelf.** Keep titles as Want, Watching or Watched, with a 1-5 star rating and a watched date. For series, "Next episode" tracks your season and episode and rolls over season boundaries. Titles you rate 4-5 stars can be added as seeds in one click, and watched titles are left out of results. Without an account the shelf is saved in your browser; signing in with Google moves it into your account and syncs it across devices.
- **Where to watch.** Every pick and detail page shows streaming providers for your region and a trailer.
- **Works without Firebase.** With no Firebase keys the app still runs and recommendations and the on-device shelf work. Only sign-in is hidden.

## Tech stack

React 18, Create React App 5, React Router 6 (hash routing), TMDB API, Firebase Auth (Google) and Cloud Firestore, Jest and Testing Library.

## How ranking works

1. Candidates come from TMDB recommendations for each seed (similar titles when a seed has few), topped up with a mood-based discover query if fewer than 15 remain.
2. Titles below 6.3 rating or with too few votes (200 movies, 100 TV), plus seeds, watched or dismissed titles and genres blocked by the chosen moods, are dropped.
3. Score = 3 x the summed weight of the seeds that recommended it + 1.5 x mood-genre matches (max 2) + rating / 2. A 5-star shelf seed weighs 1.0 and a 4-star seed 0.6.
4. The top candidates are then checked for providers and runtime to apply your filters, and the first 10 that pass are shown.

## Setup

1. Copy the env template: `cp .env.example .env`
2. Generate a [TMDB API key](https://www.themoviedb.org/settings/api) and set `REACT_APP_API_KEY`.
3. Optional, for sign-in and the shelf: create a Firebase project, enable Google sign-in, and make sure `localhost` (plus any domain you host on) is in the authorized domains. Copy the web app config into `REACT_APP_FIREBASE_API_KEY`, `REACT_APP_FIREBASE_AUTH_DOMAIN`, `REACT_APP_FIREBASE_PROJECT_ID` and `REACT_APP_FIREBASE_APP_ID`.
4. Optional: create a Firestore database and deploy the rules, which restrict each user to their own data: `npx firebase-tools deploy --only firestore:rules`
5. Install and run: `npm install && npm start`

Run the tests with `npm test`.

## Build

`npm run build` writes a static site to `build/` that can be hosted anywhere.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data is provided by JustWatch.
