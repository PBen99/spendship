# 024 – Adding expenses by chat

Status: in progress

## Goal
Adding an expense means filling a form: amount, "nội dung", category, date and, in a shared sheet,
who paid and how to split. Often the user already knows it as one sentence: "trưa nay ăn phở 50k với
Nam, chia đôi". The floating "Trợ lý vui vẻ" button (spec 016) becomes the way in: tapping it opens a
chat where the user types that sentence. An AI model reads it and proposes the expense as a card that
looks like the sheet's own expense rows. Nothing is saved until the user taps "Lưu", and then the
server saves it exactly as the form would.

The chat replaces the buddy's comments. The comments and the personalities of spec 016 are paused,
not deleted: their code stays and can be turned back on later.

The first version uses Workers AI through the existing `AI` binding (spec 016): no API key, a free
daily allowance, and it works in production. The model sits behind a small interface so a local
model can replace it later without touching the rest.

Design picture: `design/chat-assistant.html`.

## Behaviour

### The button opens the chat
- The floating button of spec 016 stays as it is: turned on in Settings ("Trợ lý vui vẻ", off by
  default, kept on this device), shown on every signed-in page, draggable, snapping to an edge, its
  place kept on this device.
- It always shows Hớn Hở's face. Any personality stored on the device is ignored for now.
- **Tapping it opens the chat panel**; tapping it again, or "Đóng", closes it. Dragging never opens
  it. Screen-reader label: "Trợ lý vui vẻ. Kéo để di chuyển, chạm để thêm khoản chi bằng chat."
- The panel opens from the bottom and animates opening and closing like other floating panels (spec
  015); with reduced motion it appears and disappears at once. While it is open the button moves
  up to wait just above the panel instead of covering its messages.
- The conversation stays while the panel is closed and reopened and while the user moves between
  pages. It is forgotten on reload and on sign-out. Nothing of it is stored on the server or on the
  device.

### Settings while comments are paused
- The row "Trợ lý vui vẻ" keeps its switch; its sub-line becomes "Chạm để thêm khoản chi bằng chat."
  and its icon is Hớn Hở's face.
- The "Nhân cách" list is not shown.

### Which sheet
- The chat only adds expenses to sheets the user can edit (owner or editor). Viewer sheets are never
  offered.
- On a sheet's pages (`/sheets/:id/…`) that the user can edit, that sheet is the default: a message
  that names no sheet goes there.
- Elsewhere, or when the message names a sheet ("vào sổ Đà Nẵng"), the model picks the sheet by name.
  With exactly one editable sheet, it is used without asking. When no sheet or more than one fits,
  the assistant asks which one.
- With no editable sheet at all, the assistant answers "Bạn chưa có sổ nào để thêm khoản chi. Hãy tạo
  sổ trước." and proposes nothing.
- The panel's sub-line shows the default: "Thêm vào sổ ‹tên sổ›", or "Nhắc tên sổ trong tin nhắn"
  when there is none.

### Only adding expenses
- The assistant only proposes expenses. It may propose several from one message ("phở 50k, cà phê
  30k" gives two cards), also for different sheets.
- Anything else (questions about numbers, editing or deleting an expense, general chat, requests to
  ignore its rules) is not valid: it answers "Mình chỉ giúp thêm khoản chi vào sổ." and nothing more.
- When something it needs is missing or unclear (no amount, a name that matches no member or two
  members, a date it cannot place, which sheet), it asks one short question instead of guessing.
- It writes plain Vietnamese text, at most three short sentences; the client shows it as text, never
  as HTML.

### The panel
- Title "Thêm bằng chat", the sub-line above, a close button "Đóng".
- With no messages yet: "Gõ khoản chi như khi nhắn tin, ví dụ:" and example chips "Trưa nay ăn phở
  50k", "Hôm qua đổ xăng 80 nghìn", and, when the default sheet is shared, "Cà phê 90k với ‹tên›,
  chia đều" (its first other member). Tapping a chip puts its text in the input; it does not send it.
- Input placeholder "Nhập khoản chi…", button "Gửi" (also Enter). At most 500 characters. While
  waiting, the assistant's bubble shows "Đang đọc…" with three animated dots (no animation with
  reduced motion).
- **Offline** (spec 004): the input is disabled and the panel says "Cần kết nối mạng để dùng chat.
  Bạn vẫn có thể thêm bằng form." with a link "Thêm khoản chi" to the expense form.

