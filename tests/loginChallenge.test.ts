import { afterEach, expect, jest, test } from '@jest/globals';
import { loginChallengeConfig, loginChallengeProtection } from '../src/middlewares/loginChallenge';

const env = {TURNSTILE_ENABLED: '1', TURNSTILE_SITE_KEY: 'public-key', TURNSTILE_SECRET_KEY: 'secret-key', TURNSTILE_HOSTNAMES: 'libretorio.example.test'};
function response() {
  const res: any = {setHeader: jest.fn(), status: jest.fn(), json: jest.fn()};
  res.status.mockReturnValue(res);
  return res;
}
const valid = {success: true, hostname: 'libretorio.example.test', action: 'login'};
function upstream(value: unknown = valid, status = 200) {
  return jest.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(value), {status}));
}
afterEach(() => jest.useRealTimers());

test('is explicitly disabled for existing environments without configuration', () => {
  expect(loginChallengeConfig({})).toEqual({enabled: false});
  expect(loginChallengeConfig({TURNSTILE_ENABLED: '0'})).toEqual({enabled: false});
});
test.each([
  {TURNSTILE_ENABLED: 'true'}, {TURNSTILE_SITE_KEY: 'partial'},
  {...env, TURNSTILE_SECRET_KEY: ''}, {...env, TURNSTILE_HOSTNAMES: ''},
  {...env, TURNSTILE_HOSTNAMES: '*.example.test'}, {...env, TURNSTILE_HOSTNAMES: 'https://example.test'},
  {...env, TURNSTILE_SITE_KEY: '1x00000000000000000000AA'},
  {...env, TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA'}
])('rejects incomplete/unsafe configuration without quietly disabling protection', input => {
  expect(() => loginChallengeConfig(input)).toThrow();
});
test('only publishes the sitekey and disables config caching', () => {
  const res = response();
  loginChallengeProtection(loginChallengeConfig(env)).configuration({} as any, res, jest.fn());
  expect(res.json).toHaveBeenCalledWith({enabled: true, siteKey: 'public-key'});
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
});
test('disabled protection neither calls Cloudflare nor blocks the existing login', async () => {
  const fetcher = upstream(), next = jest.fn();
  await loginChallengeProtection({enabled: false}, fetcher).verify({} as any, response(), next);
  expect(next).toHaveBeenCalledTimes(1); expect(fetcher).not.toHaveBeenCalled();
});
test.each([undefined, '', ' ', 1, {}, ['token'], 'x'.repeat(2049)])('rejects missing or malformed tokens before any upstream request', async token => {
  const fetcher = upstream(), res = response(), next = jest.fn();
  await loginChallengeProtection(loginChallengeConfig(env), fetcher).verify({body: {turnstileToken: token}} as any, res, next);
  expect(res.status).toHaveBeenCalledWith(400); expect(fetcher).not.toHaveBeenCalled(); expect(next).not.toHaveBeenCalled();
});
test('validates the token before permitting the login and sends no credentials to Cloudflare', async () => {
  const fetcher = upstream(), next = jest.fn();
  await loginChallengeProtection(loginChallengeConfig(env), fetcher).verify({body: {email: 'private@test', password: 'private', turnstileToken: 'token'}} as any, response(), next);
  expect(next).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  expect(options.redirect).toBe('error');
  expect(JSON.parse(options.body as string)).toEqual({secret: 'secret-key', response: 'token'});
});
test.each([
  {...valid, success: false}, {...valid, hostname: 'another.example.test'},
  {...valid, action: 'register'}, {...valid, action: undefined},
  {success: false, 'error-codes': ['timeout-or-duplicate']}
])('rejects expired, duplicate, foreign hostname/action or invalid results', async result => {
  const res = response(), next = jest.fn();
  await loginChallengeProtection(loginChallengeConfig(env), upstream(result)).verify({body: {turnstileToken: 'token'}} as any, res, next);
  expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
});
test.each([null, {}, {success: 'true'}, {success: false, 'error-codes': ['internal-error']}, {success: false, 'error-codes': ['invalid-input-secret']}])('fails closed on invalid/configuration/provider errors', async result => {
  const res = response(), next = jest.fn();
  await loginChallengeProtection(loginChallengeConfig(env), upstream(result)).verify({body: {turnstileToken: 'token'}} as any, res, next);
  expect(res.status).toHaveBeenCalledWith(503); expect(next).not.toHaveBeenCalled();
});
test('fails closed on HTTP and network errors', async () => {
  for (const fetcher of [upstream({}, 503), jest.fn<typeof fetch>().mockRejectedValue(new Error('network'))]) {
    const res = response(), next = jest.fn();
    await loginChallengeProtection(loginChallengeConfig(env), fetcher).verify({body: {turnstileToken: 'token'}} as any, res, next);
    expect(res.status).toHaveBeenCalledWith(503); expect(next).not.toHaveBeenCalled();
  }
});
test('aborts a stalled provider after five seconds without retrying or allowing login', async () => {
  jest.useFakeTimers();
  const fetcher = jest.fn<typeof fetch>().mockImplementation((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const res = response(), next = jest.fn();
  const pending = loginChallengeProtection(loginChallengeConfig(env), fetcher).verify({body: {turnstileToken: 'token'}} as any, res, next);
  await jest.advanceTimersByTimeAsync(5000); await pending;
  expect(res.status).toHaveBeenCalledWith(503); expect(next).not.toHaveBeenCalled(); expect(fetcher).toHaveBeenCalledTimes(1);
});
