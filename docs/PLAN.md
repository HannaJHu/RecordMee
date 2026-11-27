# RecordMee Plan and Research

Research date 2026-11-27. Three research agents checked this plan: a web researcher, a "council" of engineers that reviewed it and fact-checked the claims, and a reviewer that picked the trigger from the user's side.

## Council verdict

**Go, with changes.** Every feature is possible. The changes below are already in the code.

| Change | Why |
|---|---|
| Deepgram and Claude run in the main process, not the window | The API keys never reach the screen code |
| Keys saved with Electron `safeStorage` (Windows DPAPI) | Encrypted on disk |
| Two mono Deepgram sockets instead of one 2-channel socket | Same price (Deepgram bills per channel), simpler turn detection |
| Thinking off, effort low, background cached | Fastest first word and lowest cost |
| Live nudges at most once every 2 minutes, only for bad answers, never while you talk | So the coach does not distract you |
| Echo filter | If you are on speakers, your mic hears them too |
| Spend limit per call | Stops runaway cost |
| Free local speech-to-text moved to a later phase | The $200 Deepgram credit covers hundreds of hours |

## Key facts checked

| Fact | Status | Source |
|---|---|---|
| Electron 45.5.0 is the latest stable | Confirmed | https://releases.electronjs.org/ |
| System audio without a screen picker (`setDisplayMediaRequestHandler` with `audio: 'loopback'`) | Confirmed | https://electronjs.org/docs/latest/api/desktop-capturer |
| `setContentProtection(true)` hides the window from capture on Windows 10 2004+ | Confirmed in docs; one report of failure with Zoom full-screen share | https://electronjs.org/docs/latest/api/browser-window , https://www.reddit.com/r/Cluely/comments/1rsrfjy/zoom_detectability_fullscreen_sharing_vs/ |
| Web Speech API does not work in Electron | Confirmed | https://github.com/electron/electron/issues/46143 |
| Deepgram Nova-3 $0.0048/min per channel, $200 free credit | Confirmed | https://deepgram.com/pricing |
| Deepgram keeps "um" and "uh" with `filler_words=true` | Documented; not yet confirmed for Nova-3 streaming | https://developers.deepgram.com/docs/filler-words |
| Claude Haiku 5.5 is $0.10 in and $0.50 out per million tokens; thinking can be turned off at effort high or lower | Confirmed | Anthropic pricing docs |
| Claude Pro does not include API use | Confirmed | https://support.claude.com/en/articles/9876003 |
| Electron `globalShortcut` cannot catch a single modifier key like Right Ctrl | Confirmed, so the app uses `uiohook-napi` | https://electronjs.org/docs/latest/tutorial/keyboard-shortcuts |

## Speed budget

| Step | Time |
|---|---|
| Audio to text (Deepgram) | about 0.3 s |
| End of their turn | 0.4 to 1 s |
| Question check (local rule) | about 1 ms |
| Claude first word | about 0.5 to 1.5 s (not yet measured; the app shows it on screen) |
| **Total** | **about 1 to 2.5 s** |

## How each smart feature works

- **Telling voices apart.** Mic is always "me". Speakers are always "them". No guessing needed for 1-on-1 calls.
- **Spotting a question.** When their turn ends, a free local rule checks for a "?" or a question word (what, how, can, do). If it is unsure ("tell me about..."), Claude decides.
- **Word counter.** Counted on your laptop, free, on your voice only. You can edit the word list.
- **"That didn't make sense" check.** Claude gets their question, your answer and the last 2 minutes. It scores whether you answered it, relevance, clarity and conciseness from 1 to 5. A nudge shows only when a score is very low.

## Top risks

| Risk | What we do |
|---|---|
| Captions show during full-screen share | Share a window, test first, panic key `Ctrl+Shift+H` hides the overlay |
| Echo when not on headphones | Headphones reminder, mic echo cancellation, echo filter |
| Answers too slow | Haiku, thinking off, streaming, cached background; first-word time shown |
| Using it in real interviews | Interview mode is labeled practice; consent check every call |
| Cost creep | Local rules first, spend counter, spend limit |

## Silent trigger

Every key press makes some sound, so the quietest trigger is the on-screen **AI** button. A tap on a touchpad (with tap-to-click) makes no click at all.

- **Default key.** Tap Right Ctrl by itself. It does nothing in Zoom, Teams, Meet or Windows.
- **Other options.** Mouse 4/5 side buttons, middle click, or any key you choose with the key recorder.
- **Note.** Some new laptops replace Right Ctrl with a Copilot key. Pick another key in Settings if so.

## Next steps

1. Test on Windows with a real Zoom call and fix what breaks.
2. Measure the real first-word time.
3. Add PDF upload for the background.
4. Phase 6, free local speech-to-text.
5. Build the Windows installer.
