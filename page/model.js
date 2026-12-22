/** Page logic without DOM or network, so it runs in Node tests. */

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** Accepts only a Homey on the LAN (or a local test server), so a crafted link cannot point the page elsewhere. */
function isAllowedHomey(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (LOCAL_HOSTS.includes(url.hostname)) return true;
  return url.protocol === 'https:' && url.hostname.endsWith('.homey.homeylocal.com');
}

export function parseParams(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const homey = params.get('homey');
  const hub = params.get('hub');
  const key = params.get('key');
  if (!homey || !hub || !key || !isAllowedHomey(homey)) return null;
  return { homey: new URL(homey).origin, hub, key };
}

export function stepSetpoint(current, direction, { min, max, step }) {
  const next = Math.min(max, Math.max(min, current + direction * step));
  return Math.round(next * 1000) / 1000;
}

const CONFIRM_TIMEOUT_MS = 20_000;

/**
 * A value the user changed, shown until Homey reports the same value. Homey can report the old value for a few
 * seconds after a write; without this the display would jump back and forth.
 */
export class PendingValue {
  #value = null;
  #version = 0;
  #sentAt = null;

  get active() {
    return this.#value !== null;
  }

  shown(actual) {
    return this.#value ?? actual;
  }

  /** Returns the version to pass to sent() or failed(), which ignore replies to an older change. */
  change(value) {
    this.#value = value;
    this.#sentAt = null;
    this.#version += 1;
    return this.#version;
  }

  sent(version, accepted, now) {
    if (version !== this.#version) return;
    this.#value = accepted;
    this.#sentAt = now;
  }

  failed(version) {
    if (version === this.#version) this.#clear();
  }

  observe(actual, now) {
    if (this.#sentAt === null) return;
    if (actual === this.#value || now - this.#sentAt > CONFIRM_TIMEOUT_MS) this.#clear();
  }

  #clear() {
    this.#value = null;
    this.#sentAt = null;
  }
}

const UNKNOWN = '–';
const oneDecimal = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const euros = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const watts = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 });

const format = (formatter, suffix = '') => (value) => (value === null || value === undefined ? UNKNOWN : formatter.format(value) + suffix);

export const formatDegrees = format(oneDecimal);
export const formatEuros = format(euros);
export const formatWatts = format(watts, ' W');

const MODE_LABELS = { auto: 'Auto', heat: 'Verwarmen', cool: 'Koelen', off: 'Uit' };

export function modeLabel({ id, title }) {
  return MODE_LABELS[id] ?? title;
}

const ACTION_LABELS = { heat: 'Verwarmen', cool: 'Koelen', dehumidify: 'Ontvochtigen', idle: 'In rust' };

/** One indicator, most important first: an open window or a switched off thermostat explains why nothing happens. */
export function indicatorFor(room) {
  if (!room) return null;
  if (room.windowOpen) return { kind: 'window', text: 'Raam open' };
  if (room.mode?.value === 'off') return { kind: 'off', text: 'Uit' };
  if (room.ventilation && room.ventilation.id !== 'none') return { kind: 'ventilate', text: room.ventilation.title };
  if (!room.action) return null;
  const { id, title } = room.action;
  return id in ACTION_LABELS ? { kind: id, text: ACTION_LABELS[id] } : { kind: 'idle', text: title };
}

const PART_LABELS = { electricity: 'Stroom', gas: 'Gas', water: 'Water', fixed: 'Vast' };

export function partLabel(key) {
  return PART_LABELS[key] ?? key;
}

/** Gap between two segments, in percent of the ring. */
const RING_GAP = 0.6;

/** Segments in percent of the ring. A negative part (feed-in worth more than usage) has no place in a ring. */
export function ringSegments(parts) {
  const total = parts.reduce((sum, { eur }) => sum + Math.max(0, eur), 0);
  if (total === 0) return [];
  let start = 0;
  return parts.flatMap(({ key, eur }) => {
    const share = (Math.max(0, eur) / total) * 100;
    const segment = { key, start, length: share - RING_GAP };
    start += share;
    return segment.length > 0 ? [segment] : [];
  });
}

/** Below last year is good, above is bad; the arrow repeats what the colour says. */
export function describeDelta(deltaPct) {
  if (deltaPct === null || deltaPct === undefined) return null;
  const rounded = Math.round(deltaPct);
  if (rounded === 0) return { trend: 'equal', text: '=', label: 'als vorig jaar' };
  return rounded < 0
    ? { trend: 'below', text: `▼ ${-rounded}%`, label: 'onder vorig jaar' }
    : { trend: 'above', text: `▲ ${rounded}%`, label: 'boven vorig jaar' };
}

export function noticeFor({ error, state }) {
  if (error === 'denied') return 'Geen toegang: de sleutel van deze Hub klopt niet';
  if (error === 'lost') return 'Geen verbinding met Homey';
  if (!state) return null;
  if (!state.linked) return 'Kies in de CastDash-instellingen een Voto voor deze Hub';
  if (!state.room) return 'Voto is niet te lezen';
  if (!state.room.available) return 'Voto is niet bereikbaar';
  if (!state.costs) return 'Kostenmonitor is niet bereikbaar';
  if (state.costs.stale) return 'Kosten zijn niet actueel';
  return null;
}
