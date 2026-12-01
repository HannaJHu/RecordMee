# Prompt to paste into Codex (review only)

Read AGENTS.md first. Review RecordMee's renderer (src/renderer/panel.html, panel.js, interview.js, guide.js,
theme.css, logos.js) as a careful front-end reviewer. Do not change src/main or preload.js, and do not change the
version number. Work on a branch named codex/review and open a pull request.

Look for, and fix only if you are sure:
1. Visual bugs at 1000x700 and 1400x900, in light and dark mode: text that wraps badly, overlapping elements,
   low contrast (aim for WCAG AA), focus outlines that are missing, cards that overflow.
2. Anything that still looks "AI generated": gradient text, emoji used as icons, everything centered, heavy
   shadows, bold 700 headings. The design rules are the "0.5.7 look" block at the end of theme.css; follow them.
3. Keyboard navigation through the sidebar and the Practice page.
4. Element ids referenced in JS that are missing in HTML, and handlers that can throw before data loads.
5. Plain English: button and label text short and simple, no colons in headings.

In the pull request, list each fix with before and after screenshots, and confirm `npm test` passes.
