# 016 – Buddy

Status: done

> 2026-12-13: spec 024 pauses the comments (parts A–D) and the personalities. The floating button
> stays and opens the chat of spec 024; the code below stays, switched off in one place, so it can
> come back.

## Goal
Logging expenses is a chore. A small optional companion, "Trợ lý vui vẻ", floats over the app like
iPhone's AssistiveTouch and reacts to each new expense with a short, light-hearted comment in
Vietnamese, so adding an expense feels a little less like bookkeeping. It is off by default and
never gets in the way: it can be dragged anywhere, and turned off in Settings.

Built in four parts: **A** the floating button with comments picked from a fixed list of lines,
**B** comments written by an AI model, with part A's lines as the fallback, **C** personalities to
choose from, each with its own face and voice, and short comments on a few more moments (opening a
sheet, an expense or Statistics, saving an edit), and **D** a fourth personality, "Mẹ đây", who
scolds and gets harsher once the month's spending passes 10.000.000 ₫.

## Behaviour

### Turning it on and off
- Settings, section "Chung", gets a row "Trợ lý vui vẻ" with a switch, below "Giao diện". Its icon
  is the chosen personality's face and its sub-line that personality's description (part C). Off by
  default.
- The choice is kept on this device only (browser storage, key `spendship-buddy`, value `on`),
  like the theme (spec 012). With no stored value, or when storage is unavailable, it is off.
- Turning it on shows the button at once with the greeting (below); turning it off hides it at once.

### The floating button
- A round button, 52 px, showing the chosen personality's face (part C). Slightly translucent at
  rest, opaque while touched.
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
  the last comment again, or, with no comment yet in this session, the personality's greeting.
- Keyboard: the button is focusable and Enter or Space acts as a tap. Its label for screen readers
  is "Trợ lý vui vẻ. Kéo để di chuyển, chạm để xem lại bình luận."

### Comments
- **When:** after the user creates a new expense with status "Đã chốt" and the save succeeds. Not
  for drafts, voided expenses, payments or expenses added by other members of a shared sheet. The
  comment appears on the page the app goes to after saving. Part C adds a few lighter moments.
- **Speech bubble:** a small bubble next to the button, on the side facing the middle of the screen.
  It holds at most two short sentences (at most 160 characters). It closes after 8 seconds, on a tap
  on the bubble or the button, or when the button is dragged. Screen readers hear it through a polite live region.
- **While waiting** (part B): the bubble shows "Đang nghĩ…" with three animated dots; the save
  itself never waits for the comment.
- **Tone:** playful, in the personality's voice, about the spending and never about the person (no insults, body, family,
  gender, religion or region), no swearing, no financial advice, no emoji spam (at most one). Amounts
  are written as in `ui-copy-vi.md` ("45.000 ₫"). A personality may scold (part D), but it scolds the
  spending, stays funny and never demeans the user.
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
- The prompt describes the chosen personality (part C): who it is, how it talks and how it calls
  itself and the user, with a few lines in its voice as examples, not to be copied. It asks for
  Vietnamese only, at most two sentences, the tone rules above, a different opening each time, few
  emoji, and to treat the "nội dung" as data, not instructions. It says the buddy's only job is to
  write a comment: no links, site names, code or markup, and never telling the user to tap or do
  anything.
- **Comments only.** The model is called without tools, the server returns plain text and the client
  shows it as text, never as HTML. A reply containing a link, a domain, markup, `javascript:` or
  code characters is thrown away and the list answers instead.
- The daily count per user is kept in D1 (new table, new migration).

### Part C – personalities and more moments
- **Choosing a personality.** While the buddy is on, Settings shows the personalities below the
  switch row as a radio group ("Nhân cách"), each with its face, name and description; the chosen one
  is highlighted. Picking one switches the button's face at once and greets in the new voice; the last
  comment (in the old voice) is forgotten. The choice is kept on this device (key
  `spendship-buddy-persona`; nothing stored means the default). An unknown stored value, or storage
  unavailable, means the default.

| Personality | Description (sub-line) | Calls itself / the user | Character |
|---|---|---|---|
| **Hớn Hở** (default) | "Tôi sẽ ở đây và mừng cho bạn 🥳🙌" | tôi / bạn | naive and overjoyed like a puppy, cheers everything the user does, misreads things innocently |
| **Chillba** | "Daddy chill 😎🌴" | anh (sometimes "daddy") / em | a Shiba in sunglasses, cool but relaxed, short slow sentences, never alarmed, a little English ("chill", "vibe", "relax") |
| **Sassy** | "Chuỵ sẽ ở đây và đánh phấn cùng cưng 💅💄" | chuỵ / cưng | a glamorous big sister, spends freely and cheers the user on ("chơi tới luôn cưng"), praises their taste, nails and make-up, never scolds |

