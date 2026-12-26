import { describe, it, expect, vi } from 'vitest';
import { isNetworkError, handleApiError, handleFunctionsError, unwrapFunctionsError } from './api-error-utils';

describe('isNetworkError', () => {
  it('detects "Failed to fetch" message', () => {
    expect(isNetworkError({ message: 'Failed to fetch' })).toBe(true);
  });

  it('detects ERR_NETWORK code', () => {
    expect(isNetworkError({ code: 'ERR_NETWORK' })).toBe(true);
  });

  it('detects TypeError name', () => {
    expect(isNetworkError({ name: 'TypeError' })).toBe(true);
  });

  it('detects PGRST301 Supabase connection code', () => {
    expect(isNetworkError({ code: 'PGRST301' })).toBe(true);
  });

  it('detects status 0 (no response)', () => {
    expect(isNetworkError({ status: 0 })).toBe(true);
  });

  it('returns false for a normal 404 server error', () => {
    expect(isNetworkError({ message: 'row not found', status: 404 })).toBe(false);
  });

  it('returns false for a 500 server error', () => {
    expect(isNetworkError({ message: 'internal server error', status: 500 })).toBe(false);
  });

  it('returns false for null', () => {
    expect(isNetworkError(null)).toBe(false);
  });

  it('returns false for undefined', () => {
    expect(isNetworkError(undefined)).toBe(false);
  });

  it('returns false for an empty object', () => {
    expect(isNetworkError({})).toBe(false);
  });
});

describe('handleApiError', () => {
  it('wraps network errors as a NetworkError with descriptive message', () => {
    const networkErr = { message: 'Failed to fetch' };
    let caught: Error | undefined;
    try {
      handleApiError(networkErr, 'fetch gigs');
    } catch (e: any) {
      caught = e;
    }
    expect(caught).toBeDefined();
    expect(caught!.name).toBe('NetworkError');
    expect(caught!.message).toContain('fetch gigs');
    expect(caught!.message).toContain('internet connection');
  });

  it('rethrows non-network errors unchanged', () => {
    const dbErr = new Error('duplicate key violation');
    expect(() => handleApiError(dbErr, 'insert record')).toThrow(dbErr);
  });

  it('rethrows Supabase-style error objects unchanged', () => {
    const supabaseErr = { code: '23505', message: 'unique constraint violation', status: 409 };
    expect(() => handleApiError(supabaseErr, 'insert asset')).toThrow();
  });
});

describe('handleFunctionsError', () => {
  it('passes non-FunctionsHttpError through to handleApiError', async () => {
    const err = new Error('Generic error');
    await expect(handleFunctionsError(err, 'call function')).rejects.toThrow('Generic error');
  });

  it('prefers the specific "details" field over the generic "error" label from a FunctionsHttpError body', async () => {
    // Edge function routes in this app consistently return a generic `error`
    // label plus a specific `details` (e.g. Google's own error message) —
    // `details` must win so the user sees the actionable reason, not the
    // generic route-level label. This is what made the Google Calendar sync
    // failures in issue #9 undiagnosable from the UI: every failure showed
    // "Failed to create/update event" (or worse, Supabase's own generic
    // "Edge Function returned a non-2xx status code") instead of Google's
    // real reason ("You need to have writer access to this calendar.").
    const body = { error: 'Permission denied', details: 'insufficient role' };
    const mockResponse = {
      // The code checks `typeof response.json === 'function'` before calling clone().json()
      json: () => Promise.resolve(body),
      clone: () => ({ json: () => Promise.resolve(body) }),
      status: 403,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    let caught: Error | undefined;
    try {
      await handleFunctionsError(functionsErr, 'call edge fn');
    } catch (e: any) {
      caught = e;
    }
    expect(caught).toBeDefined();
    expect(caught!.message).toBe('insufficient role');
    expect((caught as any).status).toBe(403);
  });

  it('surfaces the real Google Calendar permission error instead of a generic label (issue #9 regression)', async () => {
    const body = {
      error: 'Failed to create/update event',
      details: 'You need to have writer access to this calendar.',
    };
    const mockResponse = {
      json: () => Promise.resolve(body),
      clone: () => ({ json: () => Promise.resolve(body) }),
      status: 403,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    await expect(handleFunctionsError(functionsErr, 'sync gig to calendar')).rejects.toThrow(
      'You need to have writer access to this calendar.'
    );
  });

  it('parses "message" field when "error" field is absent', async () => {
    const body = { message: 'Validation failed' };
    const mockResponse = {
      json: () => Promise.resolve(body),
      clone: () => ({ json: () => Promise.resolve(body) }),
      status: 422,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    await expect(handleFunctionsError(functionsErr, 'call edge fn')).rejects.toThrow(
      'Validation failed'
    );
  });

  it('falls back to handleApiError when JSON body is null', async () => {
    const mockResponse = {
      clone: () => ({ json: () => Promise.resolve(null) }),
      status: 500,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    // Falls through to handleApiError with the original functionsErr (not a network error, so rethrows)
    await expect(handleFunctionsError(functionsErr, 'call edge fn')).rejects.toBeDefined();
  });

  it('falls back when context has no response property', async () => {
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: {}, // no response property
    };

    await expect(handleFunctionsError(functionsErr, 'call edge fn')).rejects.toBeDefined();
  });
});

// #533: a server refusal for an account still to finish setup tells the app, so it shows that step.
describe('unwrapFunctionsError: account setup (#533)', () => {
  const refusal = (message: string, status = 403) => {
    const body = { error: message };
    return {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: { response: { json: () => Promise.resolve(body), clone: () => ({ json: () => Promise.resolve(body) }), status } },
    };
  };

  it('announces it when the server says the account has to finish setting up', async () => {
    const heard = vi.fn();
    window.addEventListener('account-setup-required', heard);
    const result = await unwrapFunctionsError(refusal('Finish setting up your account first.'));
    window.removeEventListener('account-setup-required', heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(result.message).toBe('Finish setting up your account first.');
  });

  it('announces nothing for any other refusal', async () => {
    const heard = vi.fn();
    window.addEventListener('account-setup-required', heard);
    await unwrapFunctionsError(refusal('Only Admins can add an Admin'));
    window.removeEventListener('account-setup-required', heard);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('unwrapFunctionsError', () => {
  it('returns the original error unchanged instead of throwing', async () => {
    const err = new Error('Generic error');
    const result = await unwrapFunctionsError(err);
    expect(result).toBe(err);
  });

  it('unwraps a FunctionsHttpError body into an Error carrying the real message', async () => {
    const body = { error: 'Failed to create/update event', details: 'Forbidden' };
    const mockResponse = {
      json: () => Promise.resolve(body),
      clone: () => ({ json: () => Promise.resolve(body) }),
      status: 403,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    const result = await unwrapFunctionsError(functionsErr);
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe('Forbidden');
    expect(result.status).toBe(403);
  });

  it('returns the original error when the body has no error/details/message', async () => {
    const mockResponse = {
      clone: () => ({ json: () => Promise.resolve(null) }),
      status: 500,
    };
    const functionsErr = {
      name: 'FunctionsHttpError',
      context: { response: mockResponse },
    };

    const result = await unwrapFunctionsError(functionsErr);
    expect(result).toBe(functionsErr);
  });
});
