/**
 * Serves the page and a fake CastDash API on one port, to try the page in a desktop browser without a Homey:
 *   node page-tests/fake-homey.mjs
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const PORT = 8787;
const KEY = 'test';
const API = '/api/app/net.dongen.castdash';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };

const room = {
  name: 'Kantoor',
  available: true,
  temperature: 20.9,
  setpoint: { value: 20.5, min: 5, max: 30, step: 0.5 },
  mode: { value: 'heat', options: ['auto', 'heat', 'cool', 'off'].map((id) => ({ id, title: id })) },
  windowOpen: false,
  comfort: { id: 'too_cold', title: 'Te koud' },
  action: { id: 'heat', title: 'Verwarmen' },
  ventilation: { id: 'none', title: 'Niets' },
};
const parts = [
  { key: 'electricity', eur: 2.34 },
  { key: 'gas', eur: 0.64 },
  { key: 'water', eur: 0.31 },
  { key: 'fixed', eur: 1.32 },
];
const costs = { stale: false, eurPerHour: 0.25, todayEur: 4.6, houseW: 1769, aircoW: 472, actual: 4.6, forecast: 8.64, lastYear: 7.95, deltaPct: -32.7, parts };

async function readJson(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return body ? JSON.parse(body) : {};
}

async function handleApi(request, url) {
  const input = request.method === 'GET' ? Object.fromEntries(url.searchParams) : await readJson(request);
  if (input.key !== KEY) return [403, { error: 'Geen toegang' }];
  switch (`${request.method} ${url.pathname.slice(API.length)}`) {
    case 'GET /state':
      return [200, { v: 1, linked: true, room, costs }];
    case 'PUT /setpoint':
      room.setpoint.value = input.value;
      return [200, { value: input.value }];
    case 'PUT /mode':
      room.mode.value = input.mode;
      return [200, { mode: input.mode }];
    default:
      return [404, {}];
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith(API)) {
    const [status, body] = await handleApi(request, url);
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    return;
  }
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  try {
    const content = await readFile(new URL(`../page/${name}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream' }).end(content);
  } catch {
    response.writeHead(404).end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const origin = `http://localhost:${PORT}`;
  console.log(`${origin}/#${new URLSearchParams({ homey: origin, hub: 'test', key: KEY })}`);
});