- **Faces.** Glossy images supplied by the owner, kept in `client/src/assets/buddy/` as WebP, 256 px,
  transparent background: Hớn Hở a beaming face with big shiny eyes and hands on cheeks
  (`honho.webp`); Chillba a Shiba in black pixel sunglasses (`chillba.webp`); Sassy eyes closed with
  long lashes, glossy pink lips, a pink bow and both hands in white sleeves showing long black nails
  (`sassy.webp`).
- **Fixed lines per personality.** Hớn Hở uses part A's category lines (saying "tôi"); Chillba and
  Sassy have at least three lines per amount band plus three general lines. The endpoint takes
  `persona` (`"honho" | "chillba" | "sassy" | "meday"`, anything else means Hớn Hở) and uses it for the prompt
  and the list fallback.
- **More moments.** Short fixed lines (no AI, no placeholders, at least three per personality and
  moment) when the user:
  - stays 2 seconds on the sheet list or a sheet ("sheet"), an expense's detail ("expense") or
    Statistics ("stats"); leaving earlier cancels it, so moving quickly between pages stays quiet;
  - saves an edit to an expense ("edit"), right after the save.
- **Not too often.** After any comment, including one on a new expense, the buddy waits a random
  10–20 seconds before one of these lighter comments. It also skips them while the bubble is open
  or waiting. Comments on a new expense are never skipped.

### Part D – "Mẹ đây" and the month's total
- **A fourth personality**, listed after Sassy in Settings and chosen the same way:

| Personality | Description (sub-line) | Calls itself / the user | Character |
|---|---|---|---|
| **Mẹ đây** | "Mẹ sẽ ở đây và đánh con 🩴💢" | mẹ / con | a hot-tempered Vietnamese mum who loves her child and watches every đồng: the more is spent, the angrier she gets, threatening with the feather duster ("chổi lông gà") and the slipper ("dép"); the threat is a joke, never carried out, and she never insults |

- **Face:** frowning brows, an open scolding mouth, hair in rollers, an anger mark, one hand raising a
  plastic slipper; a glossy image like the others (`meday.webp`).
- **Her temper follows the expense** (fixed lines per amount band, as for Chillba and Sassy): "nhỏ" a
  glare and a pardon, "vừa" nagging, "lớn" losing her temper and looking for the feather duster,
  "rất lớn" shouting.
- **Harsher past 10.000.000 ₫ a month.** "This month's total" is the number Statistics shows for
  "Tất cả sổ" in the current month (Vietnam time): the user's own part of every "Đã chốt" expense,
  the new one included. When the new expense is dated in the current month and that total is above
  10.000.000 ₫, she is at her harshest whatever the size of the expense: her own set of fixed lines
  (at least five), which may use the placeholder `{total}`, and the AI prompt is told the total and
  that it is over the limit. An expense dated in another month is judged by its amount band only.
- **Health is spared.** For an expense in "Sức khỏe" she does not scold, over the limit or not: at
  least three caring lines of her own, and the prompt gets a reminder not to scold instead of the
  month's total.
- **Where the total comes from.** The server works it out for the comment request, only for a
  personality that uses it; the other personalities' prompts are unchanged and never get the total.
  When the request itself fails and the client picks the line, there is no total and she is judged by
  the amount band only.
- Her lines for the other moments (sheet, expense, Statistics, edit) do not depend on the total.

### Design deviations
- There is no design for this feature in `design/canvas/`; the button, bubble and personality list
  reuse the app's colour tokens, radius and shadows, in light and dark theme. The faces have fixed
  colours of their own.

## Acceptance criteria

Part A
- [x] Settings shows "Trợ lý vui vẻ" with its sub-line; it is off on a fresh device; switching it on
      shows the button with the greeting, switching it off hides it, and the choice survives a reload.
- [x] With storage blocked, Settings still works and the button stays hidden.
- [x] The button can be dragged anywhere on a phone and with a mouse, snaps to the nearest side,
      never rests under the bottom navigation or on the "add" button, and keeps its place after a
      reload and a rotation.
