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

## Step-by-step setup

### Step 1. Install the tools (10 minutes, free)
1. Install **Node.js LTS** from nodejs.org. It runs JavaScript apps.
2. Install **Git** from git-scm.com. It downloads code.
3. Optional. Install **Google Drive for desktop** from google.com/drive/download. Your Drive then shows up as a folder like `G:\My Drive`.

### Step 2. Ask Claude for your data (2 minutes, then wait for an email)
1. On claude.ai in a web browser, go to **Settings**, then **Privacy**, then **Export data**.
2. You get an email with a download link. The link expires after 24 hours, so download the .zip soon.
3. The export has your chats and memory. It does **not** have files you uploaded to projects. Keep your own copies of those, like your resume PDF.

### Step 3. Get a Claude API key ($5 once)
1. Go to console.anthropic.com and sign up.
2. Go to **Billing** and add $5 of credit.
3. Go to **API Keys** and create a key. Copy it.
4. Never paste the key in a chat. You only paste it into the app.

### Step 4. Download and start the app
Open **PowerShell** and run these one at a time.

```bash
git clone https://github.com/HannaJHu/RecordMee.git
```

```bash
cd RecordMee
```

```bash
git checkout claude/brave-archimedes-8ayg0p
```

```bash
npm install
```

```bash
npm start
```

### Step 5. Set it up in the app
1. **Settings.** Paste your Claude API key and click **Save keys**.
2. **Settings.** Click **Download free speech model**. This is a one-time 310 MB download.
3. **Library.** Click **Import my Claude chats (.zip)** and pick the export from Step 2.
4. **Library.** Click **Add my Claude Code notes**. Then click **Add a folder** for your Google Drive or Documents folders.
5. **Library, Prep packs.** Type "spacex" in the filter, check the chats you want, name it "SpaceX interview" and save. Make another pack for internship prep and one for sales.
6. **Library, Test your library.** Type a question an interviewer might ask. Check that the right chat shows up.
7. **My background.** Click **Add files** for your resume and project spec PDFs.

### Step 5b. Fill in My facts and My voice (the most important step)
1. **My facts.** Click **Draft it from my library**. Read the draft. Fix every wrong number. Click **Save fact sheet**. Without this, answers are generic.
2. **My voice.** Pick a question, click **Start recording**, and answer out loud like a real interview. Fix any misheard words, then **Save this sample**. Do 3 to 5.
3. **Settings.** Pick **Deepgram** for speech-to-text in interviews. It hears technical words better, and the Key terms line of your fact sheet tells it which words to expect.

### Step 6. Practice before a real call
1. Put on headphones.
2. Pick a pack at the top, like "SpaceX interview".
3. Open a YouTube interview video or a test Zoom with a friend. Click **Start call**.
4. When a question is asked, tap **Right Ctrl** or click the **AI** button.
5. Share your screen in a test Zoom and check that the captions don't show. Share a **window**, not your whole screen.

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
| 9d | Groq as a free backup when Claude is down | Not started |
| 10 | Windows installer (`npm run dist`) | Set up, not tested |

See [docs/PLAN.md](docs/PLAN.md) for the research and test results.

## Legal note

California requires everyone on a call to agree before it is recorded or transcribed. The app asks you to confirm this at the start of every call. Many real job interviews do not allow AI help, so interview mode is meant for practice.
