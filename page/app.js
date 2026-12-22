import { keepOnScreen } from './cast.js';
import { DeniedError, HomeyClient } from './homey.js';
import { formatDegrees, formatEuros, formatWatts, modeLabel, noticeFor, parseParams, PendingValue, stepSetpoint } from './model.js';

const POLL_MS = 15_000;
/** Long enough to tap several steps, so Voto gets one new setpoint instead of a series. */
const SETPOINT_SEND_DELAY_MS = 1_500;
/** One missed poll is common on wifi; hiding the dashboard for it would make the screen restless. */
const FAILURES_BEFORE_LOST = 2;

const byId = (id) => document.getElementById(id);
const setpoint = new PendingValue();
const mode = new PendingValue();

let client = null;
let state = null;
let error = null;
let failures = 0;
let actionFailed = false;
let sendTimer = null;

function renderModes(room) {
  const options = room?.mode?.options ?? [];
  const container = byId('modes');
  const ids = options.map(({ id }) => id).join();
  if (container.dataset.ids !== ids) {
    container.dataset.ids = ids;
    container.replaceChildren(
      ...options.map((option) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mode = option.id;
        button.textContent = modeLabel(option);
        button.addEventListener('click', () => chooseMode(option.id));
        return button;
      }),
    );
  }
  const current = mode.shown(room?.mode?.value);
  for (const button of container.children) button.setAttribute('aria-pressed', String(button.dataset.mode === current));
}

function render() {
  const room = state?.room ?? null;
  const costs = state?.costs ?? null;

  byId('dashboard').dataset.connection = error ? 'lost' : state ? 'ok' : 'loading';
  if (room) byId('room-name').textContent = room.name;
  byId('comfort').textContent = room?.comfort?.title ?? '';
  byId('window').hidden = !room?.windowOpen;
  byId('temperature').textContent = formatDegrees(room?.temperature);

  const value = setpoint.shown(room?.setpoint?.value ?? null);
  byId('setpoint').textContent = formatDegrees(value);
  document.querySelector('.setpoint').classList.toggle('pending', setpoint.active);
  byId('down').disabled = !room?.setpoint || value === null || value <= room.setpoint.min;
  byId('up').disabled = !room?.setpoint || value === null || value >= room.setpoint.max;
  renderModes(room);

  byId('today').textContent = formatEuros(costs?.todayEur ?? costs?.actual);
  byId('forecast').textContent = formatEuros(costs?.forecast);
  byId('per-hour').textContent = formatEuros(costs?.eurPerHour);
  byId('house').textContent = formatWatts(costs?.houseW);
  byId('airco').textContent = formatWatts(costs?.aircoW);
  byId('costs').classList.toggle('stale', costs?.stale === true);

  showNotice(actionFailed && !error ? 'Wijziging niet doorgevoerd' : noticeFor({ error, state }));
}

function showNotice(text) {
  byId('notice').textContent = text ?? '';
  byId('notice').hidden = !text;
}

function renderClock() {
  byId('clock').textContent = new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
}

async function refresh() {
  try {
    state = await client.state();
    error = null;
    failures = 0;
    actionFailed = false;
    setpoint.observe(state.room?.setpoint?.value, Date.now());
    mode.observe(state.room?.mode?.value, Date.now());
  } catch (err) {
    failures += 1;
    if (err instanceof DeniedError) error = 'denied';
    else if (!state || failures >= FAILURES_BEFORE_LOST) error = 'lost';
  }
  render();
}

async function poll() {
  await refresh();
  setTimeout(poll, POLL_MS);
}

async function send(pending, version, write) {
  try {
    pending.sent(version, await write(), Date.now());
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
  sendTimer = setTimeout(() => send(setpoint, version, () => client.setSetpoint(value)), SETPOINT_SEND_DELAY_MS);
  render();
}

function chooseMode(id) {
  const version = mode.change(id);
  actionFailed = false;
  render();
  void send(mode, version, () => client.setMode(id));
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
  void poll();
}

start();
