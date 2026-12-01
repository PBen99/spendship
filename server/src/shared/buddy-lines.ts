// "Trợ lý vui" (spec 016): the buddy's fixed lines, used by the client (part A, and offline in part B)
// and by the server as the fallback for AI comments (part B). Reviewed as UI copy (ui-copy-vi.md).
// `{item}` is the expense's "nội dung" (cut to 30 characters), `{amount}` its amount ("45.000 ₫").
import { formatMoney } from "./money";
import type { Category } from "./expense";

export const BUDDY_NAME = "Trợ lý vui";
export const BUDDY_GREETING = "Thêm khoản chi đi, mình nhận xét liền!";
export const BUDDY_THINKING = "Đang nghĩ…";
export const BUDDY_MAX_LENGTH = 160;
export const BUDDY_ITEM_MAX = 30;

export type Band = "small" | "medium" | "large" | "huge";
export const BANDS: readonly Band[] = ["small", "medium", "large", "huge"];

/** "nhỏ" under 50.000 ₫, "vừa" under 500.000 ₫, "lớn" under 5.000.000 ₫, "rất lớn" from 5.000.000 ₫. */
export function bandOf(amount: number): Band {
  if (amount < 50_000) return "small";
  if (amount < 500_000) return "medium";
  if (amount < 5_000_000) return "large";
  return "huge";
}

export const GENERAL_LINES: readonly string[] = [
  "Ghi chép đều tay ghê, ví bạn tự hào lắm.",
  "Đã ghi {amount}. Mình đang theo dõi, nhẹ nhàng thôi.",
  "Thêm một khoản nữa vào sổ, kỷ luật đó!",
  "{item} đã vào sổ. Biết tiền đi đâu là thắng một nửa rồi.",
  "Mình ghi nhận {amount}. Cố lên, cuối tháng còn xa.",
];

