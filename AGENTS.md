# Instructions for AI coding agents (Codex and others)

Read this whole file before you change anything. Then read `README.md` and `docs/PLAN.md`.

## What RecordMee is

A Windows desktop app (Electron 45) for a college engineering student. During Zoom/Meet/Teams calls and interview practice, it listens (mic = "me", speaker audio = "them"), and when she taps Right Ctrl or a small on-screen "AI" button, it shows what to say as see-through teleprompter captions on top of the call. It also coaches her (filler words, conciseness) and gives an after-call report.

The user is not a software engineer. Everything the user sees must be in plain, simple English with short sentences.

## How the code is laid out

| Folder / file | What it does | Can you change it? |
|---|---|---|
| `src/renderer/panel.html`, `panel.js`, `theme.css` | The main window: sidebar, Home, Live call, Practice arena, My facts, My voice, Library, Notes and files, Settings, Last report | **Yes. This is your area.** |
| `src/renderer/guide.js` | The first-run setup guide (a dialog) | Yes |
| `src/renderer/overlay.html`, `overlay.js`, `overlay.css` | The see-through captions over the call, the round AI button, coach nudges | Yes, carefully (see rules) |
| `src/renderer/follow.js` | Voice-following scroll logic for the captions | No, unless asked |
| `src/renderer/capture.js` | Mic and speaker audio capture | No |
| `src/main/*` | Electron main process: speech-to-text, AI providers, library search, settings, keys | **No.** Ask first |
| `src/main/preload.js` | The only bridge between windows and the main process (`window.rm`) | Do not add or rename anything without asking |
| `test/` | Node tests (`npm test`) | Add tests if you add logic |
| `.github/workflows/release.yml` | Builds the Windows installer when the version in `package.json` changes | No |

## Rules

1. **Keep every element `id` in the HTML.** `panel.js`, `guide.js` and `overlay.js` look elements up by id. If you rename or remove an id, features break silently. You may move elements, wrap them, restyle them and add new ones.
2. **Don't change `src/main/` or `preload.js`.** The windows only talk to the app through `window.rm` (see `src/main/preload.js` for the full list). Use only what is already there.
3. **No outside resources.** The pages have a strict Content Security Policy: no CDNs, no web fonts, no remote images. Use system fonts and inline SVG.
4. **Look and feel.** Calm and human-made, like Wispr Flow and Granola, in purple, sky blue, light blue and white. Follow the "0.5.7 look" block at the end of `src/renderer/theme.css`: serif headings at normal weight, hairline borders and tiny shadows, one purple accent for main buttons, colored icon tiles only in the sidebar, real app logos from `logos.js`. Borrow the feel, never another product's name or branding. Use the color tokens instead of hard-coded colors.
5. **The overlay must stay readable on top of any video.** White or light text with a strong text shadow, see-through background by default (`opacity: 0`), no box unless the user turns it on. The headline (first line) must never move or change while the user reads; new text only appears below it.
6. **Plain words.** Button and label text in short, simple English. No colons in titles or headings.
7. **Small screens.** The main window must work at 1000 x 700 pixels without things wrapping badly.
8. **Test before you finish.**
   - `npm install` once, then `npm test` must pass.
   - `npm start` must open the app with no errors in the developer console (Ctrl+Shift+I).
9. **Work on your own branch** (for example `codex/ui-polish`) and open a pull request. Never push to `main` or to `claude/*` branches directly.
10. **Never lose the user's data in an update.** Keys, settings, library, voice samples and call history live in `%APPDATA%\RecordMee` (pinned in `src/main/main.js`). Never move that folder, rename a saved setting, or reset values. New settings must only add defaults; saved values always win. If a setting must change shape, migrate the old value in `getSettings()` in `src/main/store.js`.
11. **Don't change the version number** in `package.json`. Changing it publishes a new installer to every user.

## Good first tasks

- Polish the main window so it feels as calm and clear as Wispr Flow: spacing, type sizes, card layout, empty states ("None yet" screens), hover and focus states.
- Make the Home screen's "Your setup" checklist feel friendly and finished.
- Make the Practice arena easier to read when 4 AIs answer at once.
- Make the setup guide (`guide.js`) feel like a calm, one-step-at-a-time onboarding.
- Check keyboard navigation and contrast (aim for WCAG AA).

## When you finish

Write a short summary in the pull request: what you changed, which files, screenshots before and after, and confirm `npm test` passed.
