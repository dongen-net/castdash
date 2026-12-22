import CastDashApp from '../app';
import type { ApiDevice } from '../lib/room';
import { appApi } from './__mocks__/homey-api';
import { daySummary, votoDevice } from './fixtures';

const HUB = 'hub-1';
const KEY = 'the-key';

class FakeHub {
  mode: string | null = null;
  readonly links: ({ id: string } | null)[] = [];
  constructor(public voto: string | null) {}
  hubId = (): string => HUB;
  hubKey = (): string => KEY;
  getName = (): string => 'Hub';
  votoId = (): string | null => this.voto;
  lastMode = (): string | null => this.mode;
  rememberMode = (mode: string): Promise<void> => {
    this.mode = mode;
    return Promise.resolve();
  };
  linkVoto = (voto: { id: string } | null): Promise<void> => {
    this.links.push(voto);
    this.voto = voto?.id ?? null;
    return Promise.resolve();
  };
}

type ModeListener = (mode: string) => void;

interface SetUp {
  votoId?: string | null;
  costMonitor?: () => Promise<unknown>;
}

async function setUp({ votoId = 'voto-1', costMonitor = () => Promise.resolve(daySummary) }: SetUp = {}) {
  const devices: Record<string, ApiDevice> = {
    'voto-1': votoDevice(),
    'lamp-1': votoDevice({ id: 'lamp-1', name: 'Lamp', ownerUri: 'homey:app:nl.philips.hue' }),
  };
  const written: { capabilityId: string; value: unknown }[] = [];
  const listeners = new Map<string, ModeListener>();
  /** A mode change from outside this app, such as the button on the Voto. */
  const changeMode = (id: string, value: string): void => {
    const mode = devices[id]?.capabilitiesObj?.['thermostat_mode'];
    if (mode) mode.value = value;
    listeners.get(id)?.(value);
  };
  appApi.current = {
    devices: {
      getDevices: () => Promise.resolve(devices),
      getDevice: ({ id }: { id: string }) => (devices[id] ? Promise.resolve({
        ...devices[id],
        makeCapabilityInstance: (_capability: string, listener: ModeListener) => {
          listeners.set(id, listener);
          return { destroy: () => listeners.delete(id) };
        },
      }) : Promise.reject(new Error('not found'))),
      setCapabilityValue: (write: { deviceId: string; capabilityId: string; value: string }) => {
        written.push(write);
        if (write.capabilityId === 'thermostat_mode') changeMode(write.deviceId, write.value);
        return Promise.resolve();
      },
    },
    zones: { getZone: () => Promise.resolve({ name: 'Kantoor' }) },
  };
  const hub = new FakeHub(votoId);
  const app = new CastDashApp();
  Object.assign(app, {
    homey: {
      on: () => undefined,
      setInterval: () => undefined,
      drivers: { getDriver: () => ({ getDevices: () => [hub] }) },
      api: { getApiApp: () => ({ get: costMonitor }) },
    },
  });
  await app.onInit();
  await app.syncModes();
  return { app, hub, written, listeners, changeMode };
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
    await expect(app.setPower(hub, key, false)).rejects.toMatchObject(denied);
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

  it('write only the setpoint and power of the linked Voto', async () => {
    const { app, written } = await setUp();
    await expect(app.setSetpoint(HUB, KEY, 50)).resolves.toBe(30);
    await expect(app.setPower(HUB, KEY, false)).resolves.toBe(false);
    expect(written).toEqual([
      { deviceId: 'voto-1', capabilityId: 'target_temperature', value: 30 },
      { deviceId: 'voto-1', capabilityId: 'thermostat_mode', value: 'off' },
    ]);
  });

  it('refuse to write to a device that is not a Voto', async () => {
    const { app, written } = await setUp({ votoId: 'lamp-1' });
    await expect(app.setSetpoint(HUB, KEY, 21)).rejects.toMatchObject({ statusCode: 409 });
    await expect(app.setPower(HUB, KEY, false)).rejects.toMatchObject({ statusCode: 409 });
    expect(written).toEqual([]);
  });
});

describe('switching on and off', () => {
  const modes = (written: { value: unknown }[]): unknown[] => written.map(({ value }) => value);

  it('returns to the mode from before switching off', async () => {
    const { app, written } = await setUp();
    await app.setPower(HUB, KEY, false);
    await expect(app.setPower(HUB, KEY, true)).resolves.toBe(true);
    expect(modes(written)).toEqual(['off', 'heat']);
  });

  it('remembers a mode that was chosen and switched off elsewhere', async () => {
    const { app, written, changeMode } = await setUp();
    changeMode('voto-1', 'auto');
    changeMode('voto-1', 'off');
    await app.setPower(HUB, KEY, true);
    expect(modes(written)).toEqual(['auto']);
  });

  it('notices a missed change at the next sync', async () => {
    const { app, hub, listeners, changeMode } = await setUp();
    listeners.clear();
    changeMode('voto-1', 'auto');
    expect(hub.mode).toBe('heat');
    await app.syncModes();
    expect(hub.mode).toBe('auto');
  });

  it('follows the new Voto and lets go of the old one after linking', async () => {
    const { app, listeners } = await setUp();
    expect([...listeners.keys()]).toEqual(['voto-1']);
    await app.linkVoto(HUB, null);
    expect([...listeners.keys()]).toEqual([]);
    await app.linkVoto(HUB, 'voto-1');
    expect([...listeners.keys()]).toEqual(['voto-1']);
  });

  it('keeps running when the Voto cannot be read', async () => {
    const { app } = await setUp({ votoId: 'gone' });
    await expect(app.syncModes()).resolves.toBeUndefined();
  });
});

describe('settings page', () => {
  it('offers only Voto devices and links the chosen one', async () => {
    const { app, hub } = await setUp({ votoId: null });
    await expect(app.listVotos()).resolves.toEqual([{ id: 'voto-1', name: 'Voto' }]);
    await app.linkVoto(HUB, 'voto-1');
    await app.linkVoto(HUB, null);
    expect(hub.links).toEqual([{ id: 'voto-1', name: 'Voto' }, null]);
  });

  it('refuses another device and an unknown Hub', async () => {
    const { app } = await setUp();
    await expect(app.linkVoto(HUB, 'lamp-1')).rejects.toMatchObject({ statusCode: 400 });
    await expect(app.linkVoto('other', 'voto-1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(app.renewKey('other')).rejects.toMatchObject({ statusCode: 404 });
  });
});
