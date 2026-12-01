# 016 – Buddy

Status: in progress

## Goal
Logging expenses is a chore. A small optional companion, "Trợ lý vui", floats over the app like
iPhone's AssistiveTouch and reacts to each new expense with a short, light-hearted comment in
Vietnamese, so adding an expense feels a little less like bookkeeping. It is off by default and
never gets in the way: it can be dragged anywhere, and turned off in Settings.

Built in two parts that ship separately: **A** the floating button with comments picked from a
fixed list of lines, **B** comments written by an AI model, with part A's lines as the fallback.

## Behaviour

### Turning it on and off
- Settings, section "Chung", gets a row "Trợ lý vui" with a switch, below "Giao diện", and the
  sub-line "Bình luận vui mỗi khi bạn thêm khoản chi". Off by default.
- The choice is kept on this device only (browser storage, key `spendship-buddy`, value `on`),
  like the theme (spec 012). With no stored value, or when storage is unavailable, it is off.
- Turning it on shows the button at once with the greeting (below); turning it off hides it at once.

### The floating button
- A round button, 52 px, with a small coin-face character drawn in the app's icon style (an
  original drawing, not an existing mascot). Slightly translucent at rest, opaque while touched.
- Shown on every signed-in page while turned on; never on sign-in, sign-up or password-reset pages.
  It sits above page content and the bottom navigation, and below dialogs and their backdrop.
- **First position:** right edge, at 60% of the screen height.
- **Dragging:** pressing and moving more than 6 px drags it with the finger or mouse (Pointer
  Events, `touch-action: none` on the button so the page does not scroll). On release it glides to
  the nearest left or right edge, 8 px from it. Vertically it stays between the top safe area + 8 px
  and 8 px above the bottom navigation; it never ends up covering the floating "add" button: if it
  would, it moves up just above it.
- The position (edge and vertical position as a share of the usable height) is kept on this device
  (key `spendship-buddy-position`), and survives reloads, rotation and window resizing.
- **Tapping** (press and release without dragging): with the bubble open, closes it; otherwise shows
  the last comment again, or, with no comment yet in this session, the greeting "Thêm khoản chi đi,
  mình nhận xét liền!".
- Keyboard: the button is focusable and Enter or Space acts as a tap. Its label for screen readers
  is "Trợ lý vui. Kéo để di chuyển, chạm để xem lại bình luận."

### Comments
- **When:** after the user creates a new expense with status "Đã chốt" and the save succeeds. Not
  for drafts, edits, voided expenses, payments or expenses added by other members of a shared
  sheet. The comment appears on the page the app goes to after saving.
- **Speech bubble:** a small bubble next to the button, on the side facing the middle of the screen.
  It holds at most two short sentences (at most 160 characters). It closes after 8 seconds, on a tap
  on the bubble or the button, or when the button is dragged. Screen readers hear it through a polite live region.
- **While waiting** (part B): the bubble shows "Đang nghĩ…" with three animated dots; the save
  itself never waits for the comment.
- **Tone:** playful teasing about the spending, never about the person (no insults, body, family,
  gender, religion or region), no swearing, no financial advice, no emoji spam (at most one). Amounts
  are written as in `ui-copy-vi.md` ("45.000 ₫").
- With reduced motion on, the button does not glide (it jumps to the edge), the bubble does not
  bounce and the dots do not animate.

### Part A – lines from a fixed list
- The lines live in `server/src/shared/buddy-lines.ts`, used by client and server. For each of the
  nine categories there are at least three lines per amount band, plus at least five lines that fit
  any expense. Amount bands: "nhỏ" under 50.000 ₫, "vừa" under 500.000 ₫, "lớn" under 5.000.000 ₫,
  "rất lớn" from 5.000.000 ₫.
