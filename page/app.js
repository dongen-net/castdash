import { keepOnScreen } from './cast.js';
import { DeniedError, HomeyClient } from './homey.js';
import {
  costsNoticeFor,
  describeDelta,
  formatDegrees,
  formatEuros,
  formatWatts,
  indicatorFor,
  isEvening,
  noticeFor,
  parseParams,
  partLabel,
  PendingValue,
  ringSegments,
  roomNoticeFor,
  stepSetpoint,
} from './model.js';

const POLL_MS = 15_000;
/** Polling faster while a change awaits confirmation keeps the setpoint from looking stuck. */
const CONFIRM_POLL_MS = 2_000;
/** Long enough to tap several steps, so Voto gets one new setpoint instead of a series. */
const SETPOINT_SEND_DELAY_MS = 1_500;
/** One missed poll is common on wifi; hiding the dashboard for it would make the screen restless. */
const FAILURES_BEFORE_LOST = 2;

const byId = (id) => document.getElementById(id);
const setpoint = new PendingValue();
const power = new PendingValue();

let client = null;
let state = null;
let error = null;
let failures = 0;
let actionFailed = false;
let sendTimer = null;
let pollTimer = null;

function renderPower(on) {
  const known = typeof on === 'boolean';
  byId('power').disabled = !known;
  byId('power').setAttribute('aria-checked', String(on === true));
  byId('power-text').textContent = known ? (on ? 'Aan' : 'Uit') : '–';
}

function renderIndicator(room, on) {
  const notice = actionFailed ? 'Wijziging niet doorgevoerd' : roomNoticeFor(state);
  const indicator = notice ? { kind: 'warning', text: notice } : indicatorFor(room, on);
  byId('indicator').hidden = !indicator;
  if (!indicator) return;
  byId('indicator').dataset.kind = indicator.kind;
  byId('indicator-icon').setAttribute('href', `#icon-${indicator.kind}`);
  byId('indicator-text').textContent = indicator.text;
}

function ringSegment({ key, start, length }) {
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const attributes = { cx: 50, cy: 50, r: 46, pathLength: 100, 'stroke-dasharray': `${length} ${100 - length}`, 'stroke-dashoffset': -start };
  for (const [name, value] of Object.entries(attributes)) circle.setAttribute(name, value);
  circle.dataset.part = key;
  return circle;
}

function partRow({ key, eur }) {
  const row = document.createElement('li');
  row.dataset.part = key;
  row.append(...[partLabel(key), formatEuros(eur)].map((text) => {
    const span = document.createElement('span');
    span.textContent = text;
    return span;
  }));
  return row;
}

function renderParts(costs) {
  // An app from before 0.2.0 sends no parts; the ring then stays empty.
  const parts = costs?.parts ?? [];
  byId('ring').replaceChildren(...ringSegments(parts).map(ringSegment));
  byId('parts').replaceChildren(...parts.map(partRow));

  const delta = describeDelta(costs?.deltaPct);
  byId('delta').hidden = !delta;
  byId('delta-label').hidden = !delta;
  if (!delta) return;
  byId('delta').textContent = delta.text;
  byId('delta').dataset.trend = delta.trend;
  byId('delta-label').textContent = delta.label;
}

function render() {
  const room = state?.room ?? null;
  const costs = state?.costs ?? null;

  byId('dashboard').dataset.connection = error ? 'lost' : state ? 'ok' : 'loading';
  if (room) byId('room-name').textContent = room.name;
  byId('comfort').textContent = room?.comfort?.title ?? '';
  // An app from before 0.3.0 sends no `on` and has no /power; the button then stays disabled.
  const on = power.shown(room?.on);
  renderIndicator(room, on);
  renderPower(on);
  byId('temperature').textContent = formatDegrees(room?.temperature);

  const value = setpoint.shown(room?.setpoint?.value ?? null);
  byId('setpoint').textContent = formatDegrees(value);
  document.querySelector('.setpoint').classList.toggle('pending', setpoint.active);
  const adjustable = room?.setpoint && value !== null && on !== false;
  document.querySelector('.room').classList.toggle('off', on === false);
  byId('down').disabled = !adjustable || value <= room.setpoint.min;
  byId('up').disabled = !adjustable || value >= room.setpoint.max;

  byId('today').textContent = formatEuros(costs?.todayEur ?? costs?.actual);
  renderParts(costs);
  byId('forecast').textContent = formatEuros(costs?.forecast);
  byId('house').textContent = formatWatts(costs?.houseW);
  byId('costs').classList.toggle('stale', costs?.stale === true);
  const costsNotice = costsNoticeFor(state);
  byId('costs-title').textContent = costsNotice ?? 'Vandaag';
  byId('costs-title').classList.toggle('warning', costsNotice !== null);

  showNotice(noticeFor(error));
}

function showNotice(text) {
  byId('notice').textContent = text ?? '';
  byId('notice').hidden = !text;
}

function renderClock() {
  const now = new Date();
  byId('clock').textContent = now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  byId('dashboard').dataset.evening = String(isEvening(now));
}

async function refresh() {
  try {
    state = await client.state();
    error = null;
    failures = 0;
    actionFailed = false;
    setpoint.observe(state.room?.setpoint?.value, Date.now());
    power.observe(state.room?.on, Date.now());
  } catch (err) {
    failures += 1;
    if (err instanceof DeniedError) error = 'denied';
    else if (!state || failures >= FAILURES_BEFORE_LOST) error = 'lost';
  }
  render();
}

async function poll() {
  await refresh();
  pollIn(failures === 0 && (setpoint.active || power.active) ? CONFIRM_POLL_MS : POLL_MS);
}

function pollIn(delayMs) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, delayMs);
}

/** `store` puts the accepted value in the last known state, so a later failed change falls back to it and not to an older poll. */
async function send(pending, version, write, store) {
  try {
    const accepted = await write();
    if (state?.room) store(state.room, accepted);
    pending.sent(version, accepted, Date.now());
    pollIn(CONFIRM_POLL_MS);
  } catch {
    pending.failed(version);
    actionFailed = true;
  }
  render();
}

function changeSetpoint(direction) {
  const range = state?.room?.setpoint;
  const current = setpoint.shown(range?.value ?? null);
  if (!range || current === null) return;
  const value = stepSetpoint(current, direction, range);
  const version = setpoint.change(value);
  actionFailed = false;
  clearTimeout(sendTimer);
  const store = (room, accepted) => {
    if (room.setpoint) room.setpoint.value = accepted;
  };
  sendTimer = setTimeout(() => send(setpoint, version, () => client.setSetpoint(value), store), SETPOINT_SEND_DELAY_MS);
  render();
}

function togglePower() {
  const on = !power.shown(state?.room?.on);
  const version = power.change(on);
  actionFailed = false;
  render();
  void send(power, version, () => client.setPower(on), (room, accepted) => {
    room.on = accepted;
  });
}

function start() {
  renderClock();
  setInterval(renderClock, 1_000);
  keepOnScreen();

  const params = parseParams(location.hash);
  if (!params) {
    showNotice('Open dit dashboard vanuit de CastDash-app op Homey');
    return;
  }
  client = new HomeyClient(params);
  byId('down').addEventListener('click', () => changeSetpoint(-1));
  byId('up').addEventListener('click', () => changeSetpoint(1));
  byId('power').addEventListener('click', togglePower);
  void poll();
}

start();
