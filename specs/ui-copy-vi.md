# UI copy (Vietnamese)

The app's interface is in Vietnamese only and handles one currency, VND. Repo documents stay in
English; every text a user sees (UI, validation and error messages from the API, page title) uses
the wording below. Specs quote UI copy in Vietnamese. When a new spec needs a term that is not
here, add it here first.

## Money and dates
- Amounts: grouped with `.`, symbol `₫` after a space: `4.280.000 ₫`, `0 ₫`. No decimals.
  Input accepts digits with or without `.` grouping (`48000`, `48.000`).
- Weekdays (short): CN, T2, T3, T4, T5, T6, T7. Long: Chủ nhật, Thứ Hai, Thứ Ba, Thứ Tư,
  Thứ Năm, Thứ Sáu, Thứ Bảy.
- Months: "tháng 11" inside a sentence, "Tháng 11" at the start of a label.
- Day header in a list: "Hôm nay · 29/11", "T7 · 28/11", another year "T2 · 3/11/2025".
- Long date: "Thứ Ba, 3/11/2026". History time: "Hôm nay · 9:41", "3/11 · 18:20".
- Percent: "−8%", "+12%", "0%", "—" when there is nothing to compare.

## Core terms
| English (code, specs) | Vietnamese (UI) |
|---|---|
| sheet / sheets | sổ |
| expense | khoản chi |
| item (what was paid for) | nội dung |
| amount | số tiền |
| category | danh mục |
| date | ngày |
| note | ghi chú |
| Draft | Nháp |
| Ready | Đã chốt |
| Void | Đã hủy |
| Private | Riêng tư |
| participant / member | thành viên |
| split | chia tiền |
| settle up | thanh toán |
| balance | số dư |
| statistics | thống kê |
| notifications | thông báo |
| settings | cài đặt |
| invite | mời |
| read-only link | liên kết chỉ xem |
| pending sync | chờ đồng bộ |
| offline | ngoại tuyến |
| shared sheet (type) | Chung |
| owner / editor / viewer | Chủ sổ / Người chỉnh sửa / Người xem |
| record payment | Ghi nhận thanh toán |
| bank transfer / cash | Chuyển khoản / Tiền mặt |
| split equally / by item | Chia đều / Chia theo mục |
| split so far / remaining / over | Đã chia / Còn lại / Thừa |
| theme (light / dark / system) | Giao diện (Sáng / Tối / Theo hệ thống) |
| resolve conflict / your version | Xử lý xung đột / Bản của bạn |
| revoke link | Thu hồi liên kết |
| claim your spot | Nhận lại chỗ |
| I have an invitation | Tôi có lời mời |
| month chip (short) | Th7, Th8 … Th11 |
| notification groups | Hôm nay / Hôm qua / Trước đó |

## Categories
Food = Ăn uống, Groceries = Đi chợ, Transport = Đi lại, Home = Nhà cửa, Stay = Lưu trú,
Fun = Giải trí, Shopping = Mua sắm, Health = Sức khỏe, Other = Khác.

## Navigation and common
- Bottom navigation: Trang chủ, Sổ, Thống kê, Bạn bè (spec 019), Cài đặt.
- Back: "Quay lại". Loading: "Đang tải…". Retry: "Thử lại". Save changes: "Lưu thay đổi".
- Offline: "Không kết nối được Spendship. Kiểm tra mạng rồi thử lại."
- Other failure: "Đã có lỗi. Hãy thử lại."
- Not found: title "Không tìm thấy", text "Sổ hoặc khoản chi này không tồn tại.", button "Về trang chủ".
- Sign out: "Đăng xuất". Account menu (label): "Menu tài khoản".
- Aria labels: main navigation "Điều hướng chính", month card "Tháng này", category chips
  "Lọc theo danh mục", sheet picker "Sổ".
- Load errors: "Không tải được tóm tắt của bạn.", "Không tải được danh sách sổ.",
  "Không tải được sổ này."

## Accounts (spec 001)
- Sign in page: title "Đăng nhập", button "Đăng nhập", link "Chưa có tài khoản? Đăng ký".
- Sign up page: title "Tạo tài khoản", subtitle "Theo dõi chi tiêu của bạn và chia sổ với bạn bè.",
  button "Tạo tài khoản", link "Đã có tài khoản? Đăng nhập".
