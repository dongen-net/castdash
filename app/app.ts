import Homey from 'homey';
import { HomeyAPI } from 'homey-api';
import type NestHubDevice from './drivers/nest_hub/device';
import { ApiError } from './lib/apiError';
import type { CostsState } from './lib/costs';
import { toCostsState } from './lib/costs';
import { isHubKeyValid } from './lib/hubKey';
import { modeForPower, modeToRemember } from './lib/power';
import type { ApiDevice, RoomState } from './lib/room';
import { isVotoDevice, limitSetpoint, MODE_OFF, modeOf, toRoomState } from './lib/room';

const COST_MONITOR_APP_ID = 'net.dongen.costmonitor';
/** Safety net for mode changes the live subscription misses, for example while Homey restarts the Voto app. */
const MODE_SYNC_INTERVAL_MS = 60_000;

interface CapabilitySubscription {
  destroy(): void;
}

interface LiveDevice extends ApiDevice {
  makeCapabilityInstance(capabilityId: string, listener: (value: unknown) => void): CapabilitySubscription;
}

/** Narrow view on homey-api: the package ships without usable types for the managers used here. */
interface HomeyApiClient {
  devices: {
    getDevices(o: { $cache: boolean }): Promise<Record<string, ApiDevice>>;
    getDevice(o: { id: string; $cache: boolean }): Promise<LiveDevice>;
    setCapabilityValue(o: { deviceId: string; capabilityId: string; value: unknown }): Promise<unknown>;
  };
  zones: { getZone(o: { id: string }): Promise<{ name: string }> };
}

export interface DashboardState {
  v: 1;
  linked: boolean;
  room: RoomState | null;
  costs: CostsState | null;
}

export interface HubSummary {
  id: string;
  name: string;
  votoId: string | null;
}

export default class CastDashApp extends Homey.App {
  private api!: HomeyApiClient;
  private readonly failing = new Set<string>();
  private readonly modeSubscriptions = new Map<string, CapabilitySubscription>();

  async onInit(): Promise<void> {
    const api: unknown = await HomeyAPI.createAppAPI({ homey: this.homey });
    // homey-api ships without types for these managers; HomeyApiClient describes the part this app calls.
    this.api = api as HomeyApiClient;
    // Homey stops apps that ignore these warnings; the app holds no large buffers, so logging the reading is enough to act on.
    this.homey.on('memwarn', (data: unknown) => this.error('Geheugenwaarschuwing van Homey', data));
    this.homey.on('cpuwarn', (data: unknown) => this.error('CPU-waarschuwing van Homey', data));
    this.homey.setInterval(() => void this.syncModes(), MODE_SYNC_INTERVAL_MS);
  }

  async dashboardState(hubId: unknown, key: unknown): Promise<DashboardState> {
    const votoId = this.authorise(hubId, key).votoId();
    const [room, costs] = await Promise.all([
      votoId === null ? null : this.orNull('Voto lezen', () => this.roomState(votoId)),
      this.orNull('Kostenmonitor lezen', async () =>
        toCostsState(await this.homey.api.getApiApp(COST_MONITOR_APP_ID).get('/summary?period=day')),
      ),
    ]);
    return { v: 1, linked: votoId !== null, room, costs };
  }

  async setSetpoint(hubId: unknown, key: unknown, value: unknown): Promise<number> {
    const voto = await this.linkedVoto(this.authorise(hubId, key));
    const setpoint = limitSetpoint(voto, value);
    await this.api.devices.setCapabilityValue({ deviceId: voto.id, capabilityId: 'target_temperature', value: setpoint });
    return setpoint;
  }

  async setPower(hubId: unknown, key: unknown, on: unknown): Promise<boolean> {
    const hub = this.authorise(hubId, key);
    const voto = await this.linkedVoto(hub);
    await this.rememberMode(voto.id, modeOf(voto));
    const mode = modeForPower(voto, on, hub.lastMode());
    await this.api.devices.setCapabilityValue({ deviceId: voto.id, capabilityId: 'thermostat_mode', value: mode });
    return mode !== MODE_OFF;
  }

