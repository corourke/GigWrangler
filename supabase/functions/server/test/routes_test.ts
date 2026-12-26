// Route and middleware tests for the `server` function (A11). Each test sends a request through
// the whole app (CORS, sign-in, roles, the route, error handling) against an in-memory client.
// Run: DENO_TESTING=1 deno test --no-config --allow-env server/test/ (from supabase/functions).
import { fakeSupabase, token, type FakeOptions } from './fakeSupabase.ts';

Deno.env.set('DENO_TESTING', '1');
Deno.env.set('SUPABASE_URL', 'http://localhost:54321');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role');
Deno.env.delete('GOOGLE_PLACES_API_KEY');

const { app } = await import('../app.ts');
const { setSupabaseAdminForTests } = await import('../lib/supabaseAdmin.ts');
const { LAST_ADMIN_MESSAGE } = await import('../lib/pure/authz.ts');
const { TWO_FACTOR_REQUIRED } = await import('../lib/pure/twoFactor.ts');
const { ACCOUNT_SETUP_REQUIRED } = await import('../lib/pure/accountSetup.ts');

function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }

const ORIGIN = 'https://gigwrangler.com';
const ADMIN = token('admin'), ADMIN_STEP2 = token('admin', { aal: 'aal2' }), MANAGER = token('manager'), VIEWER = token('viewer'), MOD = token('mod');

/** An organization with an Admin, a Manager and a Viewer, plus a platform moderator elsewhere. */
function world(extra: FakeOptions = {}) {
  const fake = fakeSupabase({
    users: { [ADMIN]: { id: 'u-admin', email: 'a@example.test' }, [ADMIN_STEP2]: { id: 'u-admin', email: 'a@example.test' }, [MANAGER]: { id: 'u-manager' }, [VIEWER]: { id: 'u-viewer' }, [MOD]: { id: 'u-mod' } },
    tables: {
      organizations: [{ id: 'o1', name: 'Org One', claimed: true }, { id: 'o2', name: 'Solo', claimed: true }],
      users: [{ id: 'u-admin' }, { id: 'u-manager' }, { id: 'u-viewer' }, { id: 'u-mod', platform_moderator: true }],
      organization_members: [
        { id: 'm-admin', organization_id: 'o1', user_id: 'u-admin', role: 'Admin' },
        { id: 'm-manager', organization_id: 'o1', user_id: 'u-manager', role: 'Manager' },
        { id: 'm-viewer', organization_id: 'o1', user_id: 'u-viewer', role: 'Viewer' },
        { id: 'm-solo', organization_id: 'o2', user_id: 'u-admin', role: 'Admin' },
      ],
    },
    ...extra,
  });
  setSupabaseAdminForTests(fake.client);
  return fake;
}

const call = (method: string, path: string, opts: { bearer?: string; body?: unknown; origin?: string } = {}) =>
  app.request(path, {
    method,
    headers: {
      Origin: opts.origin ?? ORIGIN,
      ...(opts.bearer ? { Authorization: `Bearer ${opts.bearer}` } : {}),
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

Deno.test('the test client can be set only in a test run', () => {
  Deno.env.delete('DENO_TESTING');
  let threw = false;
  try { setSupabaseAdminForTests(fakeSupabase().client); } catch { threw = true; }
  Deno.env.set('DENO_TESTING', '1');
  assert(threw, 'setting the client outside a test run must throw');
});

Deno.test('a known path answers; an unknown one is 404, with CORS headers', async () => {
  world();
  assertEquals((await call('GET', '/health')).status, 200);
  const res = await call('GET', '/no-such-route');
  assertEquals(res.status, 404);
  assertEquals(await res.json(), { error: 'Not found' });
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

Deno.test('a preflight from an unlisted origin gets no allow-origin header', async () => {
  world();
  const res = await call('OPTIONS', '/health', { origin: 'https://example.invalid' });
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), null);
});

Deno.test('an unexpected error is a plain 500', async () => {
  world({ throwOn: 'organization_members' });
  const res = await call('GET', '/organizations/o1/members', { bearer: ADMIN });
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: 'Internal server error' });
});

Deno.test('a request needs a valid sign-in', async () => {
  world();
  assertEquals((await call('GET', '/organizations/o1/members')).status, 401);
  assertEquals((await call('GET', '/organizations/o1/members', { bearer: token('nobody') })).status, 401);
});

Deno.test('the second sign-in step is asked for when it is required', async () => {
  world({ rpc: { mfa_required_for: () => true } });
  const res = await call('GET', '/organizations/o1/members', { bearer: ADMIN });
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, TWO_FACTOR_REQUIRED);
  const done = await call('GET', '/organizations/o1/members', { bearer: ADMIN_STEP2 });
  assertEquals(done.status, 200, 'after the second step the request goes through');
});