- Fields: "Tên hiển thị" (placeholder "Tên người khác nhìn thấy"), "Tên người dùng",
  "Email (không bắt buộc)", "Mật khẩu", "Nhập lại mật khẩu" (error "Mật khẩu nhập lại không
  khớp."). Show / hide password: "Hiện mật khẩu" / "Ẩn mật khẩu".
- Google: "Tiếp tục với Google"; divider "hoặc".
- Google username page: title "Chọn tên người dùng", lead "Bạn đã đăng nhập bằng Google. Hãy chọn
  tên người dùng để bạn bè tìm thấy và mời bạn vào sổ của họ.", account line "· từ Google",
  suggestions "Gợi ý còn trống", button "Tiếp tục", link "Dùng tài khoản khác", back label
  "Quay lại đăng nhập".
- Placeholders: username "linh.tran", email "email@example.com".
- Wrong sign-in: "Tên người dùng hoặc mật khẩu không đúng." plus "Còn 3 lần thử." / "Còn 1 lần thử.";
  pause: "Tạm khóa đăng nhập vì sai quá nhiều lần. Thử lại sau 5 phút." (minutes left, rounded up).
  No hint under the password field: the message above the form is the only one.
- Field messages: "Nhập tên của bạn.", "Tối thiểu 3 ký tự.", "Tối đa 30 ký tự.",
  "Chỉ dùng chữ thường, số, dấu chấm và gạch dưới.", "@linh.tran đã có người dùng.",
  "@linh.tran dùng được." (availability), "Không dùng được." (unavailable, no reason given),
  "Nhập email hợp lệ.",
  "Email này đã được dùng cho tài khoản khác.", "Quá ngắn: tối thiểu 8 ký tự.",
  "Tối đa 200 ký tự.", "Tối đa 50 ký tự."
- Google refused: "Email Google này đã thuộc một tài khoản dùng mật khẩu. Hãy đăng nhập bằng tên
  người dùng và mật khẩu." Google failed: "Đăng nhập Google không thành công. Hãy thử lại."

## Sheets and expenses (spec 002)
- Home: "Chào mừng" (no sheets) / "Chào mừng trở lại"; card "Chi tiêu tháng 11", stats
  "Khoản đã chốt" and "So với tháng 10"; empty card "0 ₫" + "Tổng chi tiêu tháng sẽ hiện ở đây khi
  bạn thêm khoản chi."; quick actions "Thêm khoản chi", "Sổ mới"; section "Sổ của bạn", link
  "Xem tất cả"; empty state "Chưa có sổ nào" / "Sổ dùng để ghi các khoản chi. Hãy tạo một sổ riêng
  cho bạn." / button "Tạo sổ".
- Sheets list: title "Sổ", search "Tìm sổ", count "1 sổ" / "3 sổ", row sub-line "Riêng tư",
  amount note "tháng này", button "Sổ mới".
- Sheet form: titles "Sổ mới" / "Sửa sổ", field "Tên sổ", buttons "Tạo sổ" / "Lưu thay đổi",
  errors "Nhập tên sổ." / "Tối đa 50 ký tự.".
- Delete sheet (spec 015): button "Xóa sổ" on "Sửa sổ"; confirmation title "Xóa sổ ‹tên sổ›?",
  text "Mọi khoản chi, thành viên và thanh toán trong sổ sẽ bị xóa và không thể khôi phục.",
  buttons "Xóa" (danger) and "Giữ lại".
- Sheet detail: options button label "Tùy chọn sổ", search "Tìm theo nội dung hoặc ghi chú",
  chip "Tất cả", total label "Tổng tháng 11 · chỉ khoản đã chốt", arrows "Tháng trước" /
  "Tháng sau", Draft row "Đi chợ · chưa tính" (or "Chưa tính"), untitled "Không tên",
  empty "Chưa có khoản chi nào" / "Thêm khoản chi đầu tiên của bạn." / button
  "Thêm khoản chi đầu tiên", other empty month "Không có khoản chi nào trong tháng 9.",
  no match "Không có khoản chi phù hợp.", floating button "Thêm khoản chi".
- Expense form: titles "Khoản chi mới" / "Sửa khoản chi"; amount label "Số tiền (₫)"; fields
  "Nội dung" (placeholder "Bạn đã trả cho gì?"), "Ngày", "Danh mục", "Ghi chú (không bắt buộc)"
  (placeholder "Thêm ghi chú"); buttons "Lưu nháp", "Lưu khoản chi", "Lưu thay đổi"; summary
  "Có 1 mục cần sửa. Bạn vẫn có thể lưu nháp." / "Có 3 mục cần sửa. Bạn vẫn có thể lưu nháp."
  Sheet picker with no sheet yet: "Chưa chọn sổ". "Chọn sổ" step: title "Chọn sổ", lead "Khoản chi
  sẽ được lưu vào sổ bạn chọn.", button "Sổ mới"; its dialog: title "Sổ mới", field "Tên sổ",
  buttons "Hủy" / "Tạo sổ".
  (without the second sentence when no draft button is shown).
- Expense messages: "Nhập số tiền lớn hơn 0.", "Nhập số tiền hợp lệ.", "Số tiền không có phần lẻ.",
  "Số tiền quá lớn.", 'Nhập tên ngắn, ví dụ "Ăn trưa".', "Chọn danh mục để khoản chi hiện trong
  thống kê.", "Nhập số tiền hoặc nội dung để lưu nháp.", "Nhập ngày hợp lệ.", "Tối đa 80 ký tự.",
  "Tối đa 500 ký tự."
- Expense detail: title "Khoản chi", edit label "Sửa khoản chi", rows "Danh mục", "Ngày", "Sổ",
  "Người tạo" = "Bạn", "Ghi chú" ("—" when empty); section "Lịch sử"; 409 notice "Khoản chi đã
  thay đổi. Đang hiện bản mới nhất."; in the form: "Khoản chi này đã thay đổi nên không sửa được lúc
  này." with link "Quay lại khoản chi".
- API-only messages: unknown status "Chọn nháp hoặc đã chốt.", other currency "Chỉ hỗ trợ VND."
- Status buttons: Draft → "Hủy khoản chi", "Chốt khoản chi"; Ready → "Hủy khoản chi",
  "Chuyển về nháp"; Void → "Xóa vĩnh viễn", "Chuyển về nháp".
- Delete confirmation: title "Xóa vĩnh viễn khoản chi này?", text "Khoản chi và lịch sử của nó sẽ
  bị xóa và không thể khôi phục.", buttons "Xóa" (danger) and "Giữ lại".
- Banners: Nháp "Nháp: chưa tính vào tổng và thống kê cho đến khi bạn chốt."; Đã chốt "Đã chốt:
  được tính vào tổng tháng 11 và thống kê."; Đã hủy "Đã hủy: không được tính. Chuyển về nháp để
  dùng lại, hoặc xóa vĩnh viễn."
- History: "Tạo dạng nháp", "Tạo và chốt", "Đã sửa số tiền, danh mục" (fields: số tiền, nội dung,
  ngày, danh mục, ghi chú), "Đã chốt", "Chuyển về nháp", "Đã hủy", "Khôi phục về nháp"
  ("Khôi phục và chốt" only for history written before Void → Ready was removed).

## Statistics (spec 003)
- Page title "Thống kê"; month chips "Th7" … "Th12" (group label "Tháng"); scope button label
  "Chọn sổ"; scope options "Tất cả sổ" and each sheet's name; Home quick action "Thống kê".
- Card "Tất cả sổ · Tháng 11" / "Chi tiêu cá nhân · Tháng 11"; empty chart "—" / "Chưa có dữ liệu".
- Chart accessible name: "Chi tiêu tháng 11: 3.150.000 ₫, nhiều nhất là Ăn uống (42%)".
- Note "Chỉ tính khoản đã chốt."
- Empty state "Không có khoản đã chốt trong tháng 11" / "Thống kê chỉ tính khoản đã chốt. Khoản
  nháp không được tính." / draft hint "1 khoản nháp (180.000 ₫) đang chờ. Hãy chốt để xem ở
  đây.", without an amount "2 khoản nháp đang chờ. Hãy chốt để xem ở đây." / button
  "Thêm khoản chi".
- Load error "Không tải được thống kê."

## Offline and sync (spec 004)
- Add expense, offline note: "Bạn đang ngoại tuyến. Khoản chi được lưu trên thiết bị này và sẽ
  đồng bộ khi có mạng lại."
- Pending expense: badge "Chờ đồng bộ", sub-line "‹danh mục› · lưu trên thiết bị này"; month chip
  "‹n› chờ đồng bộ". Refused: badge "Không đồng bộ được", the server's message above the form.
- Refused, no field message: "Sổ này không còn hoặc bạn không còn trong sổ." / "Bạn không còn
  quyền thêm khoản chi vào sổ này."
- Remove a pending expense: button "Bỏ khoản chi"; confirm "Bỏ khoản chi này?" / "Khoản chi chưa
  được đồng bộ sẽ bị xóa khỏi thiết bị này." with "Bỏ" and "Giữ lại".
- Home month card: pill "Đã đồng bộ" / "Chờ đồng bộ"; count label "Chờ đồng bộ".
- Statistics: note addition "Xem trước ‹n› thay đổi chờ đồng bộ: ‹tổng›, chưa được tính."; empty
  state "Thống kê chỉ tính khoản đã chốt. Khoản nháp và thay đổi đang chờ đồng bộ không được tính."
- Sheets list (offline): "Sổ trên thiết bị này dùng được khi ngoại tuyến. Thay đổi sẽ đồng bộ khi
  có mạng lại." Empty sheet: "Thêm khoản chi đầu tiên của bạn. Khoản chi được lưu trên thiết bị
  này kể cả khi ngoại tuyến."
- Settings section "Ngoại tuyến & đồng bộ": "Trạng thái đồng bộ" with "Đã đồng bộ ‹thời gian›
  trước" ("Đã đồng bộ vừa xong" under a minute), "‹n› thay đổi chờ đồng bộ" or "Ngoại tuyến";
  "Sổ trên thiết bị này" with the count.
- Sign out with pending expenses: "Đăng xuất?" / "Còn ‹n› khoản chi chưa đồng bộ. Đăng xuất sẽ
  xóa chúng khỏi thiết bị này." with "Vẫn đăng xuất" and "Hủy".

## Offline edits and sync conflicts (spec 011)
- Edit a saved expense, offline note: "Bạn đang ngoại tuyến. Thay đổi được lưu trên thiết bị này và
  sẽ đồng bộ khi có mạng lại."
- Pending change: badge "Chờ đồng bộ", sub-line "‹danh mục› · sửa trên thiết bị này"; conflict badge
  "Xung đột". Expense page: "Bạn có thay đổi chưa đồng bộ cho khoản chi này." with "Xem thay đổi";
  "Khoản chi này có hai phiên bản." with "Xử lý xung đột"; refused: "Thay đổi của bạn cho khoản chi này
  không đồng bộ được." with "Xem thay đổi".
- Remove a pending change: button "Bỏ thay đổi"; confirm "Bỏ thay đổi này?" / "Thay đổi chưa được
  đồng bộ sẽ bị xóa khỏi thiết bị này. Khoản chi giữ nguyên như đã đồng bộ." with "Bỏ" and "Giữ lại".
- Refused change, no field message: "Khoản chi hoặc sổ này không còn." / "Bạn không còn quyền sửa
  khoản chi trong sổ này."
- "Xử lý xung đột": intro "Bạn và ‹tên› cùng sửa "‹nội dung›" khi bạn đang ngoại tuyến. Hãy chọn
  phiên bản cần giữ. Sẽ không mất gì cho đến khi bạn quyết định." (without "khi bạn đang ngoại
  tuyến" online; "Khoản chi "‹nội dung›" đã được sửa trên thiết bị khác." for the user's other
  device); context "‹sổ› · ‹người trả› trả · ‹n› người"; cards "Bản của bạn" ("thiết bị này ·
  ‹d/m, hh:mm›"), "Bản của ‹tên›" / "Bản đã đồng bộ" ("đã đồng bộ · ‹d/m, hh:mm›"), lines "Phần
  của bạn ‹số tiền›", "không có ghi chú" / "ghi chú: "‹ghi chú›"", "Giữ cả hai" ("Lưu bản của bạn
  thành một nháp riêng để so sánh sau. Khoản nháp không được tính."); disabled "Khoản chi đã bị hủy
  nên không giữ được bản của bạn.", the other card then with the badge "Đã hủy"; buttons "Giữ bản của bạn" / "Giữ bản của ‹tên›" / "Giữ bản đã
  đồng bộ" / "Giữ cả hai".
- Settings "Trạng thái đồng bộ": "‹n› xung đột cần xử lý".

## Notifications (spec 010)
- Home bell: label "Thông báo" / "Thông báo, ‹n› chưa đọc"; count "99+" above 99.
- Screen "Thông báo": tabs "Tất cả", "Chưa đọc" / "Chưa đọc (‹n›)"; link "Đánh dấu đã đọc hết";
  groups "Hôm nay", "Hôm qua", "Trước đó"; times "hh:mm", "T2"…"T7", "CN", "d/m"; unread label
  prefix "Chưa đọc: "; empty "Bạn đã xem hết" / "Khoản chi mới, thanh toán và lỗi đồng bộ sẽ hiện ở
  đây."
- Screen buttons: "Quay lại", "Cài đặt thông báo".
- Items (title / sub-line): "‹tên› đã thêm ‹nội dung›" / "Phần của bạn ‹số tiền› · ‹sổ›" or "Bạn
  đã trả · ‹sổ›"; "‹tên› báo đã trả bạn ‹số tiền›" / "Xác nhận để tất toán số dư · ‹sổ›"; "‹tên›
  đã trả bạn ‹số tiền›" or "Bạn đã trả ‹tên› ‹số tiền›" / "Thanh toán · ‹sổ›"; "‹tên› đã tham gia ‹sổ›" / "Vai trò: Người chỉnh sửa"
  or "Vai trò: Người xem"; "‹tên› đã giữ bản của mình cho ‹nội dung›" / "‹số tiền› · ‹sổ›"; local
  conflict "‹nội dung› có 2 phiên bản" / "Chọn phiên bản cần giữ · ‹sổ›".
- Settings section "Thông báo": switch "Thông báo đẩy", sub-line "Trên thiết bị này"; disabled
  sub-lines "Bạn đã chặn thông báo. Hãy bật lại trong cài đặt của trình duyệt.", "Trên iPhone, hãy
  thêm Spendship vào Màn hình chính để nhận thông báo.", "Trình duyệt này không hỗ trợ thông báo
  đẩy."
- Lines elsewhere: "‹A› sẽ nhận được thông báo." / "‹A› và ‹B› sẽ nhận được thông báo." (Ghi nhận
  thanh toán); "Cảm ơn bạn. ‹chủ sổ› sẽ
  nhận được thông báo và xác nhận khoản thanh toán." (read-only link); "‹tên› sẽ được thông báo về
  lựa chọn của bạn." (Xử lý xung đột).

## Participants (spec 005)
- Sheet type sub-line: "Chung · 4 thành viên" (shared), "Riêng tư" (private). Count "‹N› thành viên"
  includes the owner.
- "Sổ mới": section "Ai tham gia?", intro "Chỉ cần tên. Không ai cần có tài khoản.", owner row
  "Bạn", field "Thêm thành viên" (placeholder "Tên, ví dụ Tuấn"), button "Thêm", remove label
  "Xóa An".
- Sheet options menu (label "Tùy chọn sổ"): "Sửa sổ", "Thành viên".
- "Thành viên": title "Thành viên", sub-line "Chuyến Đà Nẵng · 4 thành viên", field "Thêm thành
  viên theo tên" (placeholder "Tên"), button "Thêm", owner "Linh Tran (bạn)" with badge "Chủ sổ",
  others with badge "Chỉ có tên" and sub-line "Trong 3 khoản chi" / "Chưa có trong khoản chi
  nào", button "Xóa".
- Name messages: "Nhập tên thành viên.", "Tối đa 30 ký tự.", "Huy đã có trong danh sách. Thêm họ
  hoặc biệt danh để phân biệt.", "Một sổ có tối đa 20 thành viên."
- Remove, no expenses: dialog "Xóa Huy?" / "Huy chưa có trong khoản chi nào." / buttons "Xóa"
  (danger) and "Giữ lại".
- Remove, with expenses: title "Xóa Huy?", sub-line "Đã trả 3 khoản chi"; choice "Giữ Huy trong
  các khoản chi cũ" / "Huy sẽ không còn xuất hiện trong khoản chi mới. Các khoản chi cũ được giữ
  nguyên."; choice "Chuyển cho người khác" / "Dùng khi thêm nhầm Huy. Các khoản Huy đã trả sẽ
  chuyển cho người được chọn."; picker "Chuyển cho" (owner "Linh (bạn)"); buttons "Hủy" and
  "Xóa Huy" / "Chuyển cho Mai và xóa".
- Shared expense form: title "Khoản chi chung mới" (edit: "Sửa khoản chi"), "Người trả", owner
  chip "Bạn"; API message "Chọn người trả.".
- Expense row sub-line: "Bạn trả · Ăn uống", "An trả · Ăn uống" (Draft: "An trả · chưa tính").
  Expense detail row "Người trả" ("Bạn" for the owner). History field name: "người trả"
  ("Đã sửa người trả").
- Aria: participant avatars on a shared sheet "Thành viên", payer chips "Người trả".

## Splitting (spec 006)
- Shared expense form (step 1): sub-line "Chuyến Đà Nẵng · bước 1/2", button "Tiếp: chia tiền".
- "Chia tiền" page: title "Chia tiền", header "Vé tour thuyền · An trả"; switch "Chia đều" /
  "Chia theo mục"; equal list "Thành viên" with "Đã chọn 3/4", checkbox label "Gồm An", "—" for
  someone not included; exact list "Số tiền mỗi người"; summary "Tổng", "Đã chia", "Còn lại" /
  "Thừa"; button "Lưu cách chia".
- Leftover note: "Phần dư 1 ₫ được chuyển cho thành viên đầu tiên theo thứ tự trong sổ."
- Exact messages: "Đã cân. Toàn bộ số tiền đã được chia.", "20.000 ₫ chưa được chia. Các phần phải
  bằng tổng thì mới lưu được.", "Các phần vượt tổng 10.000 ₫. Hãy giảm một hoặc nhiều khoản.";
  button "Gán phần còn lại cho tôi".
- API messages (field `split`): "Chọn ít nhất một người.", "Chọn người trong sổ.", "Các phần phải
  bằng tổng."
- Shared sheet rows: "Bạn trả · 4 người", under the amount "phần của bạn 800.000 ₫"; unbalanced
  Draft "Huy trả · chưa chia đủ" with "chưa tính".
- Expense detail: section "Cách chia", "Chia đều · 4 người" / "Chia theo mục · 3 người", owner
  "Bạn", unbalanced "20.000 ₫ chưa được chia."; history field name "cách chia" ("Đã sửa cách
  chia").
- Statistics note: "Sổ chung chỉ tính phần của bạn."
- Remove page, "Chuyển cho người khác": "Dùng khi thêm nhầm Huy. Các khoản Huy đã trả và phần của
  Huy sẽ chuyển cho người được chọn."
- Remove page sub-line: "Trong 3 khoản chi" (replaces "Đã trả 3 khoản chi" of spec 005, since the
  count now includes expenses the person has a part in).

## Balances and settling up (spec 007)
- Balance labels: "Bạn sẽ nhận" / "Bạn nợ" / "Đã thanh toán xong"; amounts "+ 450.000 ₫",
  "− 120.000 ₫", "0 ₫". Row notes on Home and the sheets list: "bạn sẽ nhận", "bạn nợ".
  A participant's balance: "+ 300.000 ₫ sẽ nhận", "− 300.000 ₫ cần trả".
- Shared sheet: card "Số dư của bạn · Chủ sổ" (aria "Số dư của bạn"), "Tổng chuyến đi
  6.400.000 ₫"; actions "Thêm", "Thành viên", "Thanh toán", "Thống kê".
- Home quick action "Thanh toán"; sheet chooser title "Chọn sổ".
- "Thanh toán" page: title "Thanh toán", sub-line "Chuyến Đà Nẵng · 3 khoản cần chuyển" /
  "Chuyến Đà Nẵng · đã thanh toán xong"; transfers "Huy trả bạn", "Bạn trả Huy", "Mai trả An";
  group label "Giữa các thành viên khác"; buttons "Chi tiết", "Đánh dấu đã trả", "Mã QR"; details
  "Đã chi 1.600.000 ₫", "Phần của Huy 1.900.000 ₫", "Đã trả 100.000 ₫" / "Đã nhận 100.000 ₫",
  "Số dư − 200.000 ₫"; section "Số dư từng người"; header button label "Chia sẻ tóm tắt"; empty
  "Đã thanh toán xong" / "Không ai nợ ai trong sổ này."; section "Lịch sử", link "Xem tất cả";
  history rows "An đã trả Huy", "Huy đã trả bạn", "Bạn đã trả Huy", sub-line "1/11 · Chuyển
  khoản" / "1/11 · Tiền mặt".
- Payment info card: title "Thông tin thanh toán của bạn", text "Vietcombank •••• 4821. Thành
  viên có thể quét mã này để trả bạn.", link "Sửa thông tin thanh toán"; without info "Thêm tài
  khoản ngân hàng để thành viên quét mã trả bạn.", link "Thêm thông tin thanh toán".
- QR dialog: title "Mã QR", text "Huy trả bạn 300.000 ₫", "Vietcombank •••• 4821", aria
  "Mã QR thanh toán", button "Đóng".
- Undo a payment: button "Hoàn tác thanh toán"; confirmation "Hoàn tác thanh toán này?" / "Số dư
  sẽ được tính lại như chưa trả." / buttons "Hoàn tác" (danger) and "Giữ lại".
- "Ghi nhận thanh toán": header "Huy trả bạn" / "Bạn trả Huy" / "Mai trả An", sub-line
  "Chuyến Đà Nẵng · khoản cần chuyển"; fields "Số tiền đã nhận (₫)" (owner receives) /
  "Số tiền đã trả (₫)", button "Đủ số tiền", "Trả bằng cách nào?" ("Chuyển khoản" / "Tiền mặt"),
  "Ngày", "Ghi chú (không bắt buộc)"; note "Bạn có thể hoàn tác khoản này trong Lịch sử.";
  button "Xác nhận thanh toán".
- Payment help: "Đã thanh toán đủ khoản này.", "Thanh toán một phần. Còn 100.000 ₫ cần chuyển.";
  errors "Nhập số tiền bạn đã nhận." (or "Nhập số tiền đã trả."), "Nhiều hơn số cần chuyển
  (300.000 ₫)."
- API messages: "Chọn người trong sổ." (`from` / `to`), "Chọn cách trả." (`method`).
- "Thông tin thanh toán" page: title "Thông tin thanh toán", fields "Ngân hàng" (search "Tìm ngân
  hàng"), "Số tài khoản", "Tên chủ tài khoản" (placeholder "NGUYEN VAN A"), preview label "Mã QR
  của bạn"; buttons "Lưu", "Xóa thông tin thanh toán"; confirmation "Xóa thông tin thanh toán?" /
  "Mã QR sẽ không còn hiện trong Thanh toán và bản tóm tắt." / "Xóa" (danger) and "Giữ lại";
  account menu item "Thông tin thanh toán"; saved "Đã lưu thông tin thanh toán."
- Sharing the own QR (spec 027, page "Thông tin thanh toán" and the card on "Thanh toán"): button
  "Chia sẻ mã QR", or "Tải ảnh mã QR" where the browser cannot share images; failure "Không chia sẻ
  được ảnh. Hãy thử lại."
- Payment info messages: "Chọn ngân hàng.", "Số tài khoản gồm 6–19 chữ số.", "Nhập tên chủ tài
  khoản.", "Tối đa 50 ký tự."
- Bank dropdown (spec 018): placeholder "Chọn ngân hàng", search "Tìm ngân hàng", no match
  "Không tìm thấy ngân hàng."
- "Chia sẻ tóm tắt": title "Chia sẻ tóm tắt", intro "Dành cho người chưa có tài khoản. Dán vào bất
  kỳ cuộc trò chuyện nào.", switch "Kèm mã QR thanh toán" with "Vietcombank •••• 4821", preview
  label "Xem trước tin nhắn", text "Chuyến Đà Nẵng · tổng 6.400.000 ₫" then "• Huy trả Linh
  300.000 ₫" (or "• Đã thanh toán xong") and "Chuyển khoản: Vietcombank · 0123456784821 ·
  LINH TRAN"; buttons "Sao chép nội dung" / "Đã sao chép ✓" and "Chia sẻ…".
- "Thành viên" and the remove page sub-line: "Trong 3 khoản chi · cần trả 300.000 ₫" /
  "Trong 3 khoản chi · sẽ nhận 120.000 ₫".
- Remove page: "Giữ Huy trong các khoản chi cũ" / "Huy sẽ không còn xuất hiện trong khoản chi
  mới. Số dư và lịch sử được giữ nguyên."; "Chuyển phần của Huy cho người khác" / "Dùng khi thêm
  nhầm Huy. Số dư sẽ được tính lại." (replace the spec 005 and 006 texts).

## Read-only link (spec 008)
- "Chia sẻ tóm tắt": switch "Kèm liên kết chỉ xem" / "Mở được mà không cần tài khoản"; summary line
  "Xem mọi khoản chi: ‹URL›"; "Liên kết hết hạn" with "sau 7 ngày", "sau 30 ngày", "khi sổ đã thanh
  toán xong"; "Hết hạn 3/12" (another year "Hết hạn 1/1/2027") / "Hết hạn khi sổ đã thanh toán xong"; "Xem trước những gì họ
  thấy"; "Thu hồi liên kết", confirm "Thu hồi liên kết?" / "Ai có liên kết sẽ không mở được sổ
  nữa." with "Thu hồi" and "Giữ lại".
- Guest page: "SPENDSHIP", chip "Chỉ xem", "Linh Tran chia sẻ · cập nhật hôm nay 9:12" (or "hôm qua
  18:20", "3/11 18:20"); "Bạn là ai?"; "Chọn tên của bạn để xem phần của bạn."; cards "Bạn nợ Linh"
  / "Bạn nợ tổng cộng" / "Bạn sẽ nhận" / "Bạn không nợ ai" with "Sổ này đã cân bằng với bạn.";
  lines "An 200.000 ₫ · hỏi An để biết chi tiết", "An trả bạn 120.000 ₫"; payment hint "Chuyển khoản
  đến Vietcombank •••• 4821" / "Quét mã QR trong ứng dụng ngân hàng"; button "Tôi đã trả Linh",
  confirm "Báo đã trả 300.000 ₫ cho Linh?" with "Đã trả" and "Chưa", after it "Đã báo trả 300.000 ₫
  · chờ Linh xác nhận."; list "Khoản chi của Huy", rows "Linh trả" / "Bạn trả", empty "Chưa có
  khoản chi nào có phần của Huy."; card "Muốn tự thêm khoản chi?" / "Tạo tài khoản miễn phí và giữ
  lại lịch sử của bạn." with "Đăng ký".
- Invalid link: "Liên kết không còn dùng được" / "Liên kết đã hết hạn hoặc đã bị thu hồi. Hãy hỏi
  người gửi để lấy liên kết mới."
- "Thanh toán": section "Chờ xác nhận", row "Huy báo đã trả bạn 300.000 ₫" with "hôm nay 9:12",
  buttons "Xác nhận" and "Bỏ qua"; confirm "Bỏ qua báo trả của Huy?" / "Không có khoản thanh toán
  nào được ghi." with "Bỏ qua" and "Giữ lại".
- API: too many claims "Đã báo trả quá nhiều lần hôm nay. Hãy thử lại vào ngày mai."; nothing to
  pay "Bạn không có khoản nào cần trả cho Linh."

## Invites and roles (spec 009)
- Roles: "Chủ sổ", "Người chỉnh sửa" ("Thêm, sửa và hủy khoản chi."), "Người xem" ("Chỉ xem sổ và
  báo đã trả.").
- "Thành viên": headings "Có tài khoản · 2" and "Chỉ có tên · 2"; owner row "Linh Tran (bạn)" with
  username and "Chủ sổ"; member row with username and the choice "Vai trò của An"; badges "Chỉ có
  tên" / "Đã gửi lời mời"; buttons "Xóa" and "Gửi liên kết mời" (both on the right); hint "Thành viên
  chỉ có tên không mở được sổ. Hãy gửi bản tóm tắt từ Thanh toán, hoặc liên kết mời để họ nhận lại
  chỗ của mình."
- Invite dialog: title "Mời Huy"; "Liên kết và mã mời chỉ dùng được một lần và hết hạn sau 14
  ngày. Liên kết mở trang web; mã mời nhập trong ứng dụng ở “Tôi có lời mời”."; "Sao chép liên
  kết", "Sao chép mã mời" (each then "Đã sao chép ✓"), "Chia sẻ…", "Hủy lời mời", "Đóng"; the link
  and the code are copied bare, with no sentence; confirm "Hủy lời mời?" / "Liên kết và mã mời đã gửi
  sẽ không dùng được nữa." with "Hủy lời mời" and "Giữ lại"; claimed while the dialog was open
  "Huy đã nhận lời mời và đã vào sổ." with "Đóng".
- Claim page: "Tham gia Chuyến Đà Nẵng"; signed out "Linh Tran mời bạn vào sổ này. Đăng nhập hoặc tạo
  tài khoản để nhận lại chỗ của bạn." with "Đăng nhập" and "Tạo tài khoản"; signed in "Đăng nhập với
  tên" / "Huy Le · huy.le"; lead "Linh Tran đã theo dõi sổ này và thêm bạn theo tên. Hãy chọn tên của
  bạn để nhận lại chỗ đó."; tag "Lời mời gửi cho bạn"; card "Khi bạn tham gia với tên Huy" with "3
  khoản chi và số dư của Huy được chuyển vào tài khoản của bạn", "Từ nay bạn tự xác nhận các khoản
  thanh toán của mình", "Vai trò: Người chỉnh sửa, do Linh Tran đặt. Bạn có thể thêm khoản chi." (or
  "Bạn có thể xem sổ và báo đã trả."); button "Đúng, tôi là Huy"; "Tôi không có trong danh sách" →
  "Hãy nhờ Linh Tran thêm tên bạn vào sổ rồi gửi lại liên kết mời."
- Claim page states: "Lời mời không còn dùng được" / "Lời mời đã hết hạn, đã được dùng hoặc đã bị
  hủy. Hãy hỏi người gửi để lấy liên kết mới." with "Về trang chủ"; "Đây là lời mời bạn gửi cho Huy." and "Bạn đã ở trong
  sổ này." with "Mở sổ"; "Huy vừa được nhận hoặc đã bị xóa. Hãy chọn lại."; "Mọi chỗ trong sổ này
  đều đã có người nhận." with "Về trang chủ".
- Home · no sheets: "Tôi có lời mời" opens "Nhập mã mời" (field "Mã mời", "Hủy", "Mở"; error "Đây
  không phải mã mời Spendship.").
- Member views: sheet row "Chung · 3 thành viên · của Linh Tran"; balance card "Số dư của bạn ·
  Người chỉnh sửa"; sheet menu "Rời sổ", confirm "Rời Chuyến Đà Nẵng?" / "Bạn sẽ không mở được sổ
  này nữa. Tên của bạn, các khoản chi và số dư vẫn ở lại trong sổ." with "Rời sổ" and "Ở lại";
  History lines end with "· Bạn" / "· Huy" once someone else changed the expense.
- Remove page for a member: "Chỉ thu hồi quyền truy cập" / "Huy không mở được sổ nữa. Tên, khoản chi
  và số dư vẫn ở lại.", button "Thu hồi quyền truy cập".
- "Thanh toán" for members: "Tôi đã trả Huy", confirm "Báo đã trả 300.000 ₫ cho Huy?" with "Đã trả"
  and "Chưa", then "Đã báo trả 300.000 ₫ · chờ Huy xác nhận."
- Delete sheet with members: "2 thành viên có tài khoản sẽ không mở được sổ này nữa."
- "Sổ mới" intro: "Chỉ cần tên. Không ai cần có tài khoản. Bạn có thể gửi liên kết mời sau nếu ai đó
  muốn xem sổ."

## Settings (spec 012)
- Page title and tab: "Cài đặt". Sections: "Chung", "Tài khoản".
- Account card sub-line: "‹tên người dùng› · tài khoản cục bộ" / "‹tên người dùng› · tài khoản Google".
- Theme row: "Giao diện" with "Sáng" / "Tối" / "Theo hệ thống"; aria label
  "Giao diện: ‹hiện tại›" (picker, spec 018).
- Rows: "Đổi mật khẩu", "Thông tin thanh toán", "Đăng xuất". Home avatar link label: "Cài đặt".
- Change password page: title "Đổi mật khẩu", fields "Mật khẩu hiện tại" and "Mật khẩu mới",
  button "Đổi mật khẩu". Wrong current password: "Mật khẩu hiện tại không đúng." Success:
  "Đã đổi mật khẩu." Length messages as in spec 001.

## Buddy (spec 016)
- Settings row: "Trợ lý vui vẻ"; its sub-line is the chosen personality's description.
- Personality list label (screen readers): "Nhân cách".
- Button label (screen readers): "Trợ lý vui vẻ. Kéo để di chuyển, chạm để xem lại bình luận."
- Waiting: "Đang nghĩ…".
- Personalities (name · description · greeting · calls itself / the user):
  - "Hớn Hở" (default) · "Tôi sẽ ở đây và mừng cho bạn 🥳🙌" · "Thêm khoản chi đi, tôi nhận xét liền!"
    · tôi / bạn
  - "Chillba" · "Daddy chill 😎🌴" · "Ghi khoản chi đi em, anh ngồi chill ở đây." · anh (sometimes
    "daddy") / em
  - "Sassy" · "Chuỵ sẽ ở đây và đánh phấn cùng cưng 💅💄" · "Cưng tiêu gì cứ ghi vào, chuỵ duyệt hết."
    · chuỵ / cưng
  - "Mẹ đây" · "Mẹ sẽ ở đây và đánh con 🩴💢" · "Tiêu gì thì khai hết ra đây, mẹ xem nào." · mẹ / con.
    She scolds the spending, never the person; "đánh", "chổi lông gà" and "dép" are joking threats.
- Comment lines: kept in `server/src/shared/buddy-lines.ts` and reviewed as UI copy. At most two
  short sentences, at most one emoji, in the personality's voice, about the spending and never the
  person. Examples:
  "Lại {item} à? Ví của bạn bắt đầu biết sợ rồi đó." (Hớn Hở, Ăn uống, nhỏ),
  "{amount}. Hơi to, nhưng daddy vẫn bình tĩnh." (Chillba, lớn),
  "{item} {amount}. Chuỵ thích cách tiêu tiền của cưng." (Sassy, vừa),
  "Biểu đồ lên xuống như sóng biển. Relax." (Chillba, Thống kê),
  "{item} {amount}? Tiền chứ có phải lá mít đâu con!" (Mẹ đây, vừa),
  "Tháng này {total} rồi mà còn {item}?! Ra đây mẹ bảo!" (Mẹ đây, month total above 10.000.000 ₫;
  `{total}` is that total).
- Comments written by AI (part B) follow the same rules but are not listed here.

## Linking Google and password (spec 014)
- Link prompt page: title "Liên kết Google", lead "Đã có tài khoản dùng email này. Nhập mật khẩu
  của tài khoản đó để liên kết Google.", Google card as on the username page ("· từ Google"),
  account line "Tài khoản @‹tên người dùng›", field "Mật khẩu", button "Liên kết và đăng nhập",
  link "Dùng tài khoản khác". Wrong password: "Mật khẩu không đúng. Còn ‹n› lần thử."; pause as in
  spec 001.
- Settings rows: "Liên kết tài khoản Google", "Đặt mật khẩu". Account card sub-line with both:
  "‹tên người dùng› · mật khẩu và Google".
- Messages: "Đã liên kết tài khoản Google.", "Tài khoản Google này đã được dùng cho người dùng
  khác.", "Đã đặt mật khẩu."
- Set password page: title "Đặt mật khẩu", lead "Đặt mật khẩu để đăng nhập bằng tên người dùng,
  ngoài Google.", field "Mật khẩu mới", button "Đặt mật khẩu".

## Profile (spec 018)
- Page and account-card link label: "Hồ sơ".
- Avatar: "Đổi ảnh đại diện", "Xóa ảnh"; confirmation "Xóa ảnh đại diện?" / "Ảnh sẽ được thay bằng
  chữ cái đầu tên của bạn." with "Xóa" (danger) and "Giữ lại"; success "Đã cập nhật ảnh đại diện."; unreadable file "Không đọc được ảnh này. Hãy chọn
  ảnh khác."; offline hint "Cần kết nối mạng để đổi ảnh."
- Fields "Tên hiển thị" and "Tên người dùng" (messages as in spec 001); username hint "Bạn bè dùng
  tên này để mời bạn vào sổ."; email sub-line "Email: ‹email›".
- Button "Lưu thay đổi"; success "Đã lưu hồ sơ."

## Friends (spec 019)
- Navigation item "Bạn bè"; label with requests "Bạn bè, ‹n› lời mời"; count "99+" above 99.
- Page "Bạn bè": tabs "Bạn bè", "Lời mời" / "Lời mời (‹n›)".
- Search field "Tìm theo tên hoặc @username"; no match "Không tìm thấy ai." with hint "Người dùng
  ở chế độ Riêng tư không xuất hiện khi tìm kiếm."
- Section "Gợi ý kết bạn"; sub-lines "Chung sổ ‹tên sổ›", "Chung ‹n› sổ", "@username"; buttons
  "Kết bạn", "Ẩn".
- Section "Bạn bè · ‹n›"; empty "Chưa có bạn bè" / "Tìm bạn theo tên người dùng, hoặc kết bạn với
  người chung sổ ở phần gợi ý."; row menu label "Tùy chọn cho ‹tên›" with "Hủy kết bạn", "Chặn".
- Relation buttons: "Kết bạn", "Đã gửi", "Chấp nhận", "Bạn bè".
- Tab "Lời mời": sections "Đã nhận · ‹n›" ("Chấp nhận", "Từ chối", "Chặn") and "Đã gửi · ‹n›"
  ("Thu hồi"); empty "Không có lời mời nào."
- Errors: "Bạn đã gửi quá nhiều lời mời hôm nay. Hãy thử lại vào ngày mai.", "Lời mời này không còn
  nữa.", "Không tìm thấy người dùng này."
- Unfriend: "Hủy kết bạn với ‹tên›?" / "Hai bạn vẫn ở chung các sổ hiện có." with "Hủy kết bạn"
  (danger) and "Giữ lại".
- Block: "Chặn ‹tên›?" / "‹tên› sẽ không tìm thấy bạn và không gửi được lời mời kết bạn cho bạn.
  Hai bạn vẫn ở chung các sổ hiện có." with "Chặn" (danger) and "Giữ lại".
- Row "Đã chặn · ‹n›"; page "Đã chặn" with "Bỏ chặn"; empty "Bạn chưa chặn ai."
- "Hồ sơ" section "Ai tìm thấy bạn": "Công khai" / "Ai cũng tìm thấy bạn và bạn có thể xuất hiện
  trong gợi ý kết bạn."; "Chỉ qua username" / "Người khác chỉ tìm thấy bạn khi nhập đúng tên người
  dùng."; "Riêng tư" / "Không ai tìm thấy bạn. Bạn vẫn gửi được lời mời kết bạn."; saved with
  "Lưu thay đổi" ("Đã lưu hồ sơ.").
- Notifications: "‹tên› muốn kết bạn với bạn" / "@‹username›"; "‹tên› đã chấp nhận lời mời kết
  bạn" / "@‹username›".

## Recurring expenses (spec 020)
- Sheet options menu item (owner only): "Khoản chi định kỳ".
- Page "Khoản chi định kỳ", sub-line "‹sổ›"; button "Thêm khoản định kỳ"; empty "Chưa có khoản chi
  định kỳ" / "Tiền nhà, điện nước, gói cước… sẽ tự được thêm vào sổ khi đến hạn."; offline "Cần kết
  nối mạng để sửa khoản định kỳ."
- Row: schedule "Hàng ngày", "Hàng tháng · ngày 5", "Hàng năm · 15/3"; no amount "Điền khi đến hạn";
  "Lần tới: T6 · 5/12"; badges "Đã tạm dừng", "Đã kết thúc".
- Form titles "Khoản định kỳ mới" / "Sửa khoản định kỳ"; fields "Số tiền" (hint "Để trống nếu mỗi lần
  một khác. Bạn sẽ được nhắc điền khi đến hạn."), "Nội dung", "Danh mục", "Ghi chú", "Lặp lại"
  ("Hàng ngày", "Hàng tháng", "Hàng năm"), "Bắt đầu từ", "Kết thúc" ("Không kết thúc", "Vào ngày"),
  "Người trả", "Chia tiền"; end date field "Đến ngày".
- Form lines: "Khoản chưa có số tiền chỉ chia đều được.", "Tháng nào không có ngày ‹n› sẽ dùng ngày
  cuối tháng.", "Năm không nhuận sẽ dùng ngày 28/2."
- Paused banner: "Khoản định kỳ đang tạm dừng." (or the resume error below when it paused by itself).
- Form errors: "Ngày bắt đầu không được trước hôm nay.", "Ngày kết thúc phải sau ngày bắt đầu.",
  "Hãy sửa người trả và cách chia trước khi tiếp tục."
- Buttons: "Tạo khoản định kỳ", "Lưu thay đổi", "Tạm dừng", "Tiếp tục", "Xóa".
- Delete: "Xóa khoản định kỳ ‹nội dung›?" / "Các khoản chi đã tạo vẫn ở lại trong sổ. Sẽ không có
  khoản mới." with "Xóa" (danger) and "Giữ lại".
- Expense: repeat icon label "Khoản chi định kỳ"; history "Tự tạo từ khoản định kỳ".
- Notifications: "Đã thêm ‹nội dung› định kỳ" / "‹số tiền› · ‹sổ›"; "Đến hạn ‹nội dung›: hãy điền
  số tiền" / "Khoản nháp · ‹sổ›"; "Đã tạm dừng ‹nội dung› định kỳ" / "‹tên› không còn trong sổ ·
  ‹sổ›".

## Recurring expenses: weekly and time (spec 021)
- "Lặp lại" adds "Hàng tuần" (after "Hàng ngày"); row schedule "Hàng tuần · Thứ Hai".
- Field "Giờ" next to "Bắt đầu từ"; schedules and next dates end with the time: "Hàng ngày · 8:00",
  "Lần tới: T6 · 5/12 · 8:00".
- Errors: "Giờ này đã qua. Chọn giờ muộn hơn.", "Nhập giờ hợp lệ."

## Inviting friends (spec 022)
- Combobox on "Sổ mới" and "Thành viên": label "Thêm thành viên", placeholder "Tìm bạn bè hoặc nhập
  tên", list label "Gợi ý thành viên"; headings "Bạn bè gợi ý" (empty field) and "Bạn bè" (typing);
  friend sub-line "@huy.le · Chung 3 sổ"; create option "Thêm “Huy”" / "Chỉ có tên · không cần tài
  khoản"; spot option "Mời Huy Lê vào chỗ Huy" / "Nhận 3 khoản chi của Huy" (or "Chưa có trong
  khoản chi nào"); offline "Không tải được bạn bè. Vẫn thêm được theo tên."
- Errors: "Huy Lê đã có trong sổ.", "Người này không còn là bạn bè của bạn."
- "Sổ mới" intro: "Chọn bạn bè để mời họ vào sổ, hoặc nhập tên bất kỳ. Không ai cần có tài khoản.";
  chip tag "Sẽ mời".
- "Thành viên": badge "Đã mời", sub-line "Chờ @huy.le trả lời", button "Hủy lời mời"; confirm
  "Hủy lời mời?" / "Huy Lê sẽ không tham gia được bằng lời mời này nữa." with "Hủy lời mời" and
  "Giữ lại".
- "Bạn bè · Lời mời": section "Mời vào sổ · ‹n›"; row sub-line "Linh Trần · Người chỉnh sửa";
  buttons "Tham gia", "Từ chối".
- Claim page, friend form: lead "Linh Trần mời bạn vào sổ này với tên Huy Lê."; buttons "Tham gia",
  "Từ chối".
- Notification: "Linh Trần mời bạn vào Chuyến Đà Nẵng" / "Vai trò: Người chỉnh sửa".

## Recovery screen (spec 023)
- Page failure: title "Spendship gặp lỗi"; text "Ứng dụng không mở được trang này. Hãy tải lại. Nếu
  vẫn lỗi, xóa dữ liệu tạm trên thiết bị này: khoản chi chờ đồng bộ vẫn được giữ."; folded "Chi tiết
  lỗi"; buttons "Tải lại" and "Xóa dữ liệu tạm và tải lại".
- App code did not start: "Spendship không tải được." with "Xóa dữ liệu tạm và tải lại".

## Adding expenses by chat (spec 024)
Spec 024 pauses the buddy's comments and personalities; while paused, the copy below replaces the
buddy's Settings sub-line and button label.
- Settings row "Trợ lý vui vẻ": sub-line "Chạm để thêm khoản chi bằng chat."
- Button label (screen readers): "Trợ lý vui vẻ. Kéo để di chuyển, chạm để thêm khoản chi bằng chat."
- Panel: title "Thêm bằng chat"; sub-line "Thêm vào sổ ‹tên sổ›", or "Nhắc tên sổ trong tin nhắn"
  without a default sheet; close "Đóng".
- Empty panel: "Gõ khoản chi như khi nhắn tin, ví dụ:" with chips "Trưa nay ăn phở 50k", "Hôm qua đổ
  xăng 80 nghìn", default sheet shared "Cà phê 90k với ‹tên›, chia đều".
- Input placeholder "Nhập khoản chi…", button "Gửi"; waiting "Đang đọc…".
- Draft card: badge "Chưa lưu"; lines "Sổ: Chuyến Đà Nẵng", "Ngày: Thứ Ba, 9/12/2026", "Người trả:
  Bạn", "Chia đều · Bạn, Nam"; buttons "Hủy", "Sửa", "Lưu". After "Lưu": "Đã lưu Phở · 50.000 ₫.";
  after "Sửa": badge "Đã mở trong form"; after "Hủy": badge "Không lưu"; expired: "Bản nháp đã hết
  hạn. Hãy gửi lại khoản chi."
- Not valid: "Mình chỉ giúp thêm khoản chi vào sổ."
- No editable sheet: "Bạn chưa có sổ nào để thêm khoản chi. Hãy tạo sổ trước."
- Offline: "Cần kết nối mạng để dùng chat. Bạn vẫn có thể thêm bằng form." with link "Thêm khoản chi".
- Daily limit: "Bạn đã dùng hết 50 lượt chat hôm nay. Hãy thêm bằng form."
- Model failure: "Trợ lý chưa trả lời được. Hãy thử lại hoặc thêm bằng form."
- API-only: expired or dropped draft "Bản nháp đã hết hạn."

## Sheet picture (spec 025)
- On "Sửa sổ": "Đổi ảnh sổ", "Xóa ảnh"; confirmation "Xóa ảnh sổ?" / "Sổ sẽ dùng lại biểu tượng mặc
  định." with "Xóa" (danger) and "Giữ lại"; success "Đã cập nhật ảnh sổ."; unreadable file and offline
  hint as for the profile picture (spec 018).

## Who owes whom in a period (spec 026)
- Shared sheet action "Xem trước" (after "Thanh toán").
- Page title "Xem trước"; sub-line "Chuyến Đà Nẵng · Tháng 11" / "· Toàn bộ" / "· 1/11 – 15/11".
- Period chips (group label "Kỳ"): "Tháng này", "Tháng trước", "Toàn bộ", "Tùy chọn"; fields
  "Từ ngày", "Đến ngày"; error "Đến ngày phải từ ngày bắt đầu trở đi.".
- Switch "Tính các khoản đã trả"; help on "Trừ các thanh toán có ngày trong kỳ.", off "Chỉ tính
  khoản chi đã chốt trong kỳ.".
- Summary "3 khoản chi · tổng 1.200.000 ₫ · đã trả 300.000 ₫".
- Sections "Ai trả ai", "Số dư từng người"; row sub-line "Đã chi 900.000 ₫ · Phần 400.000 ₫ ·
  Đã trả 100.000 ₫" / "· Đã nhận 100.000 ₫".
- Empty "Không có khoản chi trong kỳ này." / "Chọn kỳ khác để xem."; settled "Không ai nợ ai trong
  kỳ này.".
- Note "Chỉ để xem. Ghi nhận thanh toán ở trang Thanh toán.", link "Mở Thanh toán".
- Load error "Không tải được số dư."
