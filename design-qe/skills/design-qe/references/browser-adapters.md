# Browser adapters

design-qe needs four things from the browser. This table maps them to each
host. Only Claude in Chrome has been tested end to end (2026-11-27).

| Need | Claude in Chrome (Claude Code) | Claude Cowork built-in browser | Codex built-in browser |
|---|---|---|---|
| Run JavaScript, get result | `javascript_tool` (`javascript_exec`) | NOT verified: use its run-JavaScript tool | NOT verified: use its run-JavaScript tool |
| Save screenshot to a file | `computer` → `screenshot`, `save_to_disk: true`, `scale: 1` | NOT verified | NOT verified |
| Resize window | `resize_window` | NOT verified | NOT verified |
| Move pointer | `computer` → `hover` | NOT verified | NOT verified |

## Claude in Chrome: tested behaviour

- Screenshots are saved as JPEG. A capture of an unchanged page is
  byte-identical to the previous one, so diffs on unchanged pages are 0.
- The saved file follows the `scale` setting. Always use `scale: 1`.
- Wide windows are scaled down in the saved file (a 1886px-wide window was
  saved 1450px wide). The comparison page scales its crop to match.
- The pointer is drawn into the screenshot. In frame mode, park it in the
  grey area so it is outside the compared region.
- After a resize, take a screenshot as its own call before `hover`;
  coordinates from inside a `browser_batch` can be stale.
- The window cannot be narrower than about 500px. Frame mode covers smaller
  widths.
- The tool hides result fields whose names look like secrets (anything with
  "token") and some values that look like keys. The skill's result fields
  avoid those names.
- On pages with a strict Content Security Policy, loading a script by URL is
  blocked, but code passed directly to `javascript_tool` runs. That is why
  `inject.js` can be pasted.

## Other hosts

If the host's browser cannot save a screenshot to a file the scripts can
read, check 3 is NOT measured: record each width with
`dqe.mjs capture --width <w> --failed "browser cannot save screenshots to disk"`.
If the browser cannot reach `http://localhost:8787` (for example, the agent
runs in a sandbox and the browser on another machine), results come back to
the agent as JSON (write them to the run folder yourself) and the comparison
page cannot run, so check 3 is NOT measured.
