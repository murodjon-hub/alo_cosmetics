import { OrderStatus } from '@prisma/client';

/**
 * callback_data scheme. Telegram allows at most 64 BYTES; every builder goes through cb(),
 * which enforces this. UUIDs are 36 chars, so at most one UUID plus short tokens fits.
 * Context that would not fit (e.g. "back to which list") is kept in the session instead.
 */
export const MAX_CALLBACK_BYTES = 64;

export function cb(...parts: (string | number)[]): string {
  const data = parts.join(':');
  if (Buffer.byteLength(data, 'utf8') > MAX_CALLBACK_BYTES) {
    throw new Error(`callback_data too long (${data.length}): ${parts[0]}`);
  }
  return data;
}

const STATUS_TO_CODE: Record<OrderStatus, string> = {
  PENDING: 'P',
  CONFIRMED: 'C',
  CONTACTED: 'T',
  SHIPPING: 'S',
  DELIVERED: 'D',
  CANCELLED: 'X',
};
const CODE_TO_STATUS = Object.fromEntries(
  Object.entries(STATUS_TO_CODE).map(([k, v]) => [v, k as OrderStatus]),
) as Record<string, OrderStatus>;

export const statusCode = (s: OrderStatus): string => STATUS_TO_CODE[s];
export const statusFromCode = (c: string): OrderStatus | undefined => CODE_TO_STATUS[c];

const UUID = '([0-9a-f-]{36})';
const NUM = '(\\d{1,5})';

/** Regex patterns used with bot.action(). Builders below produce matching strings. */
export const RX = {
  noop: /^noop$/,
  home: /^home$/,
  // catalog
  categories: /^cats$/,
  categoryPage: new RegExp(`^cat:${UUID}:${NUM}$`),
  product: new RegExp(`^p:${UUID}$`),
  productBack: /^p:back$/,
  addVariant: new RegExp(`^add:${UUID}$`),
  searchPage: new RegExp(`^s:${NUM}$`),
  searchCancel: /^s:no$/,
  // cart
  cart: /^cart$/,
  cartInc: new RegExp(`^ci:\\+:${UUID}$`),
  cartDec: new RegExp(`^ci:-:${UUID}$`),
  cartDel: new RegExp(`^ci:x:${UUID}$`),
  cartClear: /^cart:clr$/,
  checkout: /^co$/,
  checkoutConfirm: /^co:ok$/,
  checkoutCancel: /^co:no$/,
  checkoutSkipNote: /^co:skip$/,
  // customer orders
  myOrders: new RegExp(`^o:l:${NUM}$`),
  myOrder: new RegExp(`^o:${UUID}$`),
  // admin: orders
  aHome: /^a:home$/,
  aOrders: new RegExp(`^a:ol:([A-Z]):${NUM}$`),
  aOrder: new RegExp(`^a:o:${UUID}$`),
  aOrderStatus: new RegExp(`^a:os:${UUID}:([A-Z])$`),
  // admin: products
  aProducts: new RegExp(`^a:pl:${NUM}$`),
  aProductsByCategory: new RegExp(`^a:pcl:${UUID}:${NUM}$`),
  aProductsBack: /^a:pback$/,
  aProduct: new RegExp(`^a:p:${UUID}$`),
  aProductNew: /^a:pnew$/,
  aProductEdit: new RegExp(`^a:pe:([nbdfc]):${UUID}$`),
  aProductToggle: new RegExp(`^a:pt:${UUID}$`),
  aProductDelete: new RegExp(`^a:pd:${UUID}$`),
  aProductDeleteYes: new RegExp(`^a:pdy:${UUID}$`),
  aVariantAdd: new RegExp(`^a:va:${UUID}$`),
  aVariant: new RegExp(`^a:v:${UUID}$`),
  aVariantPrice: new RegExp(`^a:vp:${UUID}$`),
  aVariantStock: new RegExp(`^a:vs:${UUID}$`),
  aVariantToggle: new RegExp(`^a:vt:${UUID}$`),
  aVariantDelete: new RegExp(`^a:vd:${UUID}$`),
  // admin: flows
  aFlowPickCategory: new RegExp(`^a:fc:${UUID}$`),
  aFlowSkip: /^a:fskip$/,
  aFlowSave: /^a:fsave$/,
  aFlowCancel: /^a:fno$/,
  // admin: categories
  aCategories: /^a:cl$/,
  aCategory: new RegExp(`^a:c:${UUID}$`),
  aCategoryNew: /^a:cnew$/,
  aCategoryRename: new RegExp(`^a:cr:${UUID}$`),
  aCategoryToggle: new RegExp(`^a:ct:${UUID}$`),
  // admin: customers / stats / settings
  aCustomers: new RegExp(`^a:ul:${NUM}$`),
  aCustomer: new RegExp(`^a:u:${UUID}$`),
  aStats: /^a:st$/,
  aSettings: /^a:set$/,
} as const;

