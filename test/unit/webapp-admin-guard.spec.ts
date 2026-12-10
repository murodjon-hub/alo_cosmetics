import type { ExecutionContext } from '@nestjs/common';
import { AdminPolicy } from '../../src/common/guards/admin-policy.service';
import { isLocalDirectRequest, WebAppAdminGuard } from '../../src/webapp/webapp-admin.guard';
import { ADMIN_TG_ID, CUSTOMER_TG_ID, makeConfig } from '../helpers/config';

interface FakeRequest {
  headers: Record<string, string>;
  socket: { remoteAddress?: string };
  webAppAuth?: { actor: { userId: string; telegramId: bigint }; viaInitData: boolean };
}

const contextFor = (req: FakeRequest) =>
  ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

const request = (telegramId: bigint | null, viaInitData: boolean, extra: Partial<FakeRequest> = {}): FakeRequest => ({
  headers: {},
  socket: { remoteAddress: '127.0.0.1' },
  webAppAuth: telegramId === null ? undefined : { actor: { userId: 'u', telegramId }, viaInitData },
  ...extra,
});

describe('WebAppAdminGuard', () => {
  const guard = new WebAppAdminGuard(new AdminPolicy(makeConfig()));
  const forbidden = expect.objectContaining({ status: 403 });

  it('allows an admin authenticated by Telegram initData from anywhere', () => {
    const req = request(ADMIN_TG_ID, true, { headers: { 'x-forwarded-for': '203.0.113.9' }, socket: { remoteAddress: '10.0.0.5' } });
    expect(guard.canActivate(contextFor(req))).toBe(true);
  });

  it('rejects customers and unauthenticated requests', () => {
    expect(() => guard.canActivate(contextFor(request(CUSTOMER_TG_ID, true)))).toThrow(forbidden);
    expect(() => guard.canActivate(contextFor(request(null, true)))).toThrow(forbidden);
  });

  it('accepts the dev-preview admin only for direct requests from this machine', () => {
    expect(guard.canActivate(contextFor(request(ADMIN_TG_ID, false)))).toBe(true);
    expect(guard.canActivate(contextFor(request(ADMIN_TG_ID, false, { socket: { remoteAddress: '::1' } })))).toBe(true);
  });

  it('rejects the dev-preview admin through a tunnel, proxy or another host', () => {
    const viaTunnel = request(ADMIN_TG_ID, false, { headers: { 'x-forwarded-for': '203.0.113.9' } });
    const remote = request(ADMIN_TG_ID, false, { socket: { remoteAddress: '192.168.1.20' } });
    expect(() => guard.canActivate(contextFor(viaTunnel))).toThrow(forbidden);
    expect(() => guard.canActivate(contextFor(remote))).toThrow(forbidden);
  });

  it('isLocalDirectRequest needs a loopback peer and no forwarding headers', () => {
    expect(isLocalDirectRequest({ headers: {}, socket: { remoteAddress: '::ffff:127.0.0.1' } } as never)).toBe(true);
    expect(isLocalDirectRequest({ headers: { forwarded: 'for=1.2.3.4' }, socket: { remoteAddress: '127.0.0.1' } } as never)).toBe(false);
    expect(isLocalDirectRequest({ headers: {}, socket: {} } as never)).toBe(false);
  });
});