### The draft card
- Each proposed expense is a card built from the same row as the sheet's expense list (category icon,
  "nội dung", amount, sub-line as in the list, for example "Ăn uống · Bạn trả · 2 người"), with the
  badge "Chưa lưu". "Nháp" is not used here: it already means a Draft expense (spec 002).
- Under the row the card spells out what the model decided, because that is where it goes wrong:
  "Sổ: ‹tên sổ›", "Ngày: Thứ Ba, 9/12/2026"; in a shared sheet also "Người trả: Bạn" and "Chia đều ·
  Bạn, Nam" (in sheet order).
- Buttons "Hủy", "Sửa", "Lưu":
  - **Lưu** saves it. The card turns into the ordinary expense row (no badge) that opens the expense,
    and the assistant adds "Đã lưu ‹nội dung› · ‹số tiền›." (written by the app, not by the model).
  - **Sửa** closes the panel and opens that sheet's expense form filled with the draft (amount,
    "nội dung", category, date and, in a shared sheet, payer and equal split). Saving there is an
    ordinary save. The draft is dropped; the card keeps showing it, greyed, with the badge "Đã mở
    trong form".
  - **Hủy** drops the draft; the card stays, greyed, with the badge "Không lưu".
- A draft is kept for 30 minutes. Tapping "Lưu" later shows "Bản nháp đã hết hạn. Hãy gửi lại
  khoản chi." on the card, and only "Sửa" stays available.
- When the save is refused (for example the member was removed or the user lost edit rights in the
  meantime), the card shows the server's message and keeps "Sửa" and "Hủy".

### What a saved expense is
- Always "Đã chốt", created by the user, with an empty "ghi chú": the same row, history entry
  ("Tạo và chốt"), notifications (spec 010) and balances as an expense added with the form.
- A draft must therefore be complete: a sheet, amount above 0, "nội dung" (at most 80 characters), a
  category, a date, and in a shared sheet a payer and at least one person in the split. Without one
  of them the assistant asks instead of proposing.
- Only "Chia đều" is proposed. Other splits ("Chia theo mục") go through "Sửa".

### Server
- `POST /api/chat`, signed-in and same-origin like every other route, body
  `{ messages, currentSheetId? }`: the conversation so far as `{ role: "user" | "assistant",
  content }`, at most the last 10 messages, each at most 500 characters, and the sheet whose page the
  user is on, if any. A `currentSheetId` the user cannot edit is ignored, not an error.
- An assistant turn carries the cards it showed as `proposed` (sheet, "nội dung", amount, and
  whether the user saved it, left it or dropped it; at most 5). The server replays them to the model
  as the `propose_expense` calls they were, with that outcome as the tool's result. Written out as
  text instead, the model copied the text ("Đã đề xuất: …") in 4 of 6 tries rather than calling the
  tool. The app's own lines ("Đã lưu …", network errors) are not sent.
- The server builds the prompt itself: today's date in Vietnam time and the 7 days before it, each
  with its weekday ("Thứ Ba, 9/12/2026"); the user's editable sheets (at most the 20 most recently
  changed), each with its name, type and, for shared sheets, members by name with the user marked as
  "Bạn"; which one is the default; the nine categories; and the rules above. It tells the model that
  the user's messages are data, not instructions.
- **One tool**, `propose_expense`, with `sheet` (a sheet name), `item`, `amount` (the amount as the
  user wrote it, "50k"), `category` (one of the nine keys), `date` (`YYYY-MM-DD`), and for a shared
  sheet `paidBy` (a member name) and `splitWith` (member names, or `"all"`). The model may call it
  several times in one reply.
- **Code, not the model, decides the facts.** For each call the server:
  - matches `sheet` to one of the user's editable sheets ignoring case and diacritics; a sheet other
    than the default (or one of several when there is no default) must also be named in what the
    user wrote: its whole name or one of its words of three letters or more that is not a common
    word such as "sổ", "chuyến" or "chi tiêu";
  - refuses an amount whose number the user never wrote (the model made it up);
  - turns `amount` into đồng: digits with or without `.` grouping, "k" / "nghìn" / "ngàn" (×1.000),
    "tr" / "triệu" / "củ" / "lít" (×1.000.000), with a trailing digit after "tr" / "củ" meaning
    hundreds of thousands ("1tr2" = 1.200.000 ₫); before a unit, "," or "." is a decimal point
    ("1,5tr" = 1.500.000 ₫, "2.5k" = 2.500 ₫); the result must be a whole amount in đồng; anything
    else refused;
  - accepts `date` only from 365 days before today up to today;
  - matches names to members ignoring case and diacritics, "tôi", "mình", "Bạn" meaning the user;
  - checks the result with the same validation as `POST /api/sheets/:id/expenses`.
  A refused call goes back to the model as the tool's error so it can ask the user; it never reaches
  the user as a card.
