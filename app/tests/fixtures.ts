import type { ApiDevice } from '../lib/room';

export function votoDevice(overrides: Partial<ApiDevice> = {}): ApiDevice {
  return {
    id: 'voto-1',
    name: 'Voto',
    zone: 'zone-1',
    available: true,
    ownerUri: 'homey:app:net.dongen.voto',
    capabilitiesObj: {
      target_temperature: { value: 20.5, min: 5, max: 30, step: 0.5 },
      measure_temperature: { value: 20.9 },
      thermostat_mode: { value: 'heat', values: [{ id: 'auto', title: 'Automatisch' }, { id: 'heat', title: 'Verhitten' }, { id: 'off', title: 'Uit' }] },
      comfort_state: { value: 'too_dry', values: [{ id: 'comfortable', title: 'Comfortabel' }, { id: 'too_dry', title: 'Te droog' }] },
      context_window: { value: true },
      measure_humidity: { value: 40 },
    },
    ...overrides,
  };
}

export const daySummary = {
  v: 1,
  stale: false,
  period: { kind: 'day' },
  total: { actual: 4.6, forecast: 8.64, lastYear: 7.95, expected: 6.84 },
  parts: [{ key: 'gas', eur: 1 }],
  now: { eurPerHour: 0.25, todayEur: 4.6, houseW: 769, aircoW: 472, tempC: 6.2 },
};