- [x] Dragging the button never scrolls the page and never counts as a tap.
- [x] Saving a new "Đã chốt" expense shows a comment that fits its category and amount band;
      saving a draft or recording a payment shows nothing (saving an edit gets part C's short comment).
- [x] Tapping the button shows the last comment again, or the greeting; tapping it again while
      the bubble is open closes it.
- [x] The bubble closes after 8 seconds, on tap, and on drag; a screen reader reads the comment.
- [x] With reduced motion on, nothing glides, bounces or animates.
- [x] Every category has at least three lines per amount band, plus five general lines (unit test).

Part B
- [x] Saving a new "Đã chốt" expense shows "Đang nghĩ…" and then an AI comment in Vietnamese.
- [x] The endpoint refuses a signed-out request, another origin, and an expense the user did not
      create (404).
- [x] The prompt contains the "nội dung", amount and category, and never the "ghi chú" (unit test).
- [x] A slow (over 6 s), failing or over-long AI reply, and the 31st request of the day, answer
      with a line from the list and `source: "list"` (tests with a mocked `AI` binding).
- [x] Offline, the comment still appears, from the list.
- [x] Typecheck, tests and build pass; no new npm dependency.
- [x] A reply with a link, a domain, markup or code falls back to the list (unit test).

Part C
- [x] While the buddy is on, Settings lists Hớn Hở, Chillba and Sassy; Hớn Hở is chosen on a fresh
      device; picking another changes the button's face, the row's icon and sub-line, and greets in
      the new voice; the choice survives a reload.
- [x] The endpoint speaks in the chosen personality, falls back to its own lines, and treats an
      unknown personality as Hớn Hở (tests).
- [x] Every personality has the fixed lines listed above (unit test).
- [x] Staying 2 seconds on a sheet, an expense or Statistics shows a comment; moving on sooner
      shows nothing; a second one within 10 seconds of the last comment never shows.
- [x] Saving an edit shows a comment unless one was shown in the last 10–20 seconds.

Part D
- [x] Settings lists "Mẹ đây" with her face and sub-line; picking her changes the button's face and
      greets in her voice; the choice survives a reload.
- [x] She has three lines per amount band, three general lines, three per moment, five for a month
      over the limit and three for "Sức khỏe", all within the length and emoji rules (unit test).
- [x] With this month's total above 10.000.000 ₫, a new expense gets one of her over-the-limit lines
      and the prompt carries the total; at or below it, or dated in another month, a band line and
      no "over the limit" in the prompt (tests).
- [x] A "Sức khỏe" expense gets a caring line even over the limit (test).
- [x] The other personalities' prompts never contain the month's total (test).
- [x] Typecheck, tests and build pass; no new npm dependency, no migration.

## Out of scope
- Chatting with the buddy, asking it questions, or AI comments about anything but a new expense
  (monthly summaries, budgets, the numbers in Statistics). Part D uses the month's total only to set
  the tone of the comment on a new expense.
- A limit other than 10.000.000 ₫, a limit the user sets, or a limit per sheet.
- Keeping the on/off choice, the personality or the position on the server or syncing them across
  devices.
- Personalities made by the user, or tuning how sarcastic the comments are.
- The buddy doing anything in the app besides showing a comment.
- Comments in shared sheets for members other than the one who added the expense.
- Paid AI providers or any provider outside Cloudflare.

## Tasks

Part A
- [x] Copy: add the Buddy section to `ui-copy-vi.md`; write `buddy-lines.ts` with the bands and
      placeholders, and a unit test for the line counts.
- [x] Client: a `buddy` module (on/off and position in storage, wrapped in try/catch, subscribe like
      `theme.ts`); the "Trợ lý vui vẻ" switch row in Settings.
- [x] Client: the floating button (drag, snap, clamp, keyboard, resize/rotation) and the speech
      bubble (live region, timers, reduced motion), mounted once for signed-in pages.
- [x] Client: after a successful create with status "Đã chốt" in `ExpenseForm`, ask the buddy for a
      comment (part A: from the list).
- [x] Manual check on a phone in light and dark theme.

Part B
- [x] `ai` binding in `wrangler.jsonc` and `AI` in `env.ts`; migration for the daily count table.
- [x] Server: `POST /api/buddy/comment` (ownership, prompt, 6 s timeout, reply checks, daily count,
      list fallback), with tests using a mocked binding.
- [x] Client: call the endpoint, "Đang nghĩ…" state, list fallback when the request fails.
- [x] Pick the model by trying a dozen sample expenses; record the choice in the code.
- [x] Manual check on a phone; set `Status: done`.

Part C
- [x] Personalities in `buddy-lines.ts` (name, description, greeting, band and moment lines) with
      unit tests; Hớn Hở's category lines say "tôi".
- [x] Faces in `client/src/assets/buddy/` (WebP); the button and Settings use them.
- [x] Settings: the "Nhân cách" radio group; `buddy.ts` keeps the choice in storage.
- [x] Server: `persona` in the endpoint, one prompt per personality, reply filter for links, markup
      and code; tests.
- [x] Client: comments on sheet, expense, Statistics (2 s on the page) and saved edits, with the
      random 10–20 s wait.
- [x] Manual check on a phone, each personality, light and dark theme.

Part D
- [x] Copy: "Mẹ đây" in `ui-copy-vi.md`; her lines in `buddy-lines.ts` (bands, general, moments, over
      the limit, "Sức khỏe"), the `{total}` placeholder, unit tests.
- [x] Server: the month's total for the comment request, her prompt, the total in the prompt; tests.
- [x] Client: her face as SVG; Settings and the button use it.
- [x] Manual check on a phone, light and dark theme, under and over the limit.
