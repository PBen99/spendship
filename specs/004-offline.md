# 004 – Offline use and pending sync

Status: done

## Goal
Expenses are often noted where the connection is bad: on a trip, in a basement shop, abroad. Today
the app shows "Không kết nối được Spendship…" and loses the moment. With this spec the installed
app keeps the user's sheets on the device, opens and shows them without a connection, and lets the
user add expenses offline. Those expenses wait on the device and sync by themselves when the
connection comes back.

Offline the user can only add expenses and change the ones still waiting. Changing anything the
server already has stays online-only, so two people can never change the same expense at the same
time. Spec 011 later lets saved expenses be edited offline too, and resolves edits that meet.

Designs: `AddExpense.dc.html` (offline note), and the parts left out by earlier specs: the
Synced / Pending sync pill and "Chờ đồng bộ" count on `Home.dc.html`, the pending row and chip on
`SheetDetail.dc.html`, the note on `SheetList.dc.html` and `SheetEmpty.dc.html`, the pending
sentences on `Statistics.dc.html` / `StatsEmpty.dc.html`, and the "Ngoại tuyến & đồng bộ" section on
`Settings.dc.html`.

## Behaviour

### What is kept on the device
- While signed in and online, the app keeps a copy of what it reads: the user, Home's summary, the
  sheets list, and for **every** sheet of the user its details, participants and the expenses of
  the current month. Months, expenses and statistics the user opens are kept too. Nobody chooses
  sheets; Settings only shows how many are kept.
- The copy is refreshed whenever the app reads the same data online. A sheet the user no longer
  has (deleted, left, removed) disappears from the device at the next refresh of the sheets list.
  Statistics of the current month (all sheets) are kept too.
- The copy belongs to the signed-in user. Signing out deletes it (see below).

