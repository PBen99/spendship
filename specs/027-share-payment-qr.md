# 027 – Share the payment QR as an image

Status: in progress

## Goal
The user's own VietQR code (spec 007) is only drawn on screen: to send it to someone they have to
take a screenshot and crop it. This spec lets them share it, or save it, as an image in one tap.

## Behaviour
- **Where.** Under the QR preview on "Thông tin thanh toán", and in the card "Thông tin thanh toán
  của bạn" on "Thanh toán" (only when the user has payment info), a small secondary button.
- **Label.** "Chia sẻ mã QR" (share icon) when the browser can share image files: it opens the
  device share sheet with the image. Otherwise "Tải ảnh mã QR": it downloads the image. Closing the
  share sheet is not a failure; any other failure shows "Không chia sẻ được ảnh. Hãy thử lại." under
  the button.
- **The image.** A PNG, drawn on the device (nothing is uploaded): the VietQR code without an
  amount, dark on white, and under it, centred, the bank name, the full account number and the
  account name, so whoever receives it can also type the details. File name `ma-qr-thanh-toan.png`.
- On "Thông tin thanh toán" the image follows the preview (the values in the form, saved or not);
  the account name line is left out while that field is empty.
- "Chia sẻ tóm tắt" keeps attaching the bare QR image, as before.

## Acceptance criteria
- [x] With payment info, "Thanh toán" and "Thông tin thanh toán" show the button; without it, neither does.
- [x] Where file sharing exists, the button opens the share sheet with a PNG holding the code and
      the three lines; cancelling shows no error.
- [x] Where it does not, "Tải ảnh mã QR" downloads the same PNG.
- [ ] The shared code scans in a banking app to the right bank and account.

## Out of scope
- An amount or note in the shared code (that stays on "Mã QR" of a transfer).
- Sharing other members' QR codes.

## Tasks
- [x] `qrPng` takes optional caption lines; a `ShareQrButton` in `client/src/qr.tsx`.
- [x] The button on "Thông tin thanh toán" and on the "Thanh toán" card; UI copy in `ui-copy-vi.md`.
- [ ] Check in the browser (share and download paths); set `Status: done` after a banking-app scan.
