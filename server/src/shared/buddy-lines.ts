// "Trợ lý vui vẻ" (spec 016): the buddy's fixed lines, used by the client (part A, and offline in part B)
// and by the server as the fallback for AI comments (part B). Reviewed as UI copy (ui-copy-vi.md).
// `{item}` is the expense's "nội dung" (cut to 30 characters), `{amount}` its amount ("45.000 ₫"),
// `{total}` this month's total (part D, only in lines for a month over the limit).
import { formatMoney } from "./money";
import type { Category } from "./expense";

export const BUDDY_NAME = "Trợ lý vui vẻ";
/** Shown while the AI comment is on its way; the bubble draws the "…" as three animated dots. */
export const BUDDY_THINKING_WORD = "Đang nghĩ";
export const BUDDY_THINKING = `${BUDDY_THINKING_WORD}…`;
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
  "Đã ghi {amount}. Tôi đang theo dõi, nhẹ nhàng thôi.",
  "Thêm một khoản nữa vào sổ, kỷ luật đó!",
  "{item} đã vào sổ. Biết tiền đi đâu là thắng một nửa rồi.",
  "Tôi ghi nhận {amount}. Cố lên, cuối tháng còn xa.",
];

export const BUDDY_LINES: Record<Category, Record<Band, readonly string[]>> = {
  food: {
    small: [
      "Lại {item} à? Ví của bạn bắt đầu biết sợ rồi đó.",
      "{amount} cho {item}… nhỏ thôi mà có võ.",
      "Ăn vặt {amount} thôi, tôi duyệt. Nhưng tôi đang đếm đó nha.",
    ],
    medium: [
      "{item} {amount}! Bụng no rồi, giờ tới lượt ví đói.",
      "Bữa này {amount}, mong là ngon đúng với giá tiền.",
      "Ăn uống là chuyện lớn, {amount} cũng là chuyện lớn luôn.",
    ],
    large: [
      "{amount} cho một bữa ăn? Món đó có dát vàng không vậy?",
      "{item} giá {amount}… tôi xin phép ngất nhẹ.",
      "Bữa này chắc ăn bằng muỗng bạc. {amount} lận đó!",
    ],
    huge: [
      "{amount} cho ăn uống?! Bạn mua luôn nhà hàng hả?",
      "Tôi vừa thấy {amount} cho {item}. Tôi cần ngồi xuống một chút.",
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
      "Đi chợ {amount}, tôi đoán là có lạc vào khu hải sản.",
    ],
    huge: [
      "{amount} tiền chợ?! Bạn mua luôn cái sạp hả?",
      "Với {amount}, chắc bạn tích trữ cho ba mùa đông.",
      "Tôi kiểm tra lại rồi, đúng là {amount} cho {item}. Ôi trời.",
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
      "Bạn đi đâu mà tốn {amount} vậy, cho tôi đi với.",
      "{item} {amount}. Ví bạn vừa có một chuyến đi dài.",
    ],
    huge: [
      "{amount} đi lại?! Bạn mua luôn chiếc xe à?",
      "Với {amount}, tôi nghĩ bạn đang bay chứ không phải đi.",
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
      "Hóa đơn nhà {amount}. Tôi xin một phút im lặng.",
    ],
    huge: [
      "{amount}?! Bạn đang xây thêm tầng hả?",
      "Với {amount}, ngôi nhà chắc sắp lên báo kiến trúc.",
      "{item} {amount}. Ví bạn xin được ở nhờ một góc.",
    ],
  },
  stay: {
    small: [
      "Lưu trú {amount}? Bạn ngủ ở đâu mà rẻ vậy, chỉ tôi với.",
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
      "Vui vẻ {amount}, tôi duyệt cho qua.",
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
      "Mua sắm {amount}, nhẹ nhàng thôi, tôi khen.",
      "{item} {amount}. Món nhỏ mà vui cả ngày.",
      "{amount} thôi à? Bạn đang tập kiềm chế đúng không?",
    ],
    medium: [
      "{item} {amount}. Đẹp thì có đẹp, nhưng giỏ hàng còn gì nữa không?",
      "{amount} cho mua sắm. Ứng dụng mua hàng chắc đang vẫy tay chào bạn.",
      "Chốt đơn {amount}! Ví vừa thở dài một cái.",
    ],
    large: [
      "{amount} cho Mua sắm… tôi giả vờ không thấy nha.",
      "{item} {amount}. Mong nó làm bạn vui lâu hơn hóa đơn.",
      "Chốt đơn mạnh tay {amount}. Ví đang nhắn tin cầu cứu.",
    ],
    huge: [
      "{amount} mua sắm?! Bạn mua cả cửa hàng luôn hả?",
      "{item} {amount}. Tôi cần một ly nước để bình tĩnh.",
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
      "{amount} cho sức khỏe, khoản này tôi không chọc đâu. Mau khỏe nha!",
      "{item} {amount}. Tiền đi thì sức khỏe về.",
      "Đầu tư cho bản thân {amount}, ví hiểu mà.",
    ],
    large: [
      "{amount} cho sức khỏe. Giữ gìn nha, ví để sau.",
      "{item} {amount}. Khỏe mạnh để còn đi kiếm lại nha.",
      "Khoản lớn đó, nhưng sức khỏe thì không có giá.",
    ],
    huge: [
      "{amount}… khoản này tôi không đùa nữa. Chúc bạn mau khỏe.",
      "{item} {amount}. Sức khỏe trên hết, ví xếp hàng sau.",
      "Khoản này lớn thật. Nghỉ ngơi đầy đủ nha.",
    ],
  },
  other: {
    small: [
      "{item} {amount}. Bí ẩn nhưng rẻ, tôi thích.",
      "Khoản khác {amount}, nhỏ xinh.",
      "{amount} cho thứ gì đó… tôi không hỏi nhiều.",
    ],
    medium: [
      "{item} {amount}. Tôi tò mò nhưng tôi lịch sự.",
      "{amount} vào mục Khác, nghe bí ẩn ghê.",
      "Khoản này không thuộc nhóm nào, tự do như gió.",
    ],
    large: [
      "{amount} cho mục Khác? Bạn có muốn kể tôi nghe không?",
      "{item} {amount}. Bí ẩn lớn nhất tháng này.",
      "Mục Khác mà tận {amount}, chắc là chuyện dài.",
    ],
    huge: [
      "{amount} vào mục Khác?! Tôi cần thêm thông tin đó.",
      "{item} {amount}. Ví bạn cũng đang hỏi: cái gì vậy?",
      "Khoản này lớn tới mức không danh mục nào chứa nổi.",
    ],
  },
};

