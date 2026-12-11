# Spanish for Travel

A mobile-first, private Spanish speaking practice app. Brief English explanations lead into Spanish listening, recall and conversation. No spelling exercises or writing grades.

## First release

- Full restaurant visit, catching up with developer colleagues in Argentina, hotel and directions scenarios using a shared lesson format.
- Restaurant stages cover arrival, seating, waiter greetings/drinks, menu explanations, food ordering, more bread/water, the bill, payment and goodbye. Choose the full visit or one stage and a table for one to six people. A fictional practice menu supports asking what a dish is or what it contains.
- Catch-up stages cover greetings, family, work, your own news, and weekend plans/goodbye, with gradual exposure to familiar Argentine expressions. Colleague and project details are fictional.
- Live speech-to-speech practice, with learn/practice and conversation modes. Learn explains new language in English and teaches complete positive and negative replies separately, waiting for a spoken attempt between exercises.
- Hands-free or tap-to-speak controls for noisy places, plus input noise filtering.
- Requests for slower speech, repetition and English clarification.
- Optional phrase references and conversation text.
- Session reviews and situation-specific context for the next lesson.
- Personal password sign-in, persistent progress and JSON export.
- A phone home-screen manifest. Live practice requires an internet connection; offline lessons are not included.

This is a single-user application, not a public service or multi-user product. Source visibility does not grant access to the app's private APIs.

## Local development

Use Node **22.24.0** (or a compatible Node 22 version at least 22.16). There are no third-party runtime dependencies. The built-in SQLite module currently emits an experimental warning on Node 22.

1. Copy `.env.example` to `.env`.
2. Set `APP_PASSWORD` to a unique password with at least 12 characters.
3. Set `COOKIE_SECRET` to a random secret of at least 32 characters.
4. Set `OPENAI_API_KEY` to an API project key with access to the chosen models. Without a key, the interface and phrase references work but starting voice is disabled.
5. Run `npm ci --ignore-scripts`, `npm run check`, `npm test`, then `npm start`.
6. Open `http://localhost:3000` and sign in. Allow microphone access when starting a lesson.

Do not commit `.env`, API keys, database files or learner transcripts.

## Render deployment

The repository includes a `render.yaml` Blueprint for one web service and a 1 GB persistent disk. This requires paid compute; review Render's current service and disk estimate before creating it.

1. Connect this GitHub repository in the intended Render workspace.
2. Create a Blueprint using the repository's `render.yaml` on `main`.
3. Enter `APP_PASSWORD` and `OPENAI_API_KEY` directly in Render's secret settings. Do not paste credentials into issues, chat or GitHub files. Render generates `COOKIE_SECRET`.
4. Render supplies `RENDER_EXTERNAL_URL`, which is used for same-origin checks. For a custom domain, set `APP_ORIGIN` to its exact HTTPS origin without a trailing slash.
5. Confirm `DATABASE_PATH=/var/data/spanish.sqlite` and a persistent disk mounted at `/var/data`.
6. Wait for the build, checks and `/healthz` probe to pass. Use the assigned HTTPS URL.
7. Run a real phone microphone and speaker test before considering the voice experience verified.

Automatic deployments wait for GitHub checks when the repository is connected through Render's GitHub integration. A service created from only a public repository URL may require manual deploys. Build-time checks also run on Render.

## Voice and review configuration

The initial adapter uses OpenAI Realtime's documented WebRTC call interface. `VOICE_MODEL` defaults to `gpt-realtime-2.1`; `REVIEW_MODEL` defaults to `gpt-4.1-mini`. Model access and live behavior must be verified with the actual API project. The long-lived key stays on the server. Browser audio travels through WebRTC to OpenAI.

The general OpenAI voice guide also recommends GPT-Live for new applications. This initial Realtime implementation uses its documented session configuration, transcript events and server hangup controls. It is an implementation choice for the first release, not a claim that the two APIs have interchangeable events or identical behavior to ChatGPT Voice.

