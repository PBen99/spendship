# 023 – Recovery screen instead of a white screen

Status: in progress

## Goal
In the installed app on iPhone, switching to another tab sometimes leaves a white screen. Closing
and reopening the app does not help; only removing the home-screen app and adding it again does,
because that also wipes what the app keeps on the device. The browser never shows it: Safari tabs
lose their stored data after a few days without use, installed apps keep it.

What the app keeps on the device (spec 004) and renders before the fresh answer arrives is the
likely cause: one stored answer the current code cannot render crashes the whole app, and it crashes
again on every start. The same white screen follows when the code itself cannot load (a broken
service worker cache). The app never shows a white screen for either: it shows what went wrong and
a way out that keeps the user's pending expenses.

## Behaviour
- When a page fails while rendering, the app shows a recovery screen instead of nothing: title
  "Spendship gặp lỗi", text "Ứng dụng không mở được trang này. Hãy tải lại. Nếu vẫn lỗi, xóa dữ
  liệu tạm trên thiết bị này: khoản chi chờ đồng bộ vẫn được giữ.", the error text under
  "Chi tiết lỗi" (folded), and two buttons:
  - "Tải lại": opens the app again at Home.
  - "Xóa dữ liệu tạm và tải lại": deletes the stored page answers (`r|…` in IndexedDB), the service
    worker's caches and the service worker itself, then opens the app again at Home. The signed-in
    user, pending expenses and the last sync time stay. Online, the user stays signed in and every
    page loads fresh.
- When the app's code does not start within 8 seconds of loading (nothing rendered at all), the page
  shows "Spendship không tải được." with the button "Xóa dữ liệu tạm và tải lại", which does the
  same without needing the app's code.
- Nothing else changes: the recovery screen appears only after a failure.

## Acceptance criteria
- [x] A page that throws while rendering shows the recovery screen with the error text, not a white
      screen.
- [x] "Xóa dữ liệu tạm và tải lại" removes every `r|` entry, every Cache Storage cache and the
      service worker registration, keeps `user`, `p|…` and `s|…`, and lands on Home signed in.
- [ ] "Tải lại" opens Home.
- [x] With the main script failing to load, the plain fallback appears after 8 seconds and its
      button clears caches and the service worker and reloads.
- [x] A normal start never shows either screen.
- [x] Typecheck, test and build pass; no new dependency.

## Out of scope
- Sending error reports to the server.
- Finding which stored answer broke on the reporter's phone: the error text on the screen is there
  so the next report names it.

## Tasks
- [x] Copy in `ui-copy-vi.md`.
- [x] `recovery.tsx`: clear stored page answers, caches and the service worker, then reload.
- [x] Root error boundary in `App.tsx` showing the recovery screen.
- [x] Start-up watchdog in `index.html` with the plain fallback.
- [ ] Check both screens in the preview; set `Status: done` after a check on iPhone.