export const BUDDY_LINES: Record<Category, Record<Band, readonly string[]>> = {
  food: {
    small: [
      "Lại {item} à? Ví của bạn bắt đầu biết sợ rồi đó.",
      "{amount} cho {item}… nhỏ thôi mà có võ.",
      "Ăn vặt {amount} thôi, mình duyệt. Nhưng mình đang đếm đó nha.",
    ],
    medium: [
      "{item} {amount}! Bụng no rồi, giờ tới lượt ví đói.",
      "Bữa này {amount}, mong là ngon đúng với giá tiền.",
      "Ăn uống là chuyện lớn, {amount} cũng là chuyện lớn luôn.",
    ],
    large: [
      "{amount} cho một bữa ăn? Món đó có dát vàng không vậy?",
      "{item} giá {amount}… mình xin phép ngất nhẹ.",
      "Bữa này chắc ăn bằng muỗng bạc. {amount} lận đó!",
    ],
    huge: [
      "{amount} cho ăn uống?! Bạn mua luôn nhà hàng hả?",
      "Mình vừa thấy {amount} cho {item}. Mình cần ngồi xuống một chút.",
      "Với {amount} này, cả xóm được ăn ké không?",
    ],
  },
  groceries: {
    small: [
      "Đi chợ {amount}, nội trợ đảm đang là đây.",
      "{item} {amount}, trả giá kỹ ghê ta.",
      "Chợ hôm nay hiền ghê, chỉ lấy của bạn {amount}.",
    ],
    medium: [
      "{amount} đi chợ, tủ lạnh chắc đang cười tươi.",
      "Mua {item} hết {amount}. Nhớ nấu hết nha, đừng để rau héo.",
      "Giỏ đầy, ví vơi. Luật bảo toàn đi chợ đó.",
    ],
    large: [
      "{amount} đi chợ… bạn nuôi cả đội bóng hả?",
      "Tủ lạnh nhà bạn sắp phải xin thêm phòng rồi.",
      "Đi chợ {amount}, mình đoán là có lạc vào khu hải sản.",
    ],
    huge: [
      "{amount} tiền chợ?! Bạn mua luôn cái sạp hả?",
      "Với {amount}, chắc bạn tích trữ cho ba mùa đông.",
      "Mình kiểm tra lại rồi, đúng là {amount} cho {item}. Ôi trời.",
    ],
  },
  transport: {
    small: [
      "Đi lại {amount}, tiết kiệm như một ninja.",
      "{item} {amount}, rẻ gần bằng ly trà đá.",
      "Di chuyển nhẹ nhàng, ví cũng nhẹ nhàng.",
    ],
    medium: [
      "{amount} để đi lại. Hai cái chân chắc đang được nghỉ phép.",
      "{item} {amount}, đường xa thì ví cũng phải đi xa.",
      "Xăng xe, cuốc xe… ví bạn cũng đang chạy theo đó.",
    ],
    large: [
      "{amount} cho đi lại? Chuyến này chắc đi xa lắm.",
      "Bạn đi đâu mà tốn {amount} vậy, cho mình đi với.",
      "{item} {amount}. Ví bạn vừa có một chuyến đi dài.",
    ],
    huge: [
      "{amount} đi lại?! Bạn mua luôn chiếc xe à?",
      "Với {amount}, mình nghĩ bạn đang bay chứ không phải đi.",
      "Chuyến đi {amount}. Nhớ gửi ảnh cho ví xem, nó xứng đáng.",
    ],
  },
  home: {
    small: [
      "Mua {item} {amount}, nhà cửa thêm xinh một chút.",
      "{amount} cho nhà, một khoản nhỏ cho tổ ấm.",
      "Sửa sang lặt vặt {amount}. Bạn đúng là thợ khéo.",
    ],
    medium: [
      "{amount} cho nhà cửa. Tổ ấm cảm ơn, ví thì im lặng.",
      "{item} {amount}. Nhà đẹp thêm, ví mỏng thêm.",
      "Chăm nhà {amount}, xứng đáng mà, nhà là nơi để về.",
    ],
    large: [
      "{amount} cho nhà cửa, ví bạn vừa chuyển nhà luôn rồi.",
      "{item} {amount}… mong là món này dùng được mười năm.",
      "Hóa đơn nhà {amount}. Mình xin một phút im lặng.",
    ],
    huge: [
      "{amount}?! Bạn đang xây thêm tầng hả?",
      "Với {amount}, ngôi nhà chắc sắp lên báo kiến trúc.",
      "{item} {amount}. Ví bạn xin được ở nhờ một góc.",
    ],
  },
  stay: {
    small: [
      "Lưu trú {amount}? Bạn ngủ ở đâu mà rẻ vậy, chỉ mình với.",
      "{amount} chỗ ở, tiết kiệm đỉnh cao.",
      "{item} {amount}, ngủ ngon mà ví cũng ngon.",
    ],
    medium: [
      "{amount} một chỗ ngủ, mong là nệm êm đúng giá.",
      "{item} {amount}. Chúc bạn ngủ ngon, ví cũng cần nghỉ ngơi.",
      "Đặt phòng {amount}, đi chơi là phải ngủ cho đã.",
    ],
    large: [
      "{amount} tiền phòng! Có hồ bơi vô cực không đó?",
      "{item} {amount}. Gối chắc nhồi bằng lông thiên nga.",
      "Ngủ một đêm mà ví thức trắng luôn.",
    ],
    huge: [
      "{amount} lưu trú?! Bạn thuê nguyên khu nghỉ dưỡng hả?",
      "Với {amount}, mong là phòng có quản gia riêng.",
      "{item} {amount}. Ví bạn xin trả phòng sớm.",
    ],
  },
  fun: {
    small: [
      "Giải trí {amount}, vui mà không đau ví.",
      "{item} {amount}, niềm vui giá hời.",
      "Vui vẻ {amount}, mình duyệt cho qua.",
    ],
    medium: [
      "{amount} cho niềm vui. Cười nhiều vào cho đáng nha.",
      "{item} {amount}. Vui là chính, ví là phụ… hôm nay thôi đó.",
      "Chơi {amount}, nhớ chơi cho xứng.",
    ],
    large: [
      "{amount} giải trí! Vui tới mức ví cũng run theo nhạc.",
      "{item} {amount}. Mong đây là cuộc vui đáng nhớ.",
      "Bạn chơi lớn ghê, {amount} lận.",
    ],
    huge: [
      "{amount} để giải trí?! Bạn bao luôn cả khán phòng hả?",
      "Với {amount}, chắc bạn vừa tổ chức lễ hội riêng.",
      "{item} {amount}. Ví bạn xin nghỉ chơi vài tuần.",
    ],
  },
  shopping: {
    small: [
      "Mua sắm {amount}, nhẹ nhàng thôi, mình khen.",
      "{item} {amount}. Món nhỏ mà vui cả ngày.",
      "{amount} thôi à? Bạn đang tập kiềm chế đúng không?",
    ],
    medium: [
      "{item} {amount}. Đẹp thì có đẹp, nhưng giỏ hàng còn gì nữa không?",
      "{amount} cho mua sắm. Ứng dụng mua hàng chắc đang vẫy tay chào bạn.",
      "Chốt đơn {amount}! Ví vừa thở dài một cái.",
    ],
    large: [
      "{amount} cho Mua sắm… mình giả vờ không thấy nha.",
      "{item} {amount}. Mong nó làm bạn vui lâu hơn hóa đơn.",
      "Chốt đơn mạnh tay {amount}. Ví đang nhắn tin cầu cứu.",
    ],
    huge: [
      "{amount} mua sắm?! Bạn mua cả cửa hàng luôn hả?",
      "{item} {amount}. Mình cần một ly nước để bình tĩnh.",
      "Với {amount}, chắc shipper phải đi hai chuyến.",
    ],
  },
  health: {
    small: [
      "Sức khỏe {amount}, đầu tư nhỏ mà lời to.",
      "{item} {amount}. Khỏe là chính nha.",
      "Chăm bản thân {amount}, quá hời.",
    ],
    medium: [
      "{amount} cho sức khỏe, khoản này mình không chọc đâu. Mau khỏe nha!",
      "{item} {amount}. Tiền đi thì sức khỏe về.",
      "Đầu tư cho bản thân {amount}, ví hiểu mà.",
    ],
    large: [
      "{amount} cho sức khỏe. Giữ gìn nha, ví để sau.",
      "{item} {amount}. Khỏe mạnh để còn đi kiếm lại nha.",
      "Khoản lớn đó, nhưng sức khỏe thì không có giá.",
    ],
    huge: [
      "{amount}… khoản này mình không đùa nữa. Chúc bạn mau khỏe.",
      "{item} {amount}. Sức khỏe trên hết, ví xếp hàng sau.",
      "Khoản này lớn thật. Nghỉ ngơi đầy đủ nha.",
    ],
  },
  other: {
    small: [
      "{item} {amount}. Bí ẩn nhưng rẻ, mình thích.",
      "Khoản khác {amount}, nhỏ xinh.",
      "{amount} cho thứ gì đó… mình không hỏi nhiều.",
    ],
    medium: [
      "{item} {amount}. Mình tò mò nhưng mình lịch sự.",
      "{amount} vào mục Khác, nghe bí ẩn ghê.",
      "Khoản này không thuộc nhóm nào, tự do như gió.",
    ],
    large: [
      "{amount} cho mục Khác? Bạn có muốn kể mình nghe không?",
      "{item} {amount}. Bí ẩn lớn nhất tháng này.",
      "Mục Khác mà tận {amount}, chắc là chuyện dài.",
    ],
    huge: [
      "{amount} vào mục Khác?! Mình cần thêm thông tin đó.",
      "{item} {amount}. Ví bạn cũng đang hỏi: cái gì vậy?",
      "Khoản này lớn tới mức không danh mục nào chứa nổi.",
    ],
  },
};

export type BuddyExpense = { amount: number | null; item: string | null; category: Category | null };

/** The lines that fit an expense: its category and band, plus the general ones. */
export function linesFor(e: BuddyExpense): readonly string[] {
  if (e.amount === null || e.category === null) return GENERAL_LINES;
  return [...BUDDY_LINES[e.category][bandOf(e.amount)], ...GENERAL_LINES];
}

export function fillLine(template: string, e: BuddyExpense): string {
  const raw = (e.item ?? "").trim();
  const item = raw.length > BUDDY_ITEM_MAX ? `${raw.slice(0, BUDDY_ITEM_MAX - 1)}…` : raw || "Khoản này";
  const amount = e.amount === null ? "khoản này" : formatMoney(e.amount);
  return template.replaceAll("{item}", item).replaceAll("{amount}", amount);
}

/** A random fitting line, never `previous` (a template) when another one exists. */
export function pickLine(
  e: BuddyExpense,
  previous: string | null = null,
  random: () => number = Math.random,
): { template: string; text: string } {
  const all = linesFor(e);
  const choices = all.length > 1 ? all.filter((l) => l !== previous) : all;
  const template = choices[Math.floor(random() * choices.length)];
  return { template, text: fillLine(template, e) };
}