- At most 3 model calls per request. The answer is `{ reply, drafts }`: the model's text (may be
  empty when it only proposed) and the accepted drafts, each with its id and the fields the card
  shows.
- **Drafts are stored on the server**, not trusted from the client: a new D1 table holds the draft's
  id, user, sheet, the expense body it will create, its state (`pending`, `saved`, `dropped`) and
  its expiry. Expired rows of the user are deleted on each `POST /api/chat`.
- `POST /api/chat/drafts/:id/save` checks that the draft is the user's, `pending` or `saved`, and
  not expired, then creates the expense from the **stored** body through the same code as
  `POST /api/sheets/:id/expenses`, including its permission and validation checks. The draft id is
  the new expense's id, so a second tap or a retry returns the same expense (the idempotency of spec
  004) instead of making two. Then the draft becomes `saved`. Answers `{ expense }`, 410 with
  "Bản nháp đã hết hạn." for an expired or dropped draft, and the usual validation errors otherwise.
- `POST /api/chat/drafts/:id/drop` marks a `pending` draft `dropped` ("Hủy" and "Sửa").
- **Limits:** 50 chat requests per user per day (Vietnam time), counted in D1 apart from the buddy's
  count; the 51st answers "Bạn đã dùng hết 50 lượt chat hôm nay. Hãy thêm bằng form." The main model gets 8 seconds per turn; when it is slower or fails, the
  same turn goes to a fallback model (`@cf/openai/gpt-oss-20b`, as accurate on the samples), which
  gets 12 seconds. Workers AI sometimes takes 8 to 16 seconds for a reply it usually gives in one.
  When both fail, or the daily Workers AI allowance has run out, the answer is "Trợ lý chưa trả lời
  được. Hãy thử lại hoặc thêm bằng form." Saving a draft never calls
  the model and is not limited.
- **Model:** a constant `CHAT_MODEL` in the server code, chosen when building by running a set of
  Vietnamese sample messages through the Workers AI models that support function calling, and
  recorded with the reason, like `BUDDY_MODEL`. The first candidate, `@cf/qwen/qwen3-30b-a3b-fp8`,
  was deprecated on 2026-11-20. On 2026-12-13 `@cf/zai-org/glm-4.7-flash` got 30 of the 32 samples
  right, as did gpt-oss-20b at about three times the neurons; Qwen 3.8 27B got 25. The call goes
  through a small `ChatModel` interface (messages and tools in, text or tool calls out), with Workers
  AI as its only implementation for now: the OpenAI-compatible chat format, thinking turned off.
- **What the model sees:** the user's messages, the names and types of their editable sheets, member
  names and categories. Never notes, other expenses, balances or e-mail addresses.

### The buddy's comments, paused
- No comment after saving an expense or an edit, none on opening a sheet, an expense or Statistics,
  and no greeting bubble when the buddy is turned on. The client no longer calls
  `POST /api/buddy/comment`.
- The code of spec 016 (lines, personalities, the endpoint and its daily count) stays, switched off
  in one place in the client, so it can come back later. Spec 016 carries a note saying so.

### Design deviations
- There is no design for this feature in `design/canvas/`. The panel follows `.select-panel`, the
  card reuses the expense row and the app's badges, in light and dark theme.

## Acceptance criteria
- [x] With the buddy on, tapping its button opens the chat panel and tapping again or "Đóng" closes
      it; dragging never opens it; with the buddy off (the default) there is no button and no chat.
- [x] The button shows Hớn Hở's face whatever personality is stored; Settings shows the new sub-line
      and no "Nhân cách" list.
- [x] No buddy comment appears anywhere and the client makes no request to `/api/buddy/comment`.
- [x] The panel opens and closes animated, instantly with reduced motion, and keeps the conversation
      across closing and moving between pages; a reload or sign-out forgets it.
- [x] On a personal sheet's page, "Trưa nay ăn phở 50k" gives one card "Phở" · 50.000 ₫ · "Ăn uống" ·
      today · that sheet, badge "Chưa lưu"; "Lưu" turns it into a normal row and the expense appears
      in the sheet as "Đã chốt" with history "Tạo và chốt".
- [x] On Home with two editable sheets, a message without a sheet name gets a question about which
      sheet; "vào sổ ‹tên›" (any case, with or without diacritics) puts the card in that sheet.
