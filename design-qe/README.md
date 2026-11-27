# design-qe

Design QA for a web page against its own design system, run in your coding
agent's browser (tested with Claude in Chrome).

Five checks. Four are measured; one is opinion, and the report keeps them
apart:

1. **Token conformance:** the colours, font sizes, families, weights, spacing
   and corner radii the browser actually draws, compared with your tokens.
2. **Breakpoints:** sideways scrolling, content silently cut off at the screen
   edge, clipped or spilling text, chart labels past the chart edge, at
   375 / 768 / 1280px (or widths you choose).
3. **Screenshot baselines:** pixel comparison with screenshots you approved,
   with diff images.
4. **Accessibility:** axe-core rules plus the measured contrast of every text
   element.
5. **Judgement pass:** the agent compares the screenshots with what DESIGN.md
   asks for, labelled as opinion.

A check that could not run says **NOT measured** and why. It never reads as
a pass.

## Install

```
/plugin install design-qe --marketplace bencium/bencium-marketplace
```

## Design sources it finds on its own

DESIGN.md (YAML-frontmatter or table style), W3C or Tokens Studio JSON,
light-theme CSS variables in your global stylesheet, and Figma variables
saved from a Figma MCP server. It also reads the dev-server port from
`package.json`.

## Requirements

Node 20+. No npm install: pixelmatch (Mapbox, ISC) and axe-core (Deque,
MPL-2.0) are vendored with their licences.

## Use

Ask your agent to "run design QA on this page" or "check the home page
against DESIGN.md". The steps it follows are in
[`skills/design-qe/SKILL.md`](skills/design-qe/SKILL.md).

Claude Cowork and Codex browsers are not yet verified; see
[`skills/design-qe/references/browser-adapters.md`](skills/design-qe/references/browser-adapters.md).
