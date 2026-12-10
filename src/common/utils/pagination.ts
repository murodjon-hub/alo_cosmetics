export interface Page<T> {
  items: T[];
  page: number; // 0-based
  pageCount: number;
  total: number;
}

export function normalizePage(page: number | undefined): number {
  return Number.isInteger(page) && (page as number) >= 0 ? (page as number) : 0;
}

export function buildPage<T>(items: T[], total: number, page: number, pageSize: number): Page<T> {
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}