export const CB = {
  noop: 'noop',
  home: 'home',
  categories: 'cats',
  categoryPage: (categoryId: string, page: number) => cb('cat', categoryId, page),
  product: (productId: string) => cb('p', productId),
  productBack: 'p:back',
  addVariant: (variantId: string) => cb('add', variantId),
  searchPage: (page: number) => cb('s', page),
  searchCancel: 's:no',
  cart: 'cart',
  cartInc: (itemId: string) => cb('ci', '+', itemId),
  cartDec: (itemId: string) => cb('ci', '-', itemId),
  cartDel: (itemId: string) => cb('ci', 'x', itemId),
  cartClear: 'cart:clr',
  checkout: 'co',
  checkoutConfirm: 'co:ok',
  checkoutCancel: 'co:no',
  checkoutSkipNote: 'co:skip',
  myOrders: (page: number) => cb('o', 'l', page),
  myOrder: (orderId: string) => cb('o', orderId),

  aHome: 'a:home',
  aOrders: (filter: string, page: number) => cb('a', 'ol', filter, page),
  aOrder: (orderId: string) => cb('a', 'o', orderId),
  aOrderStatus: (orderId: string, status: OrderStatus) => cb('a', 'os', orderId, statusCode(status)),
  aProducts: (page: number) => cb('a', 'pl', page),
  aProductsByCategory: (categoryId: string, page: number) => cb('a', 'pcl', categoryId, page),
  aProductsBack: 'a:pback',
  aProduct: (productId: string) => cb('a', 'p', productId),
  aProductNew: 'a:pnew',
  aProductEdit: (field: 'n' | 'b' | 'd' | 'f' | 'c', productId: string) => cb('a', 'pe', field, productId),
  aProductToggle: (productId: string) => cb('a', 'pt', productId),
  aProductDelete: (productId: string) => cb('a', 'pd', productId),
  aProductDeleteYes: (productId: string) => cb('a', 'pdy', productId),
  aVariantAdd: (productId: string) => cb('a', 'va', productId),
  aVariant: (variantId: string) => cb('a', 'v', variantId),
  aVariantPrice: (variantId: string) => cb('a', 'vp', variantId),
  aVariantStock: (variantId: string) => cb('a', 'vs', variantId),
  aVariantToggle: (variantId: string) => cb('a', 'vt', variantId),
  aVariantDelete: (variantId: string) => cb('a', 'vd', variantId),
  aFlowPickCategory: (categoryId: string) => cb('a', 'fc', categoryId),
  aFlowSkip: 'a:fskip',
  aFlowSave: 'a:fsave',
  aFlowCancel: 'a:fno',
  aCategories: 'a:cl',
  aCategory: (categoryId: string) => cb('a', 'c', categoryId),
  aCategoryNew: 'a:cnew',
  aCategoryRename: (categoryId: string) => cb('a', 'cr', categoryId),
  aCategoryToggle: (categoryId: string) => cb('a', 'ct', categoryId),
  aCustomers: (page: number) => cb('a', 'ul', page),
  aCustomer: (userId: string) => cb('a', 'u', userId),
  aStats: 'a:st',
  aSettings: 'a:set',
} as const;

/** Order list filters for admins: "A" = all, otherwise a status code. */
export const ORDER_FILTER_ALL = 'A';
