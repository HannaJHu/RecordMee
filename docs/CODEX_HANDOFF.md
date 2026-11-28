# Handing RecordMee work to Codex

Research date 2026-11-28. Sources are in the research notes in this session.

## What the research found

| Task | Better pick | Why |
|---|---|---|
| UI design quality and visual polish | Claude (slightly) | Design Arena and WebDev Arena rank Claude Opus 5.5 at the top. "Codex is better at UI" is not backed by current data. |
| Matching a design from screenshots | Claude (slightly) | Reviewers say Codex UI tends toward generic patterns. Opinion, not data. |
| Long tasks and big refactors | Claude | Terminal-Bench 4.0: Opus 5.5 66.4% vs GPT-6 Astra 57.9%. |
| Code review and finding bugs | **Codex** | Widely reported as a strict, "nit-picky" reviewer that catches gaps. |
| Hard bugs with a test that reproduces them | Codex (slightly) | Developer reports. Opinion. |

**Best use of the $100 Codex credit:** have Codex **review** pull requests (cheap, and its strongest area), and try **one small** UI task as a fair test against Claude.

Before starting, check what kind of credit it is. Pull requests from Codex Cloud need ChatGPT credits. API credits only work in the Codex command line tool.

## Step by step

1. **Take screenshots** of Wispr Flow (main window, settings, the floating bar) and of RecordMee (Home, Interview prep, Settings). Circle the parts you like.
2. **Open Codex** and connect it to `HannaJHu/RecordMee`.
3. **Pick the branch** `claude/brave-archimedes-8ayg0p`, or `main` if it has been merged.
4. **Attach the screenshots** and paste the prompt below.
5. When Codex opens a pull request, **send the link to Claude Code** to check it before merging.

## Prompt to paste into Codex (one screen at a time)

> **Goal.** Make RecordMee's Home screen feel as calm and clear as the Wispr Flow screenshots I attached, without copying Wispr Flow's name, logo or exact colors.
>
> **Context.** Read AGENTS.md first and follow it exactly. Then read README.md. The main window is `src/renderer/panel.html`, `src/renderer/panel.js` and `src/renderer/theme.css`. The first screenshots are Wispr Flow. The rest are RecordMee today.
>
> **Constraints.**
> - Only change files in `src/renderer/`.
> - Keep every element id.
> - No web fonts, CDNs or remote images.
> - Use the color tokens at the top of theme.css.
> - Plain, short English for any text. No colons in headings.
> - Don't change the version in package.json.
>
> **Done when.**
> - `npm test` passes.
> - The window looks right at 1000 x 700 pixels.
> - You open a pull request on a new branch called `codex/home-polish` with before and after screenshots.
>
> Plan first, then build.

After Home, do the same for **Interview prep**, then **Settings**, then the **setup guide**. One screen per task keeps it cheap and easy to check.

## Prompt for a Codex review of Claude's work

> Review the open pull request from Claude Code. Read AGENTS.md first. Look for real bugs only: crashes, lost user data, broken element ids, security problems, things that would confuse a non-technical user. Don't suggest big rewrites or extra features. List each issue with the file, the line, and a short fix.

## Prompt for Claude Code to check Codex's work

> Codex opened a pull request for RecordMee. Check it against AGENTS.md: element ids kept, nothing in src/main changed, tests pass, user data safe, works at 1000 x 700. Run the app and take screenshots. Tell me in plain words whether to merge it, and fix any real problems first.
