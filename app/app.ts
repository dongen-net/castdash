import Homey from 'homey';
import { HomeyAPI } from 'homey-api';
import type NestHubDevice from './drivers/nest_hub/device';
import { ApiError } from './lib/apiError';
import type { CostsState } from './lib/costs';
import { toCostsState } from './lib/costs';
import { isHubKeyValid } from './lib/hubKey';
import type { ApiDevice, RoomState } from './lib/room';
import { checkMode, isVotoDevice, limitSetpoint, toRoomState } from './lib/room';

const COST_MONITOR_APP_ID = 'net.dongen.costmonitor';

/** Narrow view on homey-api: the package ships without usable types for the managers used here. */
interface HomeyApiClient {
  devices: {
    getDevices(o: { $cache: boolean }): Promise<Record<string, ApiDevice>>;
    getDevice(o: { id: string; $cache: boolean }): Promise<ApiDevice>;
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

  async onInit(): Promise<void> {
    const api: unknown = await HomeyAPI.createAppAPI({ homey: this.homey });
    // homey-api ships without types for these managers; HomeyApiClient describes the part this app calls.
    this.api = api as HomeyApiClient;
    // Homey stops apps that ignore these warnings; the app holds no large buffers, so logging the reading is enough to act on.
    this.homey.on('memwarn', (data: unknown) => this.error('Geheugenwaarschuwing van Homey', data));
    this.homey.on('cpuwarn', (data: unknown) => this.error('CPU-waarschuwing van Homey', data));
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

  async setMode(hubId: unknown, key: unknown, value: unknown): Promise<string> {
    const voto = await this.linkedVoto(this.authorise(hubId, key));
    const mode = checkMode(voto, value);
    await this.api.devices.setCapabilityValue({ deviceId: voto.id, capabilityId: 'thermostat_mode', value: mode });
    return mode;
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
      return;
    }
    const voto = (await this.listVotos()).find(({ id }) => id === votoId);
    if (!voto) throw new ApiError(400, 'Dit is geen Voto-apparaat');
    await hub.linkVoto(voto);
  }

  async renewKey(hubId: unknown): Promise<void> {
    const hub = this.findHub(hubId);
    if (!hub) throw new ApiError(404, 'Onbekende Hub');
    await hub.renewKey();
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
