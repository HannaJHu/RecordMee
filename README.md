# RecordMee

A Windows app that listens to your calls and interviews and helps you live.

- **Instant answers, two parts.** Tap **Right Ctrl** or click the small **AI** button. A bold headline with the key fact shows in about 1 second (Claude Haiku). Then 2 to 4 sentences in your own voice appear below it (Claude Sonnet). The headline never changes while you read.
- **Shows what it heard.** A small grey "Heard" line shows the question it is answering, so you know right away if it misheard.
- **Never guesses your numbers.** Every number is checked against your fact sheet and notes. Anything it can't find gets a yellow wavy underline.
- **Sounds like you.** Record 3 to 5 answers out loud on the **My voice** tab. Answers copy how you talk.
- **Works offline too.** If Claude can't be reached, it shows the closest line from your own fact sheet.
- **Knows your context.** It reads your Claude chats (like your SpaceX interview prep), your Claude Code notes, and your own folders. Everything stays on your laptop.
- **Prep packs.** Pick a pack before a call, like "SpaceX interview" or "Sales calls". It only searches that pack.
- **Teleprompter that follows your voice.** The text scrolls as you say it. Scroll back anytime, or click a word to jump there.
- **Live coach.** It counts filler words and words you repeat, and nudges you if an answer rambles or misses the question.
- **After-call report.** A summary, the questions they asked, how you did, and a follow-up email draft.
- **Free speech-to-text.** It runs on your laptop with sherpa-onnx. No internet, no cost.

## How it knows your context

The Claude API can't see your claude.ai account. But this app runs on your laptop, so it can read files there.

```
claude.ai export (.zip) ──┐
Claude Code notes (.claude)├─► Library on your laptop ─► search the active pack
Google Drive / Documents ──┘                                   │
                                                               ▼
      Their question ──────────────────────► top 6 matching pieces + question ─► Claude ─► answer
```

- **Search** is free and local. It takes a few milliseconds.
- Only the few matching pieces are sent to Claude, not your whole history.
- Anthropic does not train on API data by default.

## What it costs

| Part | Cost |
|---|---|
| Speech-to-text on your laptop | Free |
| Library search, word counts, question check | Free |
| Claude Haiku 5.5 answers | About $0.0005 per answer. $5 lasts about 10,000 answers. |
| Deepgram cloud speech-to-text (optional) | $200 free credit, then about $0.58 per hour |

## Step-by-step setup (no terminal needed)

### Step 1. Install RecordMee
1. Go to the **Releases** page of this repo: https://github.com/HannaJHu/RecordMee/releases
2. Under the newest version, click **RecordMee-Setup-x.y.z.exe** to download it.
3. Double-click the file. Windows may say **"Windows protected your PC"**, because the app isn't signed yet. Click **More info**, then **Run anyway**.
4. RecordMee opens. From now on, type **RecordMee** in the Windows search bar (next to the Windows key) to open it. There's also a desktop shortcut.

### Step 2. Follow the setup guide
The app opens a setup guide the first time. It walks you through each step:
1. What you use it for (interviews or sales).
2. Your **Claude API key** (console.anthropic.com, $5 lasts about 18 hours of practice).
3. Optional: **Gemini**, **ChatGPT (OpenAI)** and **Groq** keys, to compare AIs and as a free backup.
4. Your **Deepgram** key for speech-to-text ($200 free credit).
5. Your **Claude chats**: import the export .zip from claude.ai (Settings, Privacy, Export data). Don't unzip it.
6. Your **fact sheet** on My facts. The most important step.
7. Your **voice**: record 3 sample answers on My voice.

Home shows what's still left. You can reopen the guide any time from **Setup guide** at the bottom left.

### Step 3. Practice
1. Open **Practice arena**. Type a question you expect. Check the AIs to compare, then click **Ask them all**.
2. Click **This one sounds most like me** on the best answer. Then click **Use for live answers**.
3. Put on headphones, pick a prep pack, and click **Start call**.
4. Share your screen in a test Zoom and check that the captions don't show. Share a **window**, not your whole screen.

### Which AI keys do you have?
| You have | Is it an API key? | What to do |
|---|---|---|
| Claude Pro | No | Make a key at console.anthropic.com and add $5 |
| Google AI Pro (Gemini Pro) | It includes monthly API credit | Make a key at aistudio.google.com/apikey |
| Google Cloud express mode email | Yes, free for 90 days | Use that key, and pick "Google Cloud express mode" in Settings |
| ChatGPT Plus | No | Check platform.openai.com, Settings, Billing for API credit |
| Groq | Free | Make a key at console.groq.com/keys |
| ChatGPT plan with Codex | No key needed | Interview prep can run on your plan. Install Codex once (`npm install -g @openai/codex` in PowerShell), then in Settings turn on "Use Codex first for interview prep" and click Sign in with ChatGPT. Live calls still use the other AIs, because Codex takes several seconds to answer. |

### For developers
Run from source with `npm install` then `npm start`. New installers are built by GitHub Actions when a version tag like `v0.3.0` is pushed.

## Build plan

| Phase | What | Status |
|---|---|---|
| 1 | Overlay, two-channel capture, encrypted keys, consent reminder | Built, test on Windows |
| 2 | Instant answers with Right Ctrl, the AI button or a custom key | Built, test on Windows |
| 3 | Filler and repeated-word counter, talk time, after-call report | Built, test on Windows |
| 4 | Always answer mode | Built, test on Windows |
| 5 | Live coach nudges, mouse-button trigger | Built, test on Windows |
| 6 | Voice-following teleprompter, scroll override, click-to-snap | Built, test on Windows |
| 7 | Library: Claude export, Claude Code notes, folders, prep packs, local search | Built and tested here |
| 8 | Free speech-to-text on your laptop (sherpa-onnx) | Built and tested here |
| 9 | 0.2: headline + script answers, number check, heard line, offline backup, fact sheet, voice samples, Deepgram key terms | Built, tested here with a fake Claude server |
| 9b | 0.2: silent clicker on iPhone or iPad | Next |
| 9c | Move free speech-to-text off the main thread | Next |
| 10 | 0.3: Claude, Gemini, ChatGPT and Groq; practice arena; backup AI; setup guide; light warm redesign; Windows installer with auto-update | Built, tested here with fake AI servers |
| 12 | 0.4: Interview prep tab: interviews by stage, likely questions, story bank, cue cards, spoken practice with one fix and follow-ups, kept cue cards shown instantly in live calls, interview answer guide | Built, tested here with a fake AI server |
| 13 | Update card with Check now and Update now | Built |
| 14 | Silent clicker on iPhone or iPad | Next |
| 15 | Import Granola meeting notes | Later (needs Granola's Business plan, which students get free for 12 months) |

See [docs/PLAN.md](docs/PLAN.md) for the research and test results.

## Legal note

California requires everyone on a call to agree before it is recorded or transcribed. The app asks you to confirm this at the start of every call. Many real job interviews do not allow AI help, so interview mode is meant for practice.
