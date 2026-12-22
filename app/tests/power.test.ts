import { ApiError } from '../lib/apiError';
import { modeForPower, modeToRemember } from '../lib/power';
import type { ApiDevice } from '../lib/room';
import { votoDevice } from './fixtures';

const inMode = (value: string, modes = ['auto', 'heat', 'cool', 'off']): ApiDevice =>
  votoDevice({ capabilitiesObj: { thermostat_mode: { value, values: modes.map((id) => ({ id })) } } });

function statusOf(action: () => unknown): number | null {
  try {
    action();
    return null;
  } catch (err) {
    if (err instanceof ApiError) return err.statusCode;
    throw err;
  }
}

describe('modeToRemember', () => {
  it.each(['auto', 'heat', 'cool'])('remembers %s', (mode) => {
    expect(modeToRemember(mode)).toBe(mode);
  });

  it.each(['off', '', null, undefined, 1])('ignores %p', (mode) => {
    expect(modeToRemember(mode)).toBeNull();
  });
});

describe('modeForPower', () => {
  it('switches off from any mode', () => {
    expect(modeForPower(inMode('cool'), false, 'cool')).toBe('off');
  });

  it('returns to the remembered mode', () => {
    expect(modeForPower(inMode('off'), true, 'heat')).toBe('heat');
  });

  it('switches on in auto when nothing is remembered', () => {
    expect(modeForPower(inMode('off'), true, null)).toBe('auto');
  });

  it('switches on in auto when this Voto does not know the remembered mode', () => {
    expect(modeForPower(inMode('off'), true, 'dry')).toBe('auto');
  });

  it('leaves the mode alone when it is already on', () => {
    expect(modeForPower(inMode('cool'), true, 'heat')).toBe('cool');
  });

  it.each(['true', 1, null, undefined, 'heat'])('rejects %p, so a caller can never choose a mode', (on) => {
    expect(statusOf(() => modeForPower(inMode('off'), on, 'heat'))).toBe(400);
  });

  it('refuses a device that cannot be switched', () => {
    expect(statusOf(() => modeForPower(inMode('heat', ['heat']), false, null))).toBe(409);
  });
});