### Opening the app offline
- A user who was signed in opens the installed app without a connection and lands on Home as
  usual, showing the copy on the device. Every page that has a copy shows it; a page with no copy
  (a month never opened, another user's link) shows the existing offline error.
- Spec 001 is unchanged for signed-out users: signing in or signing up needs a connection.
- The app counts as offline when the browser says so or when a request to the server fails for
  lack of a connection. It counts as online again after the next request that gets an answer.

### Adding expenses offline
- "Thêm khoản chi" works offline in every sheet where the user may add expenses (owner or editor,
  spec 009; private sheets as before). The form is the same, with this note above the amount while
  offline: "Bạn đang ngoại tuyến. Khoản chi được lưu trên thiết bị này và sẽ đồng bộ khi có mạng
  lại."
- The form checks the fields as online. Splitting (spec 006) uses the participants kept on the
  device. "Lưu nháp" and "Lưu khoản chi" both work; the expense is saved on the device with that
  status, and the app goes back to the sheet as after an online save.
- The client gives each new expense its id, so saving the same expense twice (retry, slow
  connection) never makes two.
- Online, saving works as today. If the request fails for lack of a connection, the expense is
  kept on the device instead of showing an error, as if it had been saved offline.

### Pending expenses
- An expense saved on the device but not yet on the server is **pending** ("chờ đồng bộ").
- In the sheet, a pending expense sits in its day like any other, with the badge "Chờ đồng bộ"
  and the sub-line "‹danh mục› · lưu trên thiết bị này". The month card shows a chip
  "‹n› chờ đồng bộ" while the month has pending expenses.
- Pending expenses are **not** in any total, balance or statistic until they are synced. Home's
  month card shows the pill "Chờ đồng bộ" and the count of pending expenses under "Chờ đồng bộ";
  with none pending, the pill says "Đã đồng bộ" and the count is hidden.
- Statistics adds to its note: "Xem trước ‹n› thay đổi chờ đồng bộ: ‹tổng›, chưa được tính." when
  the month has pending Ready expenses, and its empty state says "Thống kê chỉ tính khoản đã chốt.
  Khoản nháp và thay đổi đang chờ đồng bộ không được tính."
- Tapping a pending expense opens its edit form (there is no history yet). The user can change it
  and save again, still on the device, or remove it with "Bỏ khoản chi" (confirm "Bỏ khoản chi
  này?" / "Khoản chi chưa được đồng bộ sẽ bị xóa khỏi thiết bị này." with "Bỏ" and "Giữ lại").
- Everything else about expenses, sheets, members, payments, invites and settings needs a
  connection: trying it offline shows the existing offline error, and nothing is kept for later.

### Syncing
- The app sends pending expenses, oldest first, when it starts, when it comes back online, when it
  comes back to the foreground, and right after a save while online. No background sync while the
  app is closed.
- A pending expense the server accepts becomes a normal expense: the badge goes, it counts in
  totals, and its history starts with its creation by the user.
- If the server refuses one (for example the sheet was deleted, the user lost the right to add,
  a participant in its split was removed, or a Ready expense no longer balances), it stays on the
  device with the badge "Không đồng bộ được" instead. Its edit form shows the server's message
  above the fields. The user can fix it and save again, or remove it with "Bỏ khoản chi". If the
  sheet is gone, only "Bỏ khoản chi" is offered, and the expense is listed under the sheets list
  since it has no sheet to show it in. Other pending expenses keep syncing.
- The message is the server's field message when there is one, otherwise "Sổ này không còn hoặc
  bạn không còn trong sổ." (`404`), "Bạn không còn quyền thêm khoản chi vào sổ này." (`403`) or
  the generic failure text. A server failure (`5xx`) is not a refusal: the expense waits.
- If the session has ended (`401`), pending expenses stay on the device. They sync after the same
  user signs in again.

### Sheets list, Settings, sign out
- While offline, the sheets list shows under the list: "Sổ trên thiết bị này dùng được khi ngoại
  tuyến. Thay đổi sẽ đồng bộ khi có mạng lại." An empty sheet shows "Thêm khoản chi đầu tiên của
  bạn. Khoản chi được lưu trên thiết bị này kể cả khi ngoại tuyến."
- Settings gains the section "Ngoại tuyến & đồng bộ" between "Chung" and "Tài khoản":
  - "Trạng thái đồng bộ": "Đã đồng bộ ‹thời gian› trước" (time of the last successful sync or
    refresh; "Đã đồng bộ vừa xong" under a minute); "‹n› thay đổi chờ đồng bộ" when some are pending;
    "Ngoại tuyến" when offline with nothing pending.
  - "Sổ trên thiết bị này": the number of sheets kept. Neither row opens anything.
- "Đăng xuất" with pending or unsynced expenses asks first: "Đăng xuất?" / "Còn ‹n› khoản chi chưa
  đồng bộ. Đăng xuất sẽ xóa chúng khỏi thiết bị này." with "Vẫn đăng xuất" (danger) and "Hủy"
  (focused). With nothing pending it signs out as today. Signing out always deletes the copy and
  pending expenses on the device.

## Acceptance criteria
- [x] Signed in and online, then offline: the installed app opens on Home and shows Home, the
      sheets list, every sheet's current month, and pages opened before, from the device.
- [x] Offline, a page with no copy shows the existing offline error; signing in and signing up
      still need a connection.
- [x] Offline, an owner or editor adds a Draft and a Ready expense (with a split on a shared
      sheet); a viewer cannot open "Thêm khoản chi". The form shows the offline note.
- [x] A pending expense shows "Chờ đồng bộ" in its sheet, the month chip and Home's pill and count
      follow, and no total, balance or statistic includes it.
- [x] A pending expense can be edited and removed on the device; nothing else can be changed
      offline, and trying shows the offline error.
- [x] Back online, pending expenses sync without user action, oldest first, and then count like
      any other expense; sending the same one twice creates one expense.
- [x] A refused expense shows "Không đồng bộ được" and the server's message; it can be fixed and
      synced, or removed; the others still sync.
- [x] A save that fails for lack of a connection while online is kept as pending, not lost.
- [x] Settings shows sync status and the number of sheets kept; the sheets list and empty sheet
      show the offline sentences.
- [x] Signing out with pending expenses asks first; signing out always clears the device copy; a
      different user signing in on the device sees none of the previous user's data.
- [x] `POST /api/sheets/:id/expenses` with a client `id` is idempotent for the same user and
      sheet and answers `409` for an id used elsewhere; without `id` it behaves as before.
- [x] Every screen matches its `design/canvas` counterpart in layout and copy, in light and dark
      theme; spec 002, 003 and 012 deviations about offline parts are removed.
- [x] Typecheck, tests and build pass; the service worker still denies `/api/*` to the SPA shell.

## Out of scope
- Editing, confirming, voiding or deleting expenses the server already has, while offline; and
  resolving edits made at the same time (spec 011).
- Offline changes to sheets, members, payments, invites, payment info or settings.
- Choosing which sheets to keep, a size limit, or a manual "sync now" button.
- Background sync while the app is closed; push notifications (spec 010).
- Offline use of read-only links (spec 008) and of the invite pages (spec 009).

## Data model and API
- No migration. `POST /api/sheets/:id/expenses` accepts an optional `id` (UUID). If an expense
  with that id already exists, was created by the same user in the same sheet, the server answers
  `200` with it and changes nothing; any other existing use of the id answers `409`. Without `id`
  the server makes one, as today.
- The client keeps its copy and pending expenses in IndexedDB, keyed by user id. Reads go through
  the existing `useApi` cache: answer from the server when possible, otherwise from the device.

## Tasks
- [x] Server: optional client `id` on expense create, idempotent as above, with tests.
- [x] Client store: IndexedDB copy of API reads per user; offline detection; cleared on sign out.
- [x] Prefetch every sheet's details and current month after the sheets list loads online.
- [x] App start offline from the stored user.
- [x] Pending expenses: save on device (offline or failed online save), show in sheet, Home pill and
      count, month chip, Statistics sentences; edit and remove.
- [x] Sync queue: triggers, order, accept, refuse ("Không đồng bộ được"), `401`.
- [x] Settings section, sheets list and empty-sheet sentences, sign-out confirmation.
- [x] Remove the offline deviations from specs 002, 003 and 012; add copy to `ui-copy-vi.md`.
- [x] Manual check on an iPhone in flight mode; set `Status: done`.