Learn mode disables automatic voice responses. Its opening uses separate teaching and recall turns for contrasting replies; help repeats the current exercise. Hands-free capture stays available and detects completed speech after 1.2 seconds of quiet. A submitted speech turn can continue using its audio if the separate transcript has not arrived after 1.5 seconds. Silence without speech never advances the lesson. Tap-to-speak still mutes capture between explicit answers. A recorded attempt does not prove correctness or mastery. Spoken model compliance and phone audio require live acceptance testing.

An AI review is an estimate based on the transcript, not pronunciation grading or proof of mastery. Repeated or assisted answers must not be presented as independent recall. If review generation fails, a factual session record is saved without invented skill judgments.

## Usage and privacy

- A single active session is allowed. Default limit: 12 session starts per UTC day, configurable using `MAX_DAILY_SESSIONS` (1–50).
- Session cutoff is the selected time plus a two-minute grace period, capped at 20 minutes. The server schedules a provider hangup; application restarts also terminate previously active calls. A service outage may prevent immediate hangup, so configure provider-side project limits as well.
- Practice stops when the page goes into the background. Keep the screen open; audio is not designed for background use or phone lock.
- In noisy places, choose **Tap to speak** before starting. Tap once to open the microphone for your answer and again when finished. Between answers, the transmitted microphone track is muted and automatic turn detection is disabled. Background sound during an answer can still be heard, so a quieter setting or suitable headset can help. This mode does not promise to remove all background voices.
- Daily limits and time limits control usage; they are **not** a dollar-denominated spending guarantee. OpenAI bills API use separately from hosting.
- The app stores session metadata and short reviews on its persistent disk. Raw audio and full transcripts are not stored by the app; transcripts are sent to OpenAI for review with `store: false`. Provider retention remains governed by the API account's policies.
- History is retained until the operator removes it; this first release has no in-app deletion control. The UI loads recent sessions, while export includes all stored non-failed sessions.
- Use a device passcode and a unique app password. Sign-in cookies last seven days. To revoke all existing sign-ins, rotate `COOKIE_SECRET` in Render. Changing `APP_PASSWORD` alone does not invalidate existing cookies.
- Keep the persistent disk; removing it removes progress. Export progress regularly. For a complete restore, take a consistent SQLite backup from the Render shell using SQLite's backup facility, rather than copying a live WAL database file alone. Review Render disk-snapshot availability and retention before relying on it as your only backup.

## Phone acceptance check

On the intended phone and on the installed home-screen version:

1. Sign in, choose restaurants, and start a lesson.
2. Confirm both microphone input and tutor output work; use the visible audio playback control if autoplay is blocked.
3. Ask for slower speech, repetition and English help. Confirm the tutor retries in Spanish and waits for a reply.
4. Try interruption and mute/unmute. End and confirm the microphone indicator goes off.
5. Reopen the app and confirm the review and next-practice suggestion remain.
6. Test a network interruption and backgrounding. Confirm there is a clear end/retry path.

Automated tests use mocked provider responses. They do not verify actual model access, voice quality, API billing or phone WebRTC compatibility.

## Operations

`GET /healthz` checks the running service and database, not OpenAI access. The server binds to Render's `PORT`. Preserve the disk and secrets when rolling back an application deploy. Do not restore an older database snapshot as an incidental code rollback. One instance only: this SQLite deployment is intentionally not horizontally scaled.

Scenario content lives in `lib/scenarios.mjs`. Add goals, phrases, likely questions and variations there, keeping shared tutoring rules in `lessonInstructions`. AI-generated custom scenarios, spaced review scheduling, destination personalization and offline travel mode are future work.

Detailed restaurant and catch-up content lives in `lib/restaurant.mjs` and `lib/catching-up.mjs`. Sessions record their chosen stage. A non-destructive startup migration marks older sessions `general`, preserving their reviews without implying a full visit was practiced. Saved reviews inform future practice; there is no per-word mastery algorithm or automatic stage-promotion system yet.
