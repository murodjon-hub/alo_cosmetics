// Database-level data rules for MongoDB (the PostgreSQL version had CHECK constraints).
// Prisma cannot declare them, so they are applied as collection validators. Idempotent.
//   npm run db:push        # runs `prisma db push`, then this script
// Needs a database user allowed to run collMod (Atlas: "Atlas admin" or dbAdmin on the database).
import { PrismaClient } from '@prisma/client';

const RULES = {
  ProductVariant: { stock: { $gte: 0 }, price: { $gt: 0 }, sizeMl: { $gt: 0 } },
  CartItem: { quantity: { $gt: 0 } },
  OrderItem: {
    quantity: { $gt: 0 },
    unitPrice: { $gte: 0 },
    $expr: { $eq: ['$lineTotal', { $multiply: ['$unitPrice', '$quantity'] }] },
  },
  Order: { totalAmount: { $gte: 0 } },
};

const prisma = new PrismaClient();
try {
  const { cursor } = await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true });
  const existing = new Set(cursor.firstBatch.map((c) => c.name));
  for (const [collection, validator] of Object.entries(RULES)) {
    const command = existing.has(collection)
      ? { collMod: collection, validator, validationLevel: 'strict', validationAction: 'error' }
      : { create: collection, validator, validationLevel: 'strict', validationAction: 'error' };
    await prisma.$runCommandRaw(command);
    console.log(`rules applied: ${collection}`);
  }
} finally {
  await prisma.$disconnect();
}
