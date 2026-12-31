/**
 * supabase-js gives back only the error BODY for a failed data request, never the HTTP status, so a 503 from the gateway (JSON or
 * an HTML page) looked like any refusal to the sync code. For the statuses that say "no answer from the database" (request
 * timeout, too many requests, bad gateway, unavailable, gateway timeout) the body is replaced by a small JSON error whose code
 * is `HTTP_<status>`; the status is kept. Everything else, including a database's own 5xx with its code, passes through.
 */
const TRANSIENT = new Set([408, 429, 502, 503, 504]);

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

export function withGatewayCodes(inner: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await inner(input, init);
    if (!TRANSIENT.has(res.status) || !/\/rest\/v1\//.test(urlOf(input))) return res;
    const headers = new Headers(res.headers);
    headers.set('Content-Type', 'application/json');
    headers.delete('Content-Length');
    headers.delete('Content-Encoding');
    return new Response(JSON.stringify({ code: `HTTP_${res.status}`, message: `The server did not answer (${res.status})`, details: null, hint: null }), {
      status: res.status, statusText: res.statusText, headers,
    });
  }) as typeof fetch;
}