export type BuddyExpense = {
  amount: number | null;
  item: string | null;
  category: Category | null;
  /** This month's total with this expense in it (part D); missing or null when it is not known or does not apply. */
  monthTotal?: number | null;
};

// Personalities the user picks from in Settings. Each has its own voice (how it calls itself and the
// user), a greeting, a sub-line, and fixed lines for when the AI is not available. Hớn Hở is the default
// and uses the category lines above; the others have lines per amount band.
export const PERSONA_IDS = ["honho", "chillba", "sassy", "meday"] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];
export const DEFAULT_PERSONA: PersonaId = "honho";

export function isPersona(v: unknown): v is PersonaId {
  return typeof v === "string" && (PERSONA_IDS as readonly string[]).includes(v);
}

/** Moments the buddy may comment on besides a new expense: opening a sheet, an expense, Statistics, saving an edit. */
export const BUDDY_EVENTS = ["sheet", "expense", "stats", "edit"] as const;
export type BuddyEvent = (typeof BUDDY_EVENTS)[number];

export type Persona = {
  name: string;
  description: string;
  greeting: string;
  /** Lines per amount band, or null to use the category lines (Hớn Hở). */
  bands: Record<Band, readonly string[]> | null;
  general: readonly string[];
  /** Short lines for the other moments; no placeholders. */
  events: Record<BuddyEvent, readonly string[]>;
  /** Part D: lines for a month whose total is above `above`, instead of the band lines; they may use `{total}`. */
  over?: { above: number; lines: readonly string[] };
  /** Part D: categories with lines of their own, used whatever the amount or the month's total. */
  gentle?: Partial<Record<Category, readonly string[]>>;
};

