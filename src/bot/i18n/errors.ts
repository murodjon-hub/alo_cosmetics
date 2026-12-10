import { OrderStatus } from '@prisma/client';
import { DomainError } from '../../common/errors/domain-error';
import { escapeHtml } from '../../common/utils/html';
import { STATUS_LABEL } from './uz';

/** Translate a business error into a safe, human-readable Uzbek message (HTML-escaped). */
export function domainErrorMessage(error: DomainError): string {
  const p = error.params;
  switch (error.code) {
    case 'FORBIDDEN':
      return '⛔ Bu amal uchun ruxsat yo‘q.';
    case 'NOT_FOUND':
      return 'Ma’lumot topilmadi yoki o‘chirilgan.';
    case 'VALIDATION':
      return 'Kiritilgan ma’lumot noto‘g‘ri. Iltimos, tekshirib qayta kiriting.';
    case 'OUT_OF_STOCK':
      return Number(p.available) > 0
        ? `«${escapeHtml(p.name)}» (${escapeHtml(p.size)} ml) dan faqat ${escapeHtml(p.available)} ta qoldi.`
        : `«${escapeHtml(p.name)}» (${escapeHtml(p.size)} ml) hozircha tugagan.`;
    case 'PRODUCT_UNAVAILABLE':
      return p.name
        ? `«${escapeHtml(p.name)}» hozirda sotuvda emas. Uni savatchadan o‘chiring.`
        : 'Bu mahsulot hozirda sotuvda emas.';
    case 'CART_EMPTY':
      return 'Savatchangiz bo‘sh.';
    case 'CART_LIMIT':
      return `Bitta mahsulotdan ko‘pi bilan ${escapeHtml(p.max)} ta buyurtma qilish mumkin.`;
    case 'CART_CHANGED':
      return 'Savatchadagi narx yoki mahsulotlar o‘zgardi. Iltimos, savatchani tekshirib, qayta buyurtma bering.';
    case 'INVALID_STATUS_TRANSITION': {
      const from = STATUS_LABEL[p.from as OrderStatus] ?? p.from;
      const to = STATUS_LABEL[p.to as OrderStatus] ?? p.to;
      return `Holatni «${escapeHtml(from)}» dan «${escapeHtml(to)}» ga o‘zgartirib bo‘lmaydi.`;
    }
    case 'CONCURRENT_MODIFICATION':
      return 'Buyurtma hozirgina boshqa administrator tomonidan o‘zgartirildi. Ro‘yxatni yangilang.';
    case 'RATE_LIMITED':
      return '⏳ Juda ko‘p urinish. Birozdan so‘ng qayta urinib ko‘ring.';
    case 'DUPLICATE':
      return 'Bunday yozuv allaqachon mavjud.';
    case 'IN_USE':
      return 'Bu yozuv ishlatilmoqda, uni o‘chirib bo‘lmaydi.';
    default:
      return 'Amalni bajarib bo‘lmadi.';
  }
}
