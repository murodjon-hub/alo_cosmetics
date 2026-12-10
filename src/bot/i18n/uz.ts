import { OrderStatus } from '@prisma/client';

/** All user-facing Uzbek (Latin) texts live here. Values containing HTML are already safe. */
export const BTN = {
  // customer main menu (reply keyboard)
  products: '🛍 Mahsulotlar',
  search: '🔎 Qidirish',
  cart: '🛒 Savatcham',
  myOrders: '📦 Buyurtmalarim',
  contact: '📞 Aloqa',
  adminPanel: '🔐 Admin panel',

  // admin main menu (reply keyboard)
  aOrders: '📦 Buyurtmalar',
  aNewOrders: '🆕 Yangi buyurtmalar',
  aProducts: '🛍 Mahsulotlar boshqaruvi',
  aCategories: '📂 Kategoriyalar',
  aCustomers: '👥 Mijozlar',
  aStats: '📊 Statistika',
  aSettings: '⚙️ Sozlamalar',
  aExit: '🏠 Mijoz menyusi',

  // common
  back: '⬅️ Orqaga',
  home: '🏠 Bosh menyu',
  cancel: '❌ Bekor qilish',
  skip: '⏭ O‘tkazib yuborish',
  confirm: '✅ Tasdiqlash',
  yes: '✅ Ha',
  no: '❌ Yo‘q',
  prev: '◀️',
  next: '▶️',

  // catalog / cart
  addToCart: '🛒 Savatchaga qo‘shish',
  goToCart: '🛒 Savatchaga o‘tish',
  continueShopping: '🛍 Xaridni davom ettirish',
  checkout: '✅ Buyurtma berish',
  clearCart: '🗑 Savatchani tozalash',
  shareContact: '📱 Raqamni yuborish',
  allCategories: '📂 Barcha kategoriyalar',
} as const;

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: '🕐 Kutilmoqda',
  CONFIRMED: '✅ Tasdiqlangan',
  CONTACTED: '📞 Mijoz bilan bog‘lanildi',
  SHIPPING: '🚚 Yetkazilmoqda',
  DELIVERED: '📦 Yetkazib berildi',
  CANCELLED: '❌ Bekor qilingan',
};

/** Admin action buttons that move an order INTO the given status. */
export const STATUS_ACTION: Record<OrderStatus, string> = {
  PENDING: '🕐 Kutilmoqda',
  CONFIRMED: '✅ Tasdiqlash',
  CONTACTED: '📞 Bog‘lanildi',
  SHIPPING: '🚚 Yetkazishga berildi',
  DELIVERED: '📦 Yetkazildi',
  CANCELLED: '❌ Bekor qilish',
};

/** Message sent to the customer when their order moves into a status. */
export const STATUS_CUSTOMER_MESSAGE: Record<OrderStatus, string> = {
  PENDING: 'Buyurtmangiz qabul qilindi.',
  CONFIRMED: 'Buyurtmangiz tasdiqlandi. Tez orada siz bilan bog‘lanamiz.',
  CONTACTED: 'Operatorimiz siz bilan bog‘landi. Buyurtmangiz tayyorlanmoqda.',
  SHIPPING: 'Buyurtmangiz yo‘lda! Kuryer tez orada yetkazib beradi.',
  DELIVERED: 'Buyurtmangiz yetkazib berildi. Xaridingiz uchun rahmat! 🌸',
  CANCELLED: 'Buyurtmangiz bekor qilindi.',
};

