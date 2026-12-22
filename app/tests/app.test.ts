import CastDashApp from '../app';
import type { ApiDevice } from '../lib/room';
import { appApi } from './__mocks__/homey-api';
import { daySummary, votoDevice } from './fixtures';

const HUB = 'hub-1';
const KEY = 'the-key';

function fakeHub(votoId: string | null) {
  return { hubId: () => HUB, hubKey: () => KEY, votoId: () => votoId, getName: () => 'Hub', linkVoto: jest.fn().mockResolvedValue(undefined), renewKey: jest.fn().mockResolvedValue(undefined) };
}

interface SetUp {
  votoId?: string | null;
  costMonitor?: () => Promise<unknown>;
}

async function setUp({ votoId = 'voto-1', costMonitor = () => Promise.resolve(daySummary) }: SetUp = {}) {
  const devices: Record<string, ApiDevice> = {
    'voto-1': votoDevice(),
    'lamp-1': votoDevice({ id: 'lamp-1', name: 'Lamp', ownerUri: 'homey:app:nl.philips.hue' }),
  };
  const written: unknown[] = [];
  appApi.current = {
    devices: {
      getDevices: () => Promise.resolve(devices),
      getDevice: ({ id }: { id: string }) => (devices[id] ? Promise.resolve(devices[id]) : Promise.reject(new Error('not found'))),
      setCapabilityValue: (write: unknown) => {
        written.push(write);
        return Promise.resolve();
      },
    },
    zones: { getZone: () => Promise.resolve({ name: 'Kantoor' }) },
  };
  const hub = fakeHub(votoId);
  const app = new CastDashApp();
  Object.assign(app, {
    homey: {
      on: () => undefined,
      drivers: { getDriver: () => ({ getDevices: () => [hub] }) },
      api: { getApiApp: () => ({ get: costMonitor }) },
    },
  });
  await app.onInit();
  return { app, hub, written };
}

describe('public endpoints', () => {
  it.each([
    [HUB, 'wrong'],
    [HUB, undefined],
    ['other', KEY],
    [undefined, undefined],
  ])('refuse hub %p with key %p, without touching a device', async (hub, key) => {
    const { app, written } = await setUp();
    const denied = { statusCode: 403, message: 'Geen toegang' };
    await expect(app.dashboardState(hub, key)).rejects.toMatchObject(denied);
    await expect(app.setSetpoint(hub, key, 21)).rejects.toMatchObject(denied);
    await expect(app.setMode(hub, key, 'off')).rejects.toMatchObject(denied);
    expect(written).toEqual([]);
  });

  it('return the room and the costs of today', async () => {
    const { app } = await setUp();
    await expect(app.dashboardState(HUB, KEY)).resolves.toMatchObject({
      v: 1,
      linked: true,
      room: { name: 'Kantoor', temperature: 20.9 },
      costs: { todayEur: 4.6, forecast: 8.64 },
    });
  });

  it('still return the room when Cost Monitor is away, and log that once', async () => {
    const { app } = await setUp({ costMonitor: () => Promise.reject(new Error('not installed')) });
    await app.dashboardState(HUB, KEY);
    await expect(app.dashboardState(HUB, KEY)).resolves.toMatchObject({ room: { name: 'Kantoor' }, costs: null });
    expect((app as unknown as { errors: unknown[] }).errors).toHaveLength(1);
  });

  it('tell that no Voto is linked', async () => {
    const { app, written } = await setUp({ votoId: null });
    await expect(app.dashboardState(HUB, KEY)).resolves.toMatchObject({ linked: false, room: null });
    await expect(app.setSetpoint(HUB, KEY, 21)).rejects.toMatchObject({ statusCode: 409 });
    expect(written).toEqual([]);
  });

  it('write only the setpoint and mode of the linked Voto', async () => {
    const { app, written } = await setUp();
    await expect(app.setSetpoint(HUB, KEY, 50)).resolves.toBe(30);
    await expect(app.setMode(HUB, KEY, 'off')).resolves.toBe('off');
    expect(written).toEqual([
      { deviceId: 'voto-1', capabilityId: 'target_temperature', value: 30 },
      { deviceId: 'voto-1', capabilityId: 'thermostat_mode', value: 'off' },
    ]);
  });

  it('refuse to write to a device that is not a Voto', async () => {
    const { app, written } = await setUp({ votoId: 'lamp-1' });
    await expect(app.setSetpoint(HUB, KEY, 21)).rejects.toMatchObject({ statusCode: 409 });
    expect(written).toEqual([]);
  });
});

describe('settings page', () => {
  it('offers only Voto devices and links the chosen one', async () => {
    const { app, hub } = await setUp({ votoId: null });
    await expect(app.listVotos()).resolves.toEqual([{ id: 'voto-1', name: 'Voto' }]);
    await app.linkVoto(HUB, 'voto-1');
    await app.linkVoto(HUB, null);
    expect(hub.linkVoto.mock.calls).toEqual([[{ id: 'voto-1', name: 'Voto' }], [null]]);
  });

  it('refuses another device and an unknown Hub', async () => {
    const { app } = await setUp();
    await expect(app.linkVoto(HUB, 'lamp-1')).rejects.toMatchObject({ statusCode: 400 });
    await expect(app.linkVoto('other', 'voto-1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(app.renewKey('other')).rejects.toMatchObject({ statusCode: 404 });
  });
});