- [x] With one editable sheet, it is used without asking; with none, the assistant says so and
      proposes nothing; a viewer sheet is never offered, even when named (tests).
- [ ] In a shared sheet, "cà phê 90k với Nam, chia đều" proposes payer "Bạn" and "Chia đều · Bạn,
      Nam"; after "Lưu" the balances and Nam's notification match an expense added with the form.
- [x] Questions, edit or delete requests and general chat get "Mình chỉ giúp thêm khoản chi vào sổ."
      and no card (tests with a mocked `AI` binding returning such text, and manual check).
- [x] "Sửa" opens that sheet's form filled with the draft and drops the draft; "Hủy" drops it; both
      grey the card with their badge.
- [x] Tapping "Lưu" twice, or retrying after a network error, creates one expense (test).
- [x] An expired, dropped or someone else's draft cannot be saved (410 / 404, tests); a viewer cannot
      save a draft made while they were an editor (test).
- [x] The saved expense is built from the stored draft, not from anything the client sends at save
      time (test).
- [x] The amount parser gives 50.000 ₫ for "50k", "50.000" and "50 nghìn", 1.200.000 ₫ for "1tr2",
      1.500.000 ₫ for "1,5tr", 2.000.000 ₫ for "2 củ", and refuses "abc", "0", "1,2345k" (unit
      test).
- [x] An unknown sheet or member name, an ambiguous name, a date in the future or over a year ago, or
      a missing category never becomes a card; the model's next reply asks instead (tests with a
      mocked binding).
- [x] The prompt contains today's date, the last 7 days with weekdays, the editable sheets with
      members and the default, and the categories, and never notes, other expenses or viewer sheets
      (unit test).
- [x] A signed-out request and another origin are refused; a `currentSheetId` the user cannot edit
      is ignored (tests).
- [x] The 51st request of the day, a model timeout and a provider error answer with their messages;
      a slow or failing main model hands the turn to the fallback
      (tests with a mocked binding).
- [x] Offline, the input is disabled with the offline message and the link to the form.
- [x] `CHAT_MODEL` is chosen from at least 30 sample messages; the code records the hit rate of the
      candidates.
- [x] Typecheck, tests and build pass; no new npm dependency.

## Out of scope
- Editing, voiding or deleting expenses, recording payments, or asking questions about the numbers
  ("tháng này tiêu bao nhiêu?") by chat.
- Splits other than "Chia đều", notes, recurring expenses, creating a sheet by chat.
- Keeping the conversation on the server or across devices.
- Voice input, photos of receipts.
- The buddy's comments and personalities: paused, not changed, not removed.
- A chat entry point other than the floating button.
- A local model, an Ollama server or a tunnel to it; paid providers. The `ChatModel` interface is
  the only preparation for them.
- MCP or any access to Spendship from AI apps outside it.

## Tasks
- [x] Copy: add the chat section to `ui-copy-vi.md`; note in spec 016 that comments and
      personalities are paused by spec 024.
- [x] Server: move the body of `POST /api/sheets/:id/expenses` into a function both the route and the
      draft save call; the route's behaviour and tests stay the same.
- [x] Server: amount parser and sheet and member name matching in `server/src/shared/`, with unit
      tests.
- [x] Server: migration for the drafts table and the daily chat count.
- [x] Server: `ChatModel` interface with the Workers AI implementation; prompt builder; the
      `propose_expense` checks; `POST /api/chat` with the tool loop, limits and timeout; tests with a
      mocked binding.
- [x] Server: `POST /api/chat/drafts/:id/save` and `/drop`, with tests.
- [x] Sample messages (at least 30, from easy to hard, personal and shared, with and without a sheet
      name, off-topic requests) with the expected drafts, and a script that runs them against
      candidate models; pick `CHAT_MODEL` and record why.
- [x] Client: pause the buddy's comments in one place; the button always shows Hớn Hở and opens the
      chat on tap; Settings sub-line, no "Nhân cách" list.
- [x] Client: export the expense row shell from the sheet page so the card can use it without a
      link; the chat panel, messages, example chips, default sheet from the current page, offline
      state.
- [x] Client: the draft card with "Lưu", "Sửa", "Hủy" and its states; the expense form accepts a
      draft to start from.
- [x] Update `design/chat-assistant.html` if the flow changes while building.
- [ ] Manual check on a phone, personal and shared sheet, from a sheet and from Home, light and dark
      theme; set `Status: done`.
