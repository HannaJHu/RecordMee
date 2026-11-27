# RecordMee

A Windows app that listens to your calls and helps you live.

- **Instant answers.** Tap **Right Ctrl** or click the small **AI** button. A short answer appears as see-through text on top of your call.
- **Teleprompter that follows your voice.** The text scrolls as you say the words. Words you already said fade out. Scroll the mouse wheel to go back or ahead, or click any word to jump there. You can also pick a steady pace (words per minute) or scroll-only.
- **Knows your files.** Add your resume, spec docs and price sheets as PDF or text. Claude reads them on every answer.
- **Always answer mode.** It notices when the other person asks you a question and answers by itself.
- **Live coach.** It counts your filler words ("um", "like") and the words you repeat. After you answer a question, it can nudge you: "Shorter. Lead with the price."
- **After-call report.** A summary, the questions they asked, how you did, action items and a follow-up email draft.
- **Hidden from screen share.** The captions and the button do not show up when you share your screen.

## How it works

```
Your mic ──────────► "Me" channel  ─┐
                                    ├─► Deepgram (speech to text) ─► transcript
Your speakers ─────► "Them" channel ┘                                  │
                                                                       ▼
            Right Ctrl / AI button / they ask a question ──► Claude Haiku 5.5
                                                                       │
                                                                       ▼
                                                     Captions on top of the call
```

- **Speech-to-text** turns voices into words. The app uses **Deepgram**.
- **Two channels** means your mic is always "me" and your speakers are always "them". That is how it tells the voices apart.
- **Claude Haiku 5.5** is Anthropic's fastest model. It writes the answers and the coach tips.

## Setup on your Windows laptop

### 1. Install the tools
1. Install **Node.js** (the LTS version) from nodejs.org. It runs JavaScript on your computer.
2. Install **Git** from git-scm.com.

### 2. Get two keys
1. **Claude API key.** Go to console.anthropic.com, sign up, add a little credit, then go to *API Keys* and create one. Your Claude Pro plan does not include the API.
2. **Deepgram key.** Go to deepgram.com, sign up (you get $200 of free credit), then create an API key.

Never paste a key into a chat. You only paste it into the app's Settings.

### 3. Download and start the app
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

### 4. First run
1. Open **Settings**. Paste both keys and click **Save keys**.
2. Open **My background**. Paste your product info, prices and FAQs. Click **Add files** for your resume and spec docs.
   - To bring over what claude.ai already knows about you, use the **Copy prompt** button on that page, paste it into a claude.ai chat, and paste the reply back in.
3. Put on **headphones**. Without them, your mic hears the other person too.
4. Join your Zoom call, then click **Start call** in RecordMee.
5. When they ask something, tap **Right Ctrl** or click the **AI** button.

### 5. Test the screen-share hiding
Before a real call, share your screen in a test Zoom meeting and check the preview. Share a **window**, not your whole screen. One user report says a similar app showed up when Zoom shared the full screen.

## Cost

| Part | Cost |
|---|---|
| Deepgram | About $0.58 per hour of call. The free $200 covers about 345 hours. |
| Claude Haiku 5.5 | About 2 to 5 cents per hour |
| Everything else (word counts, question check) | Free, runs on your laptop |

The app shows the cost of each call at the top. You can set a spend limit in Settings.

## Build plan

| Phase | What | Status |
|---|---|---|
| 1 | Overlay, two-channel capture, Deepgram, encrypted keys, consent reminder | Built, needs testing on Windows |
| 2 | Instant answers with Right Ctrl, the AI button and an optional extra key | Built, needs testing on Windows |
| 3 | Filler and repeated-word counter, talk time, after-call report | Built, needs testing on Windows |
| 4 | Always answer mode | Built, needs testing on Windows |
| 5 | Live coach nudges (at most 1 every 2 minutes) and mouse-button trigger | Built, needs testing on Windows |
| 5b | Voice-following teleprompter, scroll override, click-to-snap, your files as context | Built, needs testing on Windows |
| 6 | Free speech-to-text on your laptop (sherpa-onnx, one stream per channel) | Not started |
| 6b | Free backups: AssemblyAI free credit for speech, Groq when Claude is down | Not started |
| 7 | Windows installer (`npm run dist`) | Set up, not tested |

See [docs/PLAN.md](docs/PLAN.md) for the research and the review behind these choices.

## Legal note

California requires everyone on a call to agree before it is recorded or transcribed. The app asks you to confirm this at the start of every call. Many real job interviews do not allow AI help, so interview mode is meant for practice.