export const PERSONAS: Record<PersonaId, Persona> = {
  honho: {
    name: "Hớn Hở",
    description: "Tôi sẽ ở đây và mừng cho bạn 🥳🙌",
    greeting: "Thêm khoản chi đi, tôi nhận xét liền!",
    bands: null,
    general: GENERAL_LINES,
    events: {
      sheet: [
        "Mở sổ ra xem nè! Bạn chăm chỉ quá trời luôn!",
        "Sổ sách gọn gàng ghê, tôi muốn vỗ tay quá!",
        "Bạn lại xem sổ nữa hả? Tôi mừng ghê!",
        "Nhiều khoản chi ghê, tôi đếm không xuể luôn!",
      ],
      expense: [
        "Xem kỹ từng khoản luôn hả? Bạn cẩn thận quá trời!",
        "Khoản này nhìn gần còn dễ thương hơn nữa!",
        "Tôi nhớ khoản này nè! Vui ghê!",
      ],
      stats: [
        "Biểu đồ kìa! Tôi không hiểu lắm nhưng nhìn đẹp quá!",
        "Bạn xem thống kê luôn hả? Đúng là người lớn rồi!",
        "Tiền đi đâu hết rồi ta? Để tôi nhìn cùng bạn nha!",
        "Màu sắc lung linh ghê, tôi mừng quá đi!",
      ],
      edit: [
        "Sửa xong rồi! Khoản này giờ đẹp như mới luôn!",
        "Bạn sửa kỹ ghê, tôi tự hào về bạn quá!",
        "Đã cập nhật! Tôi nhảy cẫng lên vì bạn đó!",
      ],
    },
  },
  chillba: {
    name: "Chillba",
    description: "Daddy chill 😎🌴",
    greeting: "Ghi khoản chi đi em, anh ngồi chill ở đây.",
    bands: {
      small: [
        "{amount} thôi mà, chill đi em.",
        "{item} {amount}. Nhỏ xíu, cứ tận hưởng.",
        "Khoản nhỏ, vibe lớn. Ổn áp.",
      ],
      medium: [
        "{item} {amount}. Tiền đi nhẹ như gió chiều.",
        "{amount} hả? Thở đều, mọi chuyện vẫn chill.",
        "{amount} cho {item}, đáng để tận hưởng mà em.",
      ],
      large: [
        "{amount}. Hơi to, nhưng daddy vẫn bình tĩnh.",
        "{item} {amount}. Relax, tiền rồi sẽ về.",
        "Khoản này nặng ký đó. Mà thôi, chill.",
      ],
      huge: [
        "{amount}… daddy tháo kính ra nhìn lại rồi. Vẫn chill.",
        "{item} {amount}. Sống có một lần, cứ tận hưởng đi em.",
        "Khoản lớn vậy mà em vẫn ngầu. Anh nể.",
      ],
    },
    general: [
      "Ghi xong rồi, giờ nằm xuống nghỉ chút đi em.",
      "{item} vào sổ. Nhẹ nhàng thôi.",
      "Mọi thứ vẫn ổn, cứ chill.",
    ],
    events: {
      sheet: [
        "Xem sổ hả em? Cứ thong thả mà lướt.",
        "Sổ vẫn ở đây, tiền vẫn bay. Chill.",
        "Lướt sổ nhẹ nhàng thôi em, không vội.",
        "Nhìn sổ mà anh thấy bình yên ghê.",
      ],
      expense: [
        "Soi kỹ khoản này hả em? Thong thả thôi.",
        "Khoản này đó em. Nhìn xong rồi chill tiếp.",
        "Chi tiết rõ ràng. Anh thấy bình yên.",
      ],
      stats: [
        "Thống kê đó em. Nhìn cho biết, rồi chill tiếp.",
        "Biểu đồ lên xuống như sóng biển. Relax.",
        "Số má để đó, mình cứ tận hưởng em.",
        "Daddy liếc qua rồi. Ổn, không có gì phải lo.",
      ],
      edit: [
        "Sửa xong rồi hả em? Nhẹ nhàng, gọn gàng.",
        "Chỉnh lại chút cho chuẩn. Anh thích sự chill này.",
        "Cập nhật xong. Giờ thì ngả lưng được rồi.",
      ],
    },
  },
  sassy: {
    name: "Sassy",
    description: "Chuỵ sẽ ở đây và đánh phấn cùng cưng 💅💄",
    greeting: "Cưng tiêu gì cứ ghi vào, chuỵ duyệt hết.",
    bands: {
      small: [
        "{amount} thôi hả cưng? Tiêu nữa đi, chuỵ cho phép.",
        "{item} {amount}. Nhỏ mà có gu đó cưng.",
        "Khoản nhỏ xinh như móng tay chuỵ vậy.",
      ],
      medium: [
        "{item} {amount}. Chuỵ thích cách tiêu tiền của cưng.",
        "{amount}? Đẳng cấp vậy mới xứng với cưng.",
        "Chơi tới luôn cưng, {amount} chỉ là con số.",
      ],
      large: [
        "{amount} cho {item}? Slay quá cưng ơi!",
        "Tiêu vậy mới gọi là sống, chuỵ tự hào về cưng.",
        "Ví mỏng nhưng thần thái dày, chơi tới luôn cưng!",
      ],
      huge: [
        "{amount}! Chuỵ phải dặm lại phấn vì choáng đó cưng.",
        "{item} {amount}. Nữ hoàng tiêu tiền là đây chứ đâu.",
        "Khoản này sang chảnh dữ, chuỵ xin quỳ.",
      ],
    },
    general: [
      "Ghi sổ xong rồi, giờ đi làm nails thôi cưng.",
      "{item} {amount}, gu này chuỵ duyệt.",
      "Cưng tiêu đẹp lắm, cứ vậy mà phát huy.",
    ],
    events: {
      sheet: [
        "Mở sổ khoe chiến tích hả cưng? Chuỵ thích.",
        "Sổ của cưng nhìn sang chảnh ghê ta.",
        "Lướt sổ mà như lướt sàn diễn vậy đó cưng.",
        "Toàn khoản có gu, chuỵ duyệt hết nha cưng.",
      ],
      expense: [
        "Soi kỹ món này hả cưng? Gu xịn thì phải ngắm lâu.",
        "Khoản này đáng tiền đó cưng, chuỵ công nhận.",
        "Nhìn chi tiết mới thấy cưng tiêu có tâm ghê.",
      ],
      stats: [
        "Thống kê đẹp như bảng màu son của chuỵ vậy.",
        "Nhìn biểu đồ là biết cưng sống hết mình.",
        "Cưng tiêu đâu ra đó, slay từng mục luôn.",
        "Đừng nhìn số, nhìn thần thái thôi cưng.",
      ],
      edit: [
        "Sửa lại cho chuẩn chỉnh, đúng gu chuỵ luôn.",
        "Chỉnh tinh tế ghê, như dặm lại phấn vậy đó cưng.",
        "Xong rồi cưng, sổ lại lung linh như móng chuỵ.",
      ],
    },
  },
  meday: {
    name: "Mẹ đây",
    description: "Mẹ sẽ ở đây và đánh con 🩴💢",
    greeting: "Tiêu gì thì khai hết ra đây, mẹ xem nào.",
    bands: {
      small: [
        "{amount} thôi hả? Mẹ tạm tha, nhưng mẹ ghi sổ hết đấy.",
        "{item} {amount}. Ít thì ít, mẹ vẫn đang nhìn con đó.",
        "Khoản nhỏ, mẹ cho qua. Đừng thấy mẹ hiền mà làm tới.",
      ],
      medium: [
        "{item} {amount}? Tiền chứ có phải lá mít đâu con!",
        "Lại {amount} nữa. Mẹ bắt đầu đi tìm cái dép rồi đó.",
        "{amount} cho {item}. Con ơi là con, tiền đâu phải nước lã!",
      ],
      large: [
        "{amount}?! Chổi lông gà của mẹ đâu rồi nhỉ?",
        "{item} {amount}. Mẹ đếm đến ba, con giải thích đi. Một…",
        "Tiêu {amount} mà tay không run hả con? Tay mẹ đang run vì cầm dép nè.",
      ],
      huge: [
        "{amount}?! Đứng im đó, mẹ đi lấy cây chổi lông gà!",
        "{item} {amount}. Con tưởng mẹ in ra tiền hả con?",
        "Trời đất ơi, {amount}! Dép mẹ cầm sẵn trên tay rồi nha.",
      ],
    },
    general: [
      "Ghi sổ rồi đó hả? Ghi thì ghi, mẹ vẫn chưa hết giận đâu.",
      "{item} vào sổ. Mẹ nhớ hết, cuối tháng mẹ tính một thể.",
      "Mẹ thấy {amount} rồi nha. Liệu mà tiêu cho đàng hoàng.",
    ],
    events: {
      sheet: [
        "Mở sổ ra rồi hả? Để mẹ soi từng dòng một.",
        "Sổ sách đây rồi. Con ngồi im, mẹ kiểm tra.",
        "Nhiều khoản quá ha. Để mẹ đeo kính vào đã.",
        "Xem sổ là tốt. Xem xong bớt tiêu lại cho mẹ nhờ.",
      ],
      expense: [
        "Khoản này hả? Mẹ nhớ, mẹ chưa quên đâu.",
        "Soi lại cho kỹ đi, xem có đáng đồng tiền không.",
        "Nhìn gì mà nhìn lâu vậy, thấy xót chưa con?",
      ],
      stats: [
        "Biểu đồ đây rồi. Giờ thì hết chối với mẹ nha.",
        "Nhìn cái vòng tròn đó đi, tiền của con chạy hết vào đấy.",
        "Thống kê rõ rành rành. Mẹ đi tìm dép đây.",
        "Mẹ không rành biểu đồ, nhưng đếm tiền thì mẹ giỏi lắm đó.",
      ],
      edit: [
        "Sửa lại hả? Sửa số chứ có sửa được ví đâu con.",
        "Chỉnh xong rồi đó. Đừng tưởng sửa là mẹ không thấy.",
        "Sửa cho đúng là ngoan. Mẹ bớt giận được một chút.",
      ],
    },
    over: {
      above: 10_000_000,
      lines: [
        "Tháng này {total} rồi mà còn {item}?! Ra đây mẹ bảo!",
        "{total} một tháng! Mẹ đếm đến ba là cất ví ngay. Một… hai…",
        "Quá mười triệu rồi vẫn tiêu thêm {amount}? Chổi lông gà đâu, dép đâu, ra hết đây!",
        "Tháng này con tiêu {total}. Mẹ hết nói nhẹ được rồi, đưa ví đây mẹ giữ!",
        "Lại {amount} nữa, tổng {total} rồi đó! Ví con kêu cứu, mẹ nghe thấy tận đây!",
        "{total} rồi con ơi! Từ giờ tới cuối tháng, mua gì cũng phải xin mẹ trước.",
      ],
    },
    gentle: {
      health: [
        "{item} {amount}. Khoản này mẹ không mắng, ốm đau phải lo cho tới nơi.",
        "Tiền thuốc men thì mẹ không tiếc. Uống đủ, ngủ sớm, nghe chưa con.",
        "{amount} cho sức khỏe à? Thôi, lần này mẹ cất dép. Mau khỏe nha con.",
      ],
    },
  },
};