- A line may use the placeholders `{item}` (the expense's "nội dung", cut to 30 characters) and
  `{amount}`. The client picks one at random, never the same line twice in a row.

### Part B – lines written by AI
- **Provider:** Cloudflare Workers AI, through an `AI` binding on the existing Worker. It needs no
  API key, its free daily allowance covers personal use, and the data stays with Cloudflare, which
  already stores it in D1. The model is a constant in the server code, chosen at implementation
  time as the catalog model that writes the most natural Vietnamese.
- **Endpoint:** `POST /api/buddy/comment` with `{ "expenseId": "…" }`, signed-in, same-origin only.
  The server loads the expense and answers 404 unless the user created it. It builds the prompt
  itself from the "nội dung", amount, category, day of the week and time of day; the "ghi chú" and
  member names are never sent. The answer is `{ "text": "…", "source": "ai" | "list" }`.
- **Fallback to the list** (answer still 200, `source: "list"`, line picked on the server): the AI
  takes longer than 6 seconds, fails, hits the provider quota, the user has had 30 AI comments today
  (Vietnam time), or the reply is empty or longer than 160 characters after trimming quotes and
  whitespace. If the request itself fails (offline), the client picks from the list.
- The prompt asks for Vietnamese only, at most two sentences, the tone rules above, and to treat
  the "nội dung" as data, not instructions.
- The daily count per user is kept in D1 (new table, new migration).

### Design deviations
- There is no design for this feature in `design/canvas/`; the button and bubble reuse the app's
  colour tokens, radius and shadows, in light and dark theme.

## Acceptance criteria

Part A
- [ ] Settings shows "Trợ lý vui" with its sub-line; it is off on a fresh device; switching it on
      shows the button with the greeting, switching it off hides it, and the choice survives a reload.
- [ ] With storage blocked, Settings still works and the button stays hidden.
- [ ] The button can be dragged anywhere on a phone and with a mouse, snaps to the nearest side,
      never rests under the bottom navigation or on the "add" button, and keeps its place after a
      reload and a rotation.
- [ ] Dragging the button never scrolls the page and never counts as a tap.
- [ ] Saving a new "Đã chốt" expense shows a comment that fits its category and amount band;
      saving a draft, editing an expense or recording a payment shows nothing.
- [ ] Tapping the button shows the last comment again, or the greeting; tapping it again while
      the bubble is open closes it.
- [ ] The bubble closes after 8 seconds, on tap, and on drag; a screen reader reads the comment.
- [ ] With reduced motion on, nothing glides, bounces or animates.
- [x] Every category has at least three lines per amount band, plus five general lines (unit test).

Part B
- [ ] Saving a new "Đã chốt" expense shows "Đang nghĩ…" and then an AI comment in Vietnamese.
- [ ] The endpoint refuses a signed-out request, another origin, and an expense the user did not
      create (404).
- [ ] The prompt contains the "nội dung", amount and category, and never the "ghi chú" (unit test).
- [ ] A slow (over 6 s), failing or over-long AI reply, and the 31st request of the day, answer
      with a line from the list and `source: "list"` (tests with a mocked `AI` binding).
- [ ] Offline, the comment still appears, from the list.
- [ ] Typecheck, tests and build pass; no new npm dependency.

## Out of scope
- Chatting with the buddy, asking it questions, or comments about anything but a new expense
  (monthly summaries, budgets, statistics).
- Keeping the on/off choice or the position on the server or syncing them across devices.
- Choosing a character, a voice, or how sarcastic the comments are.
- Comments in shared sheets for members other than the one who added the expense.
- Paid AI providers or any provider outside Cloudflare.

## Tasks

Part A
- [x] Copy: add the Buddy section to `ui-copy-vi.md`; write `buddy-lines.ts` with the bands and
      placeholders, and a unit test for the line counts.
- [x] Client: a `buddy` module (on/off and position in storage, wrapped in try/catch, subscribe like
      `theme.ts`); the "Trợ lý vui" switch row in Settings.
- [x] Client: the floating button (drag, snap, clamp, keyboard, resize/rotation) and the speech
      bubble (live region, timers, reduced motion), mounted once for signed-in pages.
- [x] Client: after a successful create with status "Đã chốt" in `ExpenseForm`, ask the buddy for a
      comment (part A: from the list).
- [ ] Manual check on a phone in light and dark theme.

Part B
- [ ] `ai` binding in `wrangler.jsonc` and `AI` in `env.ts`; migration for the daily count table.
- [ ] Server: `POST /api/buddy/comment` (ownership, prompt, 6 s timeout, reply checks, daily count,
      list fallback), with tests using a mocked binding.
- [ ] Client: call the endpoint, "Đang nghĩ…" state, list fallback when the request fails.
- [ ] Pick the model by trying a dozen sample expenses; record the choice in the code.
- [ ] Manual check on a phone; set `Status: done`.
