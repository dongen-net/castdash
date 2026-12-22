import { ApiError } from '../lib/apiError';
import { isVotoDevice, limitSetpoint, toRoomState } from '../lib/room';
import { votoDevice } from './fixtures';

function statusOf(action: () => unknown): number | null {
  try {
    action();
    return null;
  } catch (err) {
    if (err instanceof ApiError) return err.statusCode;
    throw err;
  }
}

describe('limitSetpoint', () => {
  it.each([
    [21, 21],
    [21.2, 21],
    [21.3, 21.5],
    [4, 5],
    [-100, 5],
    [99, 30],
  ])('turns %p into %p', (requested, expected) => {
    expect(limitSetpoint(votoDevice(), requested)).toBe(expected);
  });

  it('counts steps from the minimum and leaves no floating point noise', () => {
    const device = votoDevice({ capabilitiesObj: { target_temperature: { value: 20, min: 4.1, max: 30, step: 0.1 } } });
    expect(limitSetpoint(device, 20.3)).toBe(20.3);
  });

  it.each(['21', null, undefined, NaN, Infinity, {}])('rejects %p', (value) => {
    expect(statusOf(() => limitSetpoint(votoDevice(), value))).toBe(400);
  });

  it('refuses a device without a temperature range', () => {
    expect(statusOf(() => limitSetpoint(votoDevice({ capabilitiesObj: {} }), 20))).toBe(409);
  });
});

describe('toRoomState', () => {
  it('passes on only what the page shows', () => {
    expect(toRoomState(votoDevice(), 'Kantoor')).toEqual({
      name: 'Kantoor',
      available: true,
      temperature: 20.9,
      setpoint: { value: 20.5, min: 5, max: 30, step: 0.5 },
      on: true,
      windowOpen: true,
      comfort: { id: 'too_dry', title: 'Te droog' },
      action: { id: 'heat', title: 'Verwarmen' },
      ventilation: { id: 'none', title: 'Niets' },
    });
  });

  it('copes with values that are not known yet', () => {
    const state = toRoomState(votoDevice({ capabilitiesObj: { target_temperature: { value: null, min: 5, max: 30 } } }), 'Kantoor');
    expect(state).toMatchObject({ temperature: null, setpoint: { value: null, step: 0.5 }, on: null, windowOpen: false, comfort: null, action: null, ventilation: null });
  });
});

it.each([['off', false], ['auto', true], ['cool', true], [null, null]])('reports mode %p as on: %p', (value, on) => {
  expect(toRoomState(votoDevice({ capabilitiesObj: { thermostat_mode: { value } } }), 'Kantoor').on).toBe(on);
});

it('recognises only devices of the Voto app', () => {
  expect(isVotoDevice(votoDevice())).toBe(true);
  expect(isVotoDevice(votoDevice({ ownerUri: 'homey:app:com.tado' }))).toBe(false);
});
