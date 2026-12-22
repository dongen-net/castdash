import Homey from 'homey';
import type { CastAddress } from '../../lib/castClient';
import type NestHubDevice from './device';

const CAST_PORT = 8009;

interface DiscoveredHub {
  id: string;
  address: string;
  port?: number;
  txt?: Record<string, string | undefined>;
}

export default class NestHubDriver extends Homey.Driver {
  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onInit(): Promise<void> {
    const { flow } = this.homey;
    flow.getActionCard('start_casting').registerRunListener(({ device }: { device: NestHubDevice }) => device.setCasting(true));
    flow.getActionCard('stop_casting').registerRunListener(({ device }: { device: NestHubDevice }) => device.setCasting(false));
    flow.getConditionCard('dashboard_showing').registerRunListener(({ device }: { device: NestHubDevice }) => device.isDashboardShowing());
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onPairListDevices(): Promise<{ name: string; data: { id: string } }[]> {
    return this.discovered().map((hub) => ({ name: hub.txt?.['fn'] ?? 'Nest Hub', data: { id: hub.id } }));
  }

  /** Read from discovery on every call, because the address changes with DHCP. */
  addressOf(hubId: string): CastAddress | null {
    const hub = this.discovered().find(({ id }) => id === hubId);
    return hub ? { host: hub.address, port: hub.port ?? CAST_PORT } : null;
  }

  private discovered(): DiscoveredHub[] {
    // The strategy in the manifest is mDNS-SD, so every result has the mDNS fields.
    return Object.values(this.getDiscoveryStrategy()?.getDiscoveryResults() ?? {}) as DiscoveredHub[];
  }
}

module.exports = NestHubDriver;
