/**
 * Idempotent demo data: categories and a few perfumes with 30/50/100 ml sizes.
 * Safe to run repeatedly (matches by category name and product brand+name).
 * Prices are in the smallest currency unit (KRW: won). Admins are NOT seeded —
 * they come from ADMIN_TELEGRAM_IDS.
 *
 *   npm run seed
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type SeedProduct = {
  brand: string;
  name: string;
  description: string;
  variants: [sizeMl: number, price: number, stock: number][];
};

const CATALOG: Record<string, SeedProduct[]> = {
  'Erkaklar uchun': [
    {
      brand: 'Dior',
      name: 'Sauvage Eau de Parfum',
      description: 'Bergamot va ambroksan notalari bilan yangi, kuchli hid. Kundalik va kechki uchrashuvlar uchun.',
      variants: [
        [30, 89000, 10],
        [60, 135000, 6],
        [100, 179000, 4],
      ],
    },
    {
      brand: 'Bleu de Chanel',
      name: 'Eau de Parfum',
      description: 'Sitrus va yog‘ochli notalar uyg‘unligi. Klassik va zamonaviy uslub.',
      variants: [
        [50, 158000, 5],
        [100, 215000, 3],
      ],
    },
  ],
  'Ayollar uchun': [
    {
      brand: 'Lancôme',
      name: 'La Vie Est Belle',
      description: 'Iris, pachuli va vanilning shirin, nafis uyg‘unligi.',
      variants: [
        [30, 82000, 8],
        [50, 119000, 6],
        [100, 165000, 2],
      ],
    },
    {
      brand: 'YSL',
      name: 'Libre Eau de Parfum',
      description: 'Lavanda va apelsin guli — erkinlik va nafosat hidi.',
      variants: [
        [30, 95000, 7],
        [50, 139000, 0],
        [90, 189000, 3],
      ],
    },
  ],
  Uniseks: [
    {
      brand: 'Le Labo',
      name: 'Santal 33',
      description: 'Sandal daraxti, kardamon va teri notalari. Har kim uchun o‘ziga xos hid.',
      variants: [
        [50, 265000, 4],
        [100, 389000, 2],
      ],
    },
  ],
};

async function main(): Promise<void> {
  let sortOrder = 0;
  for (const [categoryName, products] of Object.entries(CATALOG)) {
    const category = await prisma.category.upsert({
      where: { name: categoryName },
      create: { name: categoryName, sortOrder: sortOrder++ },
      update: {},
    });
    for (const p of products) {
      const existing = await prisma.product.findFirst({ where: { brand: p.brand, name: p.name } });
      if (existing) continue;
      await prisma.product.create({
        data: {
          categoryId: category.id,
          brand: p.brand,
          name: p.name,
          description: p.description,
          variants: { create: p.variants.map(([sizeMl, price, stock]) => ({ sizeMl, price, stock })) },
        },
      });
    }
  }
  const [categories, products, variants] = await Promise.all([
    prisma.category.count(),
    prisma.product.count(),
    prisma.productVariant.count(),
  ]);
  console.log(`Seed complete: ${categories} categories, ${products} products, ${variants} sizes.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
