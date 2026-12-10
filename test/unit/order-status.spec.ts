import { OrderStatus } from '@prisma/client';
import { canTransition, formatOrderNumber, isFinalStatus, nextStatuses } from '../../src/modules/orders/order-status';

const { PENDING, CONFIRMED, CONTACTED, SHIPPING, DELIVERED, CANCELLED } = OrderStatus;

describe('Order status lifecycle', () => {
  it.each([
    [PENDING, CONFIRMED],
    [CONFIRMED, CONTACTED],
    [CONTACTED, SHIPPING],
    [SHIPPING, DELIVERED],
    [PENDING, CANCELLED],
    [CONFIRMED, CANCELLED],
  ])('allows %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    [PENDING, CONTACTED],
    [PENDING, SHIPPING],
    [PENDING, DELIVERED],
    [CONFIRMED, PENDING],
    [CONTACTED, CANCELLED],
    [SHIPPING, CANCELLED],
    [DELIVERED, CANCELLED],
    [CANCELLED, CONFIRMED],
    [DELIVERED, PENDING],
    [CONFIRMED, CONFIRMED],
  ])('rejects %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('marks DELIVERED and CANCELLED as final', () => {
    expect(isFinalStatus(DELIVERED)).toBe(true);
    expect(isFinalStatus(CANCELLED)).toBe(true);
    expect(isFinalStatus(PENDING)).toBe(false);
    expect(nextStatuses(SHIPPING)).toEqual([DELIVERED]);
  });

  it('formats order numbers', () => {
    expect(formatOrderNumber(42)).toBe('PF-000042');
    expect(formatOrderNumber(1234567)).toBe('PF-1234567');
  });
});