Deno.test('member changes', async (t) => {
  await t.step('a Viewer cannot change a member', async () => {
    world();
    assertEquals((await call('PUT', '/organizations/o1/members/m-manager', { bearer: VIEWER, body: { role: 'Staff' } })).status, 403);
  });
  await t.step('a Manager cannot make an Admin', async () => {
    world();
    assertEquals((await call('PUT', '/organizations/o1/members/m-viewer', { bearer: MANAGER, body: { role: 'Admin' } })).status, 403);
  });
  await t.step('an Admin can change a role', async () => {
    const fake = world();
    assertEquals((await call('PUT', '/organizations/o1/members/m-viewer', { bearer: ADMIN, body: { role: 'Staff' } })).status, 200);
    assertEquals(fake.tables().organization_members.find((m) => m.id === 'm-viewer')?.role, 'Staff');
  });
  await t.step('the last Admin keeps the role', async () => {
    world();
    const res = await call('PUT', '/organizations/o1/members/m-admin', { bearer: ADMIN, body: { role: 'Staff' } });
    assertEquals(res.status, 400);
    assertEquals((await res.json()).error, LAST_ADMIN_MESSAGE);
  });
});

Deno.test('deleting an organization', async (t) => {
  await t.step('its only member, an Admin, can', async () => {
    const fake = world();
    assertEquals((await call('DELETE', '/organizations/o2', { bearer: ADMIN })).status, 200);
    assert(!fake.tables().organizations.some((o) => o.id === 'o2'), 'the organization is gone');
  });
  await t.step('not while anyone else is a member', async () => {
    const fake = world();
    assertEquals((await call('DELETE', '/organizations/o1', { bearer: ADMIN })).status, 409);
    assert(fake.tables().organizations.some((o) => o.id === 'o1'), 'the organization stays');
  });
  await t.step('not as a Manager', async () => {
    world();
    assertEquals((await call('DELETE', '/organizations/o1', { bearer: MANAGER })).status, 403);
  });
});

Deno.test('resetting two-factor sign-in for an account', async (t) => {
  await t.step('refused to an organization Admin', async () => {
    world();
    assertEquals((await call('POST', '/moderator/two-factor/reset', { bearer: ADMIN, body: { email: 'x@example.test' } })).status, 403);
  });
  await t.step('done by a platform moderator', async () => {
    world({ rpc: { auth_user_id_by_email: () => 'u-viewer' } });
    const res = await call('POST', '/moderator/two-factor/reset', { bearer: MOD, body: { email: 'v@example.test' } });
    assertEquals(res.status, 200);
  });
});

Deno.test('place search has an hourly allowance', async () => {
  const now = new Date().toISOString();
  world({ tables: undefined });
  const fake = fakeSupabase({
    users: { [ADMIN]: { id: 'u-admin' } },
    tables: { rate_limit_events: Array.from({ length: 100 }, (_, i) => ({ id: `e${i}`, action: 'places', user_id: 'u-admin', created_at: now })) },
  });
  setSupabaseAdminForTests(fake.client);
  const res = await call('GET', '/integrations/google-places/search?query=venue', { bearer: ADMIN });
  assertEquals(res.status, 429);
});

