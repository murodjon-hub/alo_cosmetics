/** Admin-panel Uzbek texts. */
export const TA = {
  welcome: '🔐 <b>Admin panel</b>\nKerakli bo‘limni tanlang 👇',
  leftAdmin: 'Mijoz menyusiga qaytdingiz.',

  // orders
  ordersAll: 'Barcha buyurtmalar',
  ordersNew: 'Yangi (kutilayotgan) buyurtmalar',
  ordersTitle: (label: string, page: number, pages: number, total: number) =>
    `📦 <b>${label}</b> — ${total} ta (${page}/${pages}):`,
  noOrders: 'Buyurtmalar topilmadi.',
  filterAll: 'Hammasi',
  newOrder: (num: string) => `🆕 <b>Yangi buyurtma ${num}</b>`,
  cancelReasonPrompt: (num: string) => `❌ <b>${num}</b> buyurtmani bekor qilish sababini yozing:`,
  invalidReason: 'Sabab kamida 3 ta belgidan iborat bo‘lishi kerak. Qaytadan kiriting:',
  statusChanged: (num: string, status: string) => `✅ ${num}: holat «${status}» ga o‘zgartirildi`,
  history: '🕓 <b>Holatlar tarixi:</b>',
  customerLink: 'Telegramda yozish',
  cancelReason: 'Bekor qilish sababi',

  // products
  productsTitle: (page: number, pages: number, total: number, category?: string) =>
    `🛍 <b>Mahsulotlar${category ? ` — ${category}` : ''}</b> — ${total} ta (${page}/${pages}):`,
  noProducts: 'Mahsulotlar yo‘q. «➕ Yangi mahsulot» tugmasi orqali qo‘shing.',
  addProduct: '➕ Yangi mahsulot',
  newName: '🆕 <b>Yangi mahsulot</b>\n\n1/6. Mahsulot nomini kiriting (masalan: <i>Snail Mucin 96% Essence</i>):',
  newBrand: '2/6. Brend nomini kiriting (masalan: <i>Dior</i>):',
  newCategory: '3/6. Kategoriyani tanlang:',
  newCategoryNone: 'Avval kamida bitta faol kategoriya yarating («📂 Kategoriyalar»).',
  newDescription: '4/6. Tavsif kiriting (yoki «⏭ O‘tkazib yuborish»):',
  newPhoto: '5/6. Mahsulot rasmini yuboring (yoki «⏭ O‘tkazib yuborish»):',
  newVariants: (currency: string) =>
    `6/6. Hajmlar, narx (${currency}) va zaxirani kiriting — har bir qatorda bitta hajm:\n<code>hajm narx soni</code>\n\nMasalan:\n<code>30 85000 10\n50 120000 5\n100 180000 3</code>`,
  invalidVariants:
    'Format noto‘g‘ri. Har bir qatorda: <code>hajm narx soni</code> (masalan <code>50 120000 5</code>). Hajmlar takrorlanmasin. Qaytadan kiriting:',
  previewTitle: '👀 <b>Ko‘rib chiqing:</b>',
  saveProduct: '💾 Saqlash',
  productCreated: '✅ Mahsulot qo‘shildi.',
  invalidText: (min: number, max: number) => `Matn ${min}–${max} belgi bo‘lishi kerak. Qaytadan kiriting:`,
  sendPhoto: 'Iltimos, rasm yuboring (fayl emas, foto sifatida).',
  editName: '✏️ Yangi nomni kiriting:',
  editBrand: '✏️ Yangi brendni kiriting:',
  editDescription: '✏️ Yangi tavsifni kiriting:',
  editPhoto: '🖼 Yangi rasmni yuboring:',
  editCategory: '📂 Yangi kategoriyani tanlang:',
  editPrice: (size: number, currency: string) => `💰 ${size} ml uchun yangi narxni kiriting (${currency}):`,
  editStock: (size: number) => `📦 ${size} ml uchun yangi zaxira sonini kiriting:`,
  addVariant: (currency: string) =>
    `➕ Yangi hajm: <code>hajm narx soni</code> formatida kiriting (narx ${currency}da).\nMasalan: <code>75 150000 4</code>`,
  invalidPrice: 'Narx noto‘g‘ri. Faqat musbat son kiriting (masalan 120000):',
  invalidStock: 'Zaxira 0 dan 1 000 000 gacha butun son bo‘lishi kerak:',
  saved: '✅ Saqlandi.',
  activated: '✅ Faollashtirildi',
  deactivated: '🚫 Faolsizlantirildi',
  deleteConfirm: (name: string) =>
    `🗑 <b>${name}</b> o‘chirilsinmi?\n\nAgar mahsulot buyurtmalarda ishtirok etgan bo‘lsa, u arxivlanadi (buyurtmalar tarixi saqlanadi).`,
  productDeleted: '🗑 Mahsulot o‘chirildi.',
  productArchived: '📦 Mahsulot arxivlandi (buyurtmalar tarixida qoldi).',
  variantDeleted: '🗑 Hajm o‘chirildi.',
  variantArchived: '📦 Hajm buyurtmalarda ishtirok etgani uchun faolsizlantirildi.',
  variantMenu: (size: number) => `💧 <b>${size} ml</b> — nimani o‘zgartirasiz?`,
  active: '🟢 Faol',
  inactive: '🔴 Faol emas',
  noPhoto: '(rasm yo‘q)',

  // categories
  categoriesTitle: '📂 <b>Kategoriyalar</b>:',
  noCategories: 'Kategoriyalar yo‘q.',
  addCategory: '➕ Yangi kategoriya',
  categoryNamePrompt: '📂 Kategoriya nomini kiriting (2–64 belgi):',
  categoryRenamePrompt: '✏️ Kategoriyaning yangi nomini kiriting:',
  categoryCreated: '✅ Kategoriya yaratildi.',
  categoryDetail: (name: string, count: number, active: boolean) =>
    `📂 <b>${name}</b>\nMahsulotlar: ${count} ta\nHolat: ${active ? '🟢 Faol' : '🔴 Faol emas'}`,

  // customers
  customersTitle: (page: number, pages: number, total: number) => `👥 <b>Mijozlar</b> — ${total} ta (${page}/${pages}):`,
  noCustomers: 'Mijozlar hali yo‘q.',

  // stats
  statsTitle: '📊 <b>Statistika</b>',

  // settings
  settingsTitle: '⚙️ <b>Sozlamalar</b>',
  settingsNote:
    'Sozlamalar server muhit o‘zgaruvchilari (.env) orqali boshqariladi. O‘zgartirish uchun .env faylini tahrirlab, botni qayta ishga tushiring.',
} as const;