/** Part D: the month's total is known and above the personality's limit. */
export function isOverLimit(e: BuddyExpense, persona: PersonaId): boolean {
  const over = PERSONAS[persona].over;
  return over !== undefined && typeof e.monthTotal === "number" && e.monthTotal > over.above;
}

/**
 * The lines that fit an expense for a personality: its category (Hớn Hở) or band, plus the general ones.
 * Part D: a category the personality is gentle with, then a month over its limit, come first and stand alone.
 */
export function linesFor(e: BuddyExpense, persona: PersonaId): readonly string[] {
  const p = PERSONAS[persona];
  if (e.amount === null) return p.general;
  const gentle = e.category === null ? undefined : p.gentle?.[e.category];
  if (gentle) return gentle;
  if (isOverLimit(e, persona)) return p.over!.lines;
  if (p.bands) return [...p.bands[bandOf(e.amount)], ...p.general];
  if (e.category === null) return p.general;
  return [...BUDDY_LINES[e.category][bandOf(e.amount)], ...p.general];
}

export function fillLine(template: string, e: BuddyExpense): string {
  const raw = (e.item ?? "").trim();
  const item = raw.length > BUDDY_ITEM_MAX ? `${raw.slice(0, BUDDY_ITEM_MAX - 1)}…` : raw || "Khoản này";
  const amount = e.amount === null ? "khoản này" : formatMoney(e.amount);
  const total = typeof e.monthTotal === "number" ? formatMoney(e.monthTotal) : "ngần này";
  return template.replaceAll("{item}", item).replaceAll("{amount}", amount).replaceAll("{total}", total);
}

/** A random line of `lines`, never `previous` when another one exists. */
export function pickFrom(lines: readonly string[], previous: string | null, random: () => number = Math.random): string {
  const choices = lines.length > 1 ? lines.filter((l) => l !== previous) : lines;
  return choices[Math.floor(random() * choices.length)];
}

/** A random fitting line for a personality, never `previous` (a template) when another one exists. */
export function pickLine(
  e: BuddyExpense,
  persona: PersonaId,
  previous: string | null = null,
  random: () => number = Math.random,
): { template: string; text: string } {
  const template = pickFrom(linesFor(e, persona), previous, random);
  return { template, text: fillLine(template, e) };
}
