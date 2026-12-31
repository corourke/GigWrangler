import { describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { withGatewayCodes } from './gatewayFetch';
import { isTransportError } from '../../services/mobile/offlineSync.service';

const URL_ = 'https://example.test';
const respond = (status: number, body: string, type = 'application/json') =>
  vi.fn().mockResolvedValue(new Response(body, { status, headers: { 'Content-Type': type } }));

// supabase-js hands back only the error BODY (no HTTP status), so a 5xx from the gateway reached the sync code looking like any
// other refusal and used up the five tries (#623). The fetch layer now puts the status into the error's code.
describe('a failed request tells the sync code what kind of failure it was', () => {
  for (const [label, body, type] of [
    ['JSON', '{"message":"Service Unavailable"}', 'application/json'],
    ['HTML', '<html><body>503 Service Temporarily Unavailable</body></html>', 'text/html'],
  ] as const) {
    it(`a 503 with a ${label} body reads as a transport failure through the real client`, async () => {
      const client = createClient(URL_, 'anon', { global: { fetch: withGatewayCodes(respond(503, body, type)) as any } });
      const { error } = await client.from('inventory_tracking').insert({ gig_id: 'g' } as any);
      expect(error?.code).toBe('HTTP_503');
      expect(isTransportError(error)).toBe(true);
    });
  }

  it('a database refusal keeps its own code and still counts as a try', async () => {
    const client = createClient(URL_, 'anon', { global: { fetch: withGatewayCodes(respond(403, '{"code":"42501","message":"denied"}')) as any } });
    const { error } = await client.from('inventory_tracking').insert({ gig_id: 'g' } as any);
    expect(error?.code).toBe('42501');
    expect(isTransportError(error)).toBe(false);
  });

  it('a 500 from the database keeps its own code (the database answered)', async () => {
    const client = createClient(URL_, 'anon', { global: { fetch: withGatewayCodes(respond(500, '{"code":"XX000","message":"boom"}')) as any } });
    const { error } = await client.from('inventory_tracking').insert({ gig_id: 'g' } as any);
    expect(error?.code).toBe('XX000');
  });

  it('408, 429, 502 and 504 read as transport failures too', async () => {
    for (const status of [408, 429, 502, 504]) {
      const client = createClient(URL_, 'anon', { global: { fetch: withGatewayCodes(respond(status, 'x', 'text/plain')) as any } });
      const { error } = await client.from('t').insert({} as any);
      expect(error?.code).toBe(`HTTP_${status}`);
      expect(isTransportError(error)).toBe(true);
    }
  });

  it('passes a good response and requests other than the data API through untouched', async () => {
    const ok = respond(200, '[]');
    const wrapped = withGatewayCodes(ok);
    const res = await wrapped(`${URL_}/rest/v1/t`, {});
    expect(res.status).toBe(200);
    const other = respond(503, 'down', 'text/plain');
    const res2 = await withGatewayCodes(other)(`${URL_}/auth/v1/token`, {});
    expect(await res2.text()).toBe('down');
  });
});