// #506: an invited person chooses a password before using the app.
Deno.test('an invitation marks the invitee as still to choose a password', async (t) => {
  const invite = { email: 'test@example.test', role: 'Staff', first_name: 'Ann', last_name: 'Lee' };
  const rpc = { invite_user_to_organization: () => ({ invitation: { id: 'i1' }, user: { id: 'u-invited' } }) };

  await t.step('marks the invited account, keeping what it already carries', async () => {
    const fake = world({ rpc });
    const res = await call('POST', '/organizations/o1/invitations', { bearer: ADMIN, body: invite });
    const body = await res.json();
    assert(res.status === 200 && body.email_sent === true && body.password_step_set === true, `unexpected ${res.status} ${JSON.stringify(body)}`);
    const update = fake.adminCalls.find((c) => c.fn === 'updateUserById');
    assert(update?.args[0] === 'u-invited', 'the invited account is updated');
    const attrs = update!.args[1] as { app_metadata: Record<string, unknown> };
    assert(attrs.app_metadata.must_change_password === true, 'the flag is set');
    assert(attrs.app_metadata.provider === 'email', 'existing app_metadata is kept');
  });

  await t.step('says so when the mark could not be set, instead of staying silent', async () => {
    world({ rpc, failUpdateUserById: true });
    const res = await call('POST', '/organizations/o1/invitations', { bearer: ADMIN, body: invite });
    const body = await res.json();
    assert(res.status === 200 && body.email_sent === true && body.password_step_set === false, `unexpected ${res.status} ${JSON.stringify(body)}`);
  });

  await t.step('does not touch the account when the email could not be sent', async () => {
    const fake = world({ rpc });
    const original = fake.client.auth.admin.inviteUserByEmail;
    fake.client.auth.admin.inviteUserByEmail = () => Promise.resolve({ data: { user: null }, error: { message: 'exists' } }) as never;
    const res = await call('POST', '/organizations/o1/invitations', { bearer: ADMIN, body: invite });
    const body = await res.json();
    assert(body.email_sent === false, 'email_sent is false');
    assert(!fake.adminCalls.some((c) => c.fn === 'updateUserById'), 'no account is changed');
    fake.client.auth.admin.inviteUserByEmail = original;
  });
});

// #506: choosing the password is recorded on the account, so later sign-ins never ask for one again.
Deno.test('choosing a password ends the pending step and records that it was chosen', async (t) => {
  const PENDING = token('pending-invitee');
  const world2 = (metadata: Record<string, unknown>) => {
    const fake = fakeSupabase({ users: { [PENDING]: { id: 'u-pending', email: 'test@example.test', app_metadata: metadata } }, tables: { users: [{ id: 'u-pending' }] } });
    setSupabaseAdminForTests(fake.client);
    return fake;
  };

  await t.step('clears the flag and sets the marker, keeping the rest of app_metadata', async () => {
    const fake = world2({ provider: 'email', must_change_password: true });
    const res = await call('PUT', '/me/password', { bearer: PENDING, body: { password: 'a-long-new-password' } });
    assert(res.status === 200, `unexpected ${res.status}`);
    const update = fake.adminCalls.find((c) => c.fn === 'updateUserById');
    const attrs = update!.args[1] as { password: string; app_metadata: Record<string, unknown> };
    assert(attrs.app_metadata.must_change_password === false, 'the flag is cleared');
    assert(attrs.app_metadata.password_chosen === true, 'the marker is set');
    assert(attrs.app_metadata.provider === 'email', 'the rest is kept');
  });

  await t.step('is refused when no password step is pending, and changes nothing', async () => {
    const fake = world2({ password_chosen: true });
    const res = await call('PUT', '/me/password', { bearer: PENDING, body: { password: 'a-long-new-password' } });
    assert(res.status === 403, `unexpected ${res.status}`);
    assert(!fake.adminCalls.some((c) => c.fn === 'updateUserById'), 'nothing is changed');
  });
});

