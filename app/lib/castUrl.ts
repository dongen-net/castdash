import { createHash } from 'node:crypto';

export const PAGE_URL = 'https://dongen-net.github.io/castdash/';

/**
 * Homey serves a valid certificate only on this name, which resolves to the LAN address in the label. The page is
 * loaded over HTTPS, so the browser would block plain http://<ip> as mixed content.
 */
export function homeyOrigin(localAddress: string): string {
  const ip = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(localAddress)?.[1];
  if (ip === undefined) throw new Error(`Onverwacht lokaal adres van Homey: "${localAddress}"`);
  return `https://${ip.replaceAll('.', '-')}.homey.homeylocal.com`;
}

/**
 * Everything about the house goes in the fragment, which browsers never send to the server that hosts the page. The
 * app version is in the query, so an updated app casts again and the Hub loads the current page.
 */
export function buildCastUrl({ version, homey, hub, key }: { version: string; homey: string; hub: string; key: string }): string {
  return `${PAGE_URL}?v=${encodeURIComponent(version)}#${new URLSearchParams({ homey, hub, key }).toString()}`;
}

export function hashUrl(url: string): string {
  return createHash('sha256').update(url).digest('hex');
}
