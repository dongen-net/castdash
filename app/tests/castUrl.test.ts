import { buildCastUrl, hashUrl, homeyOrigin } from '../lib/castUrl';

describe('homeyOrigin', () => {
  it.each(['192.168.1.10', '192.168.1.10:80'])('turns %s into the name on the certificate', (address) => {
    expect(homeyOrigin(address)).toBe('https://192-168-1-10.homey.homeylocal.com');
  });

  it.each(['', 'homey.local', '192.168.1', 'fe80::1'])('rejects "%s"', (address) => {
    expect(() => homeyOrigin(address)).toThrow('Onverwacht lokaal adres');
  });
});

describe('buildCastUrl', () => {
  const url = buildCastUrl({ homey: 'https://192-168-1-10.homey.homeylocal.com', hub: 'hub&1', key: 'a_b-c' });

  it('keeps every parameter in the fragment, out of requests to the page host', () => {
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://dongen-net.github.io/castdash/');
    expect(parsed.search).toBe('');
    expect(Object.fromEntries(new URLSearchParams(parsed.hash.slice(1)))).toEqual({
      homey: 'https://192-168-1-10.homey.homeylocal.com',
      hub: 'hub&1',
      key: 'a_b-c',
    });
  });

  it('has a hash that changes with the URL and does not contain it', () => {
    expect(hashUrl(url)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashUrl(url)).not.toBe(hashUrl(`${url}x`));
  });
});