// #533: an account that has not finished account setup can only choose its password, create or read its own
// profile and sign out; everything else is refused, whatever its role.
Deno.test('an account still to finish setup is refused everything but the setup steps', async (t) => {
  const PENDING = token('pending-member');
  const SET_UP = token('set-up-member');
  const world3 = () => {
    const fake = fakeSupabase({
      users: {
        [PENDING]: { id: 'u-pending', email: 'p@example.test', app_metadata: { provider: 'email', must_change_password: true } },
        [SET_UP]: { id: 'u-setup', email: 's@example.test', app_metadata: { provider: 'email', password_chosen: true } },
      },
      tables: {
        organizations: [{ id: 'o1', name: 'Org One', claimed: true }],
        users: [{ id: 'u-pending' }, { id: 'u-setup' }],
        organization_members: [
          { id: 'm-pending', organization_id: 'o1', user_id: 'u-pending', role: 'Admin' },
          { id: 'm-setup', organization_id: 'o1', user_id: 'u-setup', role: 'Admin' },
        ],
      },
      rpc: { users_share_org_or_gig: () => true },
    });
    setSupabaseAdminForTests(fake.client);
    return fake;
  };

  await t.step('is refused on a data route, even as an Admin', async () => {
    world3();
    const res = await call('GET', '/organizations/o1/members', { bearer: PENDING });
    assert(res.status === 403, `unexpected ${res.status}`);
    assertEquals(await res.json(), { error: ACCOUNT_SETUP_REQUIRED });
  });

  await t.step('is refused on a write route, and changes nothing', async () => {
    const fake = world3();
    const res = await call('POST', '/organizations/o1/invitations', { bearer: PENDING, body: { email: 'x@example.test', role: 'Staff' } });
    assert(res.status === 403, `unexpected ${res.status}`);
    assert(!fake.adminCalls.some((c) => c.fn === 'inviteUserByEmail'), 'nothing is sent');
  });

  await t.step('can still choose a password', async () => {
    const fake = world3();
    const res = await call('PUT', '/me/password', { bearer: PENDING, body: { password: 'a-long-new-password' } });
    assert(res.status === 200, `unexpected ${res.status}`);
    assert(fake.adminCalls.some((c) => c.fn === 'updateUserById'), 'the password is set');
  });

  await t.step('can read its own profile, not another person\'s', async () => {
    world3();
    assert((await call('GET', '/users/u-pending', { bearer: PENDING })).status === 200, 'own profile');
    const other = await call('GET', '/users/u-setup', { bearer: PENDING });
    assert(other.status === 403, `unexpected ${other.status}`);
    assertEquals(await other.json(), { error: ACCOUNT_SETUP_REQUIRED });
  });

  await t.step('an account that has finished setup, or never had the step, is not affected', async () => {
    world3();
    assert((await call('GET', '/organizations/o1/members', { bearer: PENDING })).status === 403, 'pending is refused');
    assert((await call('GET', '/organizations/o1/members', { bearer: SET_UP })).status === 200, 'set-up account is fine');
  });

  await t.step('once the password is chosen, the account works', async () => {
    const fake = world3();
    await call('PUT', '/me/password', { bearer: PENDING, body: { password: 'a-long-new-password' } });
    const update = fake.adminCalls.find((c) => c.fn === 'updateUserById');
    const attrs = update!.args[1] as { app_metadata: Record<string, unknown> };
    assert(attrs.app_metadata.must_change_password === false, 'the flag is cleared, so a fresh token is let through');
  });
});

// #533: inviting never puts an account that already chose its password back into the setup step.
Deno.test('an invitation does not mark an account that already chose its password', async () => {
  const invite = { email: 'again@example.test', role: 'Staff' };
  const fake = world({ rpc: { invite_user_to_organization: () => ({ invitation: { id: 'i1' }, user: { id: 'u-again' } }) } });
  fake.client.auth.admin.inviteUserByEmail = ((...args: unknown[]) => {
    fake.adminCalls.push({ fn: 'inviteUserByEmail', args });
    return Promise.resolve({ data: { user: { id: 'u-again', app_metadata: { provider: 'email', password_chosen: true } } }, error: null });
  }) as never;
  const res = await call('POST', '/organizations/o1/invitations', { bearer: ADMIN, body: invite });
  const body = await res.json();
  assert(res.status === 200 && body.email_sent === true, `unexpected ${res.status} ${JSON.stringify(body)}`);
  assert(!fake.adminCalls.some((c) => c.fn === 'updateUserById'), 'the account is not marked');
});
