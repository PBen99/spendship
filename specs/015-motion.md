# 015 – Motion

Status: done

## Goal
The app changes screens and states abruptly, which makes it feel less polished than a native app.
Short, quiet animations make page changes, dialogs, taps and new numbers easier to follow without
slowing anyone down.

## Behaviour
- **Page changes.** Each page has a level: the bottom navigation tabs (Home, `/sheets`, `/stats`)
  are level 0, and every other page sits one level below the page it is opened from (a sheet 1, an
  expense 2, editing it 3; `/settle` and `/payment-info` 1). Moving to a deeper page slides the new
  page in from the right; moving to a shallower page slides back from the left; moving between pages
  at the same level cross-fades, so switching tabs cross-fades. The bottom navigation and the
  floating "add" button stay in place. Changing only the query string (month, filters, search)
  does not animate. Uses the View Transitions API; browsers without it change pages instantly, as
  today. When the browser already animated a back/forward gesture itself (iOS swipe back), the app
  does not add a second animation.
- **Pages slide in with their content.** A page already opened in this session shows the last data
  it loaded at once and loads fresh data in the background, so going back or switching tabs slides
  in a full page instead of "Đang tải…" (on a slow mobile connection the data otherwise arrives
  after the slide). A page opened for the first time still shows "Đang tải…". Edit forms (sheet,
  expense, payment info) and the invite dialog always load fresh data, since they fill their fields
  once. The kept data lives in memory only and is dropped on sign-out and when the session ends.
- **Dialogs.** The backdrop fades in and the dialog rises and scales up slightly. Closing the dialog
  from inside it (Escape, a click outside, the cancel button of a confirmation, a "Đóng" button)
  plays the reverse before it disappears. A dialog closed by the page itself after an action succeeds disappears
  at once.
- **Press feedback.** Buttons, list rows, chips, quick actions, the bottom navigation and the
  floating button shrink slightly while pressed, on iPhone too (iOS Safari needs a touch listener
  on the page before it applies `:active`).
- **Lists.** Rows of the sheet, expense, transfer, history, category and member lists fade and
  rise into place when they first appear, one after another (the first eight are staggered).
  Rows already on screen do not animate again when data refreshes. Rows that arrive with a page
  change (a page already opened, shown at once) come in with the page's slide or fade and do not
  rise again afterwards; on iOS Safari their entrance would otherwise play after the page change
  as a flash.
- **Amounts.** The balance and trip total on a sheet, the month total on a sheet and the statistics
  total count from the old value to the new one when they change (for example after changing the
  month, or coming back after adding an expense). The first time an amount is shown in a session it
  appears directly; after that it counts from the last value shown, even if the page reloaded it.
  Screen readers get the final value only.
- **Dropdowns and expandable lists** (added with spec 018). Anything that opens below or over a
  control animates both ways, opening and closing, in about 250 ms, and its chevron turns with it:
  - a list that opens inside the page (theme picker, the buddy's personalities) unfolds and folds
    with the `Collapse` component: the height grows from zero and the content fades and slides in by
    a few pixels, so the rows below move smoothly instead of jumping;
  - a panel that floats over the page (bank dropdown, `.select-panel`) unrolls from its field down
    and rolls back up, with a fade.
  Neither is mounted and unmounted on the spot: it stays in the page while closed, marked `inert`
  so Tab and screen readers skip it, and the closing animation plays before it is hidden.
- Everything above is turned off when the device asks for reduced motion.
- No new UI copy.

## Acceptance criteria
- [x] Opening an expense from a sheet slides forward; going back slides back; switching bottom
      tabs cross-fades; the bottom navigation does not move during either.
- [x] Changing the month on a sheet does not animate the page, but the month total counts to the new
      value.
- [x] A confirmation dialog animates in, and animates out when cancelled or dismissed with Escape.
- [x] Pressing a button or a row gives visible press feedback.
- [x] List rows fade in on first display and not again when the tab regains focus.
- [x] Going back to a page or switching to a tab already opened shows its content at once while
      fresh data loads, even on a slow connection; edit forms always load fresh data.
- [x] Press feedback shows on iPhone.
- [x] With "reduce motion" on, no animation runs and amounts show their final value at once.
- [x] Typecheck and build pass; no new dependency.

## Out of scope
- Shared-element transitions (for example a row morphing into its detail page).
- Swipe gestures, pull to refresh, skeleton loaders.
- Animating dialogs that pages close themselves.

## Tasks
- [x] Page transitions in `router.tsx` (direction by the page levels in `App.tsx`'s route table,
      skip query-only changes and UA-animated history navigations), CSS for the slide and fade,
      fixed nav and FAB.
- [x] Dialog enter and exit animation in `Dialog`; `DialogClose` for close buttons inside it.
- [x] Press feedback and staggered list entrance in `styles.css`.
- [x] `AnimatedMoney` component; use it for the four amounts above.
- [x] Keep each GET answer in memory in `useApi` (`fresh` for forms), cleared on sign-out and 401;
      a passive `touchstart` listener in `main.tsx` for `:active` on iOS.
- [x] Reduced-motion: CSS rule covers view transitions; `AnimatedMoney` jumps to the value.
