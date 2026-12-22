import { createHubKey, isHubKeyValid } from '../lib/hubKey';

describe('Hub key', () => {
  it('creates a different URL-safe key every time', () => {
    expect(createHubKey()).toMatch(/^[\w-]{32}$/);
    expect(createHubKey()).not.toBe(createHubKey());
  });

  it('accepts only the exact key', () => {
    const key = createHubKey();
    expect(isHubKeyValid(key, key)).toBe(true);
    expect(isHubKeyValid(key, `${key}x`)).toBe(false);
    expect(isHubKeyValid(key, key.slice(1))).toBe(false);
    expect(isHubKeyValid(key, createHubKey())).toBe(false);
  });

  it.each([undefined, null, '', 0, ['a'], {}])('rejects %p', (given) => {
    expect(isHubKeyValid('secret', given)).toBe(false);
  });

  it('never matches while a Hub has no key', () => {
    expect(isHubKeyValid('', '')).toBe(false);
    expect(isHubKeyValid(undefined, undefined)).toBe(false);
  });
});
