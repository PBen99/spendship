# 017 – No web menus on long press

Status: in progress

## Goal
In the installed app on iPhone, holding a finger on a row, a button or the bottom navigation opens
the browser's link menu (preview, open in new tab, copy link), and holding on text selects it with a
magnifier. Both make the app feel like a web page instead of an app. The app turns them off
everywhere; text that people need to copy gets its own copy button instead.

## Behaviour
- Holding a finger on anything in the app (links, buttons, rows, images, plain text) opens no
  browser menu or link preview.
- Text cannot be selected by holding or dragging, anywhere in the app.
- Text fields (`input`, `textarea`) keep working as usual: typing, selecting, moving the cursor,
  and the system paste menu.
- Taps, press feedback, scrolling and navigation are unchanged.
- Places where users need to copy something use a dedicated copy button (as the share link and
  invite link already do), never text selection.
- Holding then moving a finger does not lift a link or image out of the page: iOS drag and drop
  (the floating preview showing the URL) is off everywhere. The app has no drag-and-drop feature.
- Done in CSS plus one document-level `dragstart` listener; no new UI copy.

## Acceptance criteria
- [x] On iPhone (installed PWA and Safari), holding a sheet row, an expense row, a bottom tab or a
      button shows no link menu or preview, and a normal tap still opens it.
- [x] Holding or dragging over plain text (titles, amounts, notes) selects nothing.
- [x] In a text field, text can still be typed, selected and pasted.
- [x] Existing copy buttons still copy.
- [ ] On iPhone, holding a bottom tab, a sheet row or a button and then moving the finger lifts
      nothing and shows no URL; scrolling still works.
- [x] Typecheck and build pass; no new dependency.

## Out of scope
- Right-click menus on desktop.
- Adding new copy buttons; a place that turns out to need one gets its own change.

## Tasks
- [x] Global rule in `styles.css`: `-webkit-touch-callout: none` and `user-select: none`, with
      `input` and `textarea` set back to selectable; drop the now-duplicate properties on `.buddy`.
- [x] Check on iPhone-sized preview and in a text field.
- [x] Manual check of the long-press criterion on an iPhone; set `Status: done`.
- [x] Turn off dragging: `-webkit-user-drag: none` on `a` and `img` in `styles.css`, and a capture
      `dragstart` listener in `main.tsx` that cancels drags outside text fields.
- [ ] Manual check of the drag criterion on an iPhone.