export const T = {
  welcome: (name: string, shop: string) =>
    `Assalomu alaykum, <b>${name}</b>! 👋\n\n<b>${shop}</b> botiga xush kelibsiz.\nOriginal kosmetika mahsulotlarini qulay narxda buyurtma qiling.\n\nQuyidagi menyudan tanlang 👇`,
  mainMenu: 'Bosh menyu 👇',
  unknownCommand: 'Iltimos, quyidagi menyudan foydalaning 👇',
  privateOnly: 'Bot faqat shaxsiy chatda ishlaydi.',

  // catalog
  chooseCategory: '📂 <b>Kategoriyani tanlang:</b>',
  noCategories: 'Hozircha mahsulotlar mavjud emas. Tez orada yangi mahsulotlar qo‘shiladi! 🌸',
  categoryProducts: (name: string, page: number, pages: number) =>
    `📂 <b>${name}</b>\nMahsulotni tanlang (${page}/${pages}):`,
  noProductsInCategory: 'Bu kategoriyada hozircha mahsulot yo‘q.',
  productUnavailable: 'Bu mahsulot hozirda mavjud emas.',
  addedToCart: (name: string, size: number) => `✅ ${name} (${size} ml) savatchaga qo‘shildi`,
  chooseSize: '👇 Hajmni tanlab savatchaga qo‘shing:',

  // search
  searchPrompt: '🔎 Mahsulot nomi yoki brendini kiriting (kamida 2 ta harf):',
  searchTooShort: 'Kamida 2 ta harf kiriting.',
  searchResults: (q: string, page: number, pages: number) => `🔎 «${q}» bo‘yicha natijalar (${page}/${pages}):`,
  searchEmpty: (q: string) => `🔎 «${q}» bo‘yicha hech narsa topilmadi. Boshqa so‘z bilan urinib ko‘ring.`,

  // cart
  cartEmpty: '🛒 Savatchangiz bo‘sh.\n\n«🛍 Mahsulotlar» bo‘limidan mahsulot tanlang.',
  cartTitle: '🛒 <b>Savatchangiz</b>',
  cartTotal: 'Jami',
  cartUnavailableNote: '⚠️ Belgilangan mahsulotlar hozir yetarli emas — miqdorini kamaytiring yoki o‘chiring.',
  cartCleared: 'Savatcha tozalandi.',
  itemRemoved: 'Mahsulot o‘chirildi',
  quantityUpdated: 'Miqdor yangilandi',

  // checkout
  checkoutName: '👤 <b>1/4.</b> Ism va familiyangizni kiriting:',
  checkoutPhone:
    '📱 <b>2/4.</b> Telefon raqamingizni yuboring.\nPastdagi «📱 Raqamni yuborish» tugmasini bosing yoki raqamni yozing (masalan: +998 90 123 45 67):',
  checkoutAddress: '📍 <b>3/4.</b> Yetkazib berish manzilini to‘liq kiriting (shahar, tuman, ko‘cha, uy):',
  checkoutNote: '📝 <b>4/4.</b> Buyurtmaga izoh qoldirasizmi? (ixtiyoriy)\nIzohni yozing yoki «⏭ O‘tkazib yuborish» tugmasini bosing.',
  invalidName: 'Ism 2 tadan 128 tagacha belgidan iborat bo‘lishi kerak. Qaytadan kiriting:',
  invalidPhone: 'Telefon raqami noto‘g‘ri. Masalan: +998 90 123 45 67 yoki 90 123 45 67. Qaytadan kiriting:',
  foreignContact: 'Iltimos, o‘zingizning raqamingizni yuboring.',
  invalidAddress: 'Manzil 5 tadan 500 tagacha belgidan iborat bo‘lishi kerak. Qaytadan kiriting:',
  invalidNote: 'Izoh 500 belgidan oshmasligi kerak. Qaytadan kiriting:',
  checkoutSummaryTitle: '🧾 <b>Buyurtmangizni tekshiring</b>',
  paymentCash: '💵 To‘lov: yetkazib berilganda naqd pul',
  checkoutConfirmQuestion: 'Hammasi to‘g‘rimi? Buyurtmani tasdiqlang 👇',
  checkoutCancelled: 'Buyurtma berish bekor qilindi. Savatchangiz saqlanib qoldi.',
  checkoutExpired: 'Bu tasdiqlash eskirgan. Iltimos, buyurtmani qaytadan rasmiylashtiring.',
  orderPlaced: (num: string) =>
    `🎉 <b>Rahmat! Buyurtmangiz qabul qilindi.</b>\n\nBuyurtma raqami: <b>${num}</b>\nTez orada operatorimiz siz bilan bog‘lanadi.\n\n«📦 Buyurtmalarim» bo‘limida holatini kuzatishingiz mumkin.`,
  orderAlreadyPlaced: (num: string) => `Bu buyurtma allaqachon qabul qilingan: <b>${num}</b>`,
  orderProcessing: 'Buyurtma yuborilmoqda…',
  summaryConfirmed: '✅ Tasdiqlandi',

  // my orders
  myOrdersTitle: (page: number, pages: number) => `📦 <b>Buyurtmalarim</b> (${page}/${pages}):`,
  noOrders: 'Sizda hali buyurtmalar yo‘q.',
  orderStatusChanged: (num: string, status: string, text: string) =>
    `🔔 <b>Buyurtma ${num}</b>\nYangi holat: <b>${status}</b>\n\n${text}`,

  // contact
  contact: (shop: string, phone?: string, username?: string, hours?: string) =>
    [
      `📞 <b>${shop} — aloqa</b>`,
      '',
      phone ? `☎️ Telefon: ${phone}` : '',
      username ? `💬 Telegram: @${username}` : '',
      hours ? `🕐 Ish vaqti: ${hours}` : '',
      '',
      'Savollaringiz bo‘lsa, bemalol yozing!',
    ]
      .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
      .join('\n'),

  // generic
  cancelled: 'Bekor qilindi.',
  genericError: '⚠️ Kutilmagan xatolik yuz berdi. Iltimos, birozdan so‘ng qayta urinib ko‘ring.',
  tooFast: '⏳ Juda tez! Bir oz kuting.',
  forbidden: '⛔ Bu bo‘lim faqat administratorlar uchun.',
  expiredButton: 'Bu tugma eskirgan. Menyudan qaytadan tanlang.',
  stockOk: '✅ Mavjud',
  stockLow: (n: number) => `⚠️ Kam qoldi (${n} ta)`,
  stockOut: '❌ Tugagan',
  sizes: '💧 <b>Hajmlar va narxlar:</b>',
  noSizes: 'Hozircha sotuvda hajmlar yo‘q.',
  pcs: 'ta',
} as const;
