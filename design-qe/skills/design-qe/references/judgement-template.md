# Judgement pass template

Write `judgement.md` in the run folder using the shape below. The report
pastes it under "Part B — Opinion (not measured)".

Rules:
- Look at the captures in `captures/`, not at the code.
- Every point quotes or names the DESIGN.md passage it is judged against.
  No passage, no point.
- Do not repeat anything the measured checks already report (off-token
  values, overflow, contrast, axe rules). Add what measurement cannot see:
  hierarchy, rhythm, tone, emphasis, consistency between widths, whether the
  page feels the way DESIGN.md describes.
- Say how sure you are in words (low, medium, high) and why. Never use
  numeric scores.
- Five points at most, most important first. If the page matches DESIGN.md,
  say so in one line and stop.

```markdown
Reviewer: <model name>. Screens looked at: <page-width, ...>.

| # | Screen | What I see | What DESIGN.md asks for | Why it matters | How sure |
|---|---|---|---|---|---|
| 1 | page-375 | ... | "quote" (section) | ... | medium — ... |
```
