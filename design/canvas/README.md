# Spendship UI canvas

Source of the clickable UI prototype (Claude Design canvas), exported from the canvas on 2026-11-29.
It grew out of the static MVP mockup and adds the missing flows, empty and error states,
name-only participants and a dark theme.

- `canvas.json` lists every screen and its place on the canvas. Each row is one spec
  (`001` … `012`); the blue note at the start of a row says what the spec covers.
- One `*.dc.html` file per phone screen (390 × 844). The files need the canvas runtime
  (`support.js`), so they do not open on their own in a browser.
- Colours are CSS variables defined at the top of each file; `data-theme="dark"` switches
  to the dark palette.

Screen titles keep the number they had when they were made, so they do not follow spec order.

The screens show Vietnamese only and VND only (no language or currency choice); wording follows `specs/ui-copy-vi.md`.

This folder is a design reference, not app code. When a spec is written, use the screens in
its row as the visual source and record any deviation in the spec.