  /** Follows the mode of every linked Voto, so switching on returns to it whoever changed it. Never rejects. */
  async syncModes(): Promise<void> {
    const linked = new Set(this.hubs().flatMap((hub) => hub.votoId() ?? []));
    for (const [votoId, subscription] of this.modeSubscriptions) {
      if (linked.has(votoId)) continue;
      subscription.destroy();
      this.modeSubscriptions.delete(votoId);
    }
    await Promise.all([...linked].map((votoId) => this.orNull('Modus van Voto volgen', () => this.followMode(votoId))));
  }

  async listVotos(): Promise<{ id: string; name: string }[]> {
    const devices = await this.api.devices.getDevices({ $cache: false });
    return Object.values(devices)
      .filter(isVotoDevice)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  listHubs(): HubSummary[] {
    return this.hubs().map((hub) => ({ id: hub.hubId(), name: hub.getName(), votoId: hub.votoId() }));
  }

  async linkVoto(hubId: unknown, votoId: unknown): Promise<void> {
    const hub = this.findHub(hubId);
    if (!hub) throw new ApiError(404, 'Onbekende Hub');
    if (votoId === null) {
      await hub.linkVoto(null);
      await this.syncModes();
      return;
    }
    const voto = (await this.listVotos()).find(({ id }) => id === votoId);
    if (!voto) throw new ApiError(400, 'Dit is geen Voto-apparaat');
    await hub.linkVoto(voto);
    await this.syncModes();
  }

  async renewKey(hubId: unknown): Promise<void> {
    const hub = this.findHub(hubId);
    if (!hub) throw new ApiError(404, 'Onbekende Hub');
    await hub.renewKey();
  }

  private async followMode(votoId: string): Promise<null> {
    const voto = await this.api.devices.getDevice({ id: votoId, $cache: false });
    if (!this.modeSubscriptions.has(votoId)) {
      const subscription = voto.makeCapabilityInstance('thermostat_mode', (mode) => {
        this.rememberMode(votoId, mode).catch((err: unknown) => this.error('Modus onthouden mislukt', err));
      });
      this.modeSubscriptions.set(votoId, subscription);
    }
    await this.rememberMode(votoId, modeOf(voto));
    return null;
  }

  private async rememberMode(votoId: string, value: unknown): Promise<void> {
    const mode = modeToRemember(value);
    if (mode === null) return;
    await Promise.all(this.hubs().filter((hub) => hub.votoId() === votoId).map((hub) => hub.rememberMode(mode)));
  }

  private hubs(): NestHubDevice[] {
    // The SDK types every driver's devices as the base class; this driver creates only NestHubDevice.
    return this.homey.drivers.getDriver('nest_hub').getDevices() as NestHubDevice[];
  }

  private findHub(hubId: unknown): NestHubDevice | undefined {
    return this.hubs().find((hub) => hub.hubId() === hubId);
  }

  /** An unknown Hub and a wrong key give the same answer, so the endpoint does not reveal which Hubs exist. */
  private authorise(hubId: unknown, key: unknown): NestHubDevice {
    const hub = this.findHub(hubId);
    if (!hub || !isHubKeyValid(hub.hubKey(), key)) throw new ApiError(403, 'Geen toegang');
    return hub;
  }

  private async linkedVoto(hub: NestHubDevice): Promise<ApiDevice> {
    const id = hub.votoId();
    if (id === null) throw new ApiError(409, 'Er is geen Voto gekoppeld aan deze Hub');
    const device = await this.api.devices.getDevice({ id, $cache: false });
    if (!isVotoDevice(device)) throw new ApiError(409, 'Het gekoppelde apparaat is geen Voto');
    return device;
  }

  private async roomState(votoId: string): Promise<RoomState> {
    const device = await this.api.devices.getDevice({ id: votoId, $cache: false });
    const zone = await this.api.zones.getZone({ id: device.zone });
    return toRoomState(device, zone.name);
  }

  /** The page polls every few seconds, so only the first failure of a streak is logged. */
  private async orNull<T>(what: string, read: () => Promise<T | null>): Promise<T | null> {
    try {
      const value = await read();
      this.failing.delete(what);
      return value;
    } catch (err) {
      if (!this.failing.has(what)) this.error(`${what} mislukt`, err);
      this.failing.add(what);
      return null;
    }
  }
}

module.exports = CastDashApp;
