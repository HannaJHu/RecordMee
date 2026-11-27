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

## Free and innovative options (second research round)

Researched with Firecrawl and Apify web search. Sources are in the research report in this session.

| Option | Free? | Speed | Works on Windows? | Worth trying? |
|---|---|---|---|---|
| sherpa-onnx streaming Zipformer (Node add-on) | Yes, offline | Very fast (about 30x real time on CPU) | Yes | **Yes, next phase** |
| Moonshine v2 | Yes, offline | Under 200 ms target | Yes | Yes |
| Windows 11 Live Captions read by code | Yes, offline | About 250 ms polling | Win 11 22H2+ | Backup only. It mixes you and them, and drops your voice when you talk over each other |
| Windows built-in dictation | Yes | Unreliable | Mic only | No |
| AssemblyAI free credit | About 333 hours | Streaming | Yes | Yes, as a backup |
| Speechmatics, Gladia, Azure | 8, 10 and 5 hours per month | Streaming | Yes | Yes, extra free hours |
| Groq free plan | 1,000 to 14,400 requests per day | Very fast | Yes | Yes, as an LLM backup |
| Zoom live transcript API (RTMS) | No, paid | Live | Yes | No |

## Teleprompter tracking

Based on the open-source local-teleprompter project (https://github.com/shaynep/local-teleprompter).

- Compares your last 6 spoken words with the next 25 words of the answer.
- Allows one-letter typos on longer words and up to two skipped or extra words.
- Ad-libs do not move it.
- If it loses you, it searches the whole answer and jumps there when 3 or more words line up. This handles going back.
- You can always scroll the mouse wheel or click a word.

## Using your claude.ai context

- The Claude API cannot read claude.ai chats, projects or memory. Anthropic has no API for that.
- The claude.ai data export does not include files you uploaded to projects. Keep your own copies.
- What the app does instead: your own files go in as document blocks with prompt caching. A "Copy prompt" button asks claude.ai to write a fact sheet about you that you paste into the app.

## Third research round and hands-on tests

### Free speech-to-text, tested here
- Package `sherpa-onnx-node` 2.0.3. Prebuilt for Windows x64, no compiling. It uses N-API, and it loaded inside Electron 45 in a test.
- Model `sherpa-onnx-streaming-zipformer-en-2023-06-26` (int8, about 71 MB on disk after unpacking).
- On the test clips: 0% word errors. About 14 times faster than real time. 8 seconds of speech took 0.5 s. About 190 MB of RAM.
- The app's own download, unpack and fingerprint check worked in 30 s here.
- Limits: no punctuation, and it may not write "um" and "uh", so the filler counter is weaker than with Deepgram.

### Getting your Claude context
- The claude.ai export zip has `conversations.json` (all chats), `projects.json` (project instructions) and `memories.json`. It does not have uploaded files.
- Chats in the export have no project label. Prep packs let you group them yourself.
- Claude Code notes are plain files in `%USERPROFILE%\.claude` (CLAUDE.md and `projects\*\memory\*.md`).
- Local search uses MiniSearch (BM25 keyword ranking). Tests found the right numbers in a fake SpaceX prep chat.

### Free AI options checked
| Option | Free? | Privacy | Verdict |
|---|---|---|---|
| Claude Haiku 5.5 | About $5 once | No training on API data by default | Main choice |
| Groq free plan | 1,000+ requests a day, no card | No training, no retention by default | Best free backup |
| Gemini free tier | Yes | Free-tier prompts may be read and used by Google | Not for resume or interview data |
| Mistral free tier | Yes | May train on your data | No |
| OpenAI API | No free tier | | No |
| Local AI (Ollama, 3B to 4B models) | Yes | Fully private | Too slow for live answers on a laptop CPU |

Any AI the app uses gets your context, because the app does the search and sends the matching pieces. The context lives in the app, not in the AI.

## RecordMee 0.2 council review

Ran the LLM council skill: 5 advisors, 5 anonymous peer reviews, one chairman.

- **Biggest causes of bad answers in 0.1.** No fact sheet, a 40-word cap with low effort, and a bug that dropped the question if you tapped before a pause.
- **Agreed fixes, built in 0.2.** The answer comes in two parts: a fixed Haiku headline, then a Sonnet script added below it. Numbers are checked against her sources. A "Heard" line shows the question it is answering. Live answers no longer send the PDFs each time. They use a cached fact sheet and her recorded voice samples instead. Deepgram gets key terms. When Claude is offline, it shows the closest fact-sheet line.
- **Skipped.** Drafting an answer in the background after every pause. It costs money on pauses she never taps.
- **Cost.** About $0.27 per hour of practice when taps are under 5 minutes apart. About $0.84 per hour in the worst case. $5 lasts about 18 hours of practice.

## Next steps

1. Test on Windows with a real Zoom call and fix what breaks.
2. Measure the real first-word time.
3. Add PDF upload for the background.
4. Groq as a free backup when Claude is down.
5. Add punctuation to local speech-to-text (sherpa-onnx has a punctuation model).
6. Build the Windows installer.
