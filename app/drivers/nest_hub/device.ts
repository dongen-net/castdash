import Homey from 'homey';
import { connectToCastDevice } from '../../lib/castClient';
import { buildCastUrl, homeyOrigin } from '../../lib/castUrl';
import type { DashboardSession } from '../../lib/dashboard';
import { createHubKey } from '../../lib/hubKey';
import { DashboardKeeper } from '../../lib/keeper';
import { isInWindow, minutesInTimeZone, parseTime } from '../../lib/timeWindow';
import type CastDashApp from '../../app';
import type NestHubDriver from './driver';

const STORE_SESSION = 'session';
const STORE_VOTO_ID = 'votoId';
const STORE_LAST_MODE = 'lastMode';
const SETTING_KEY = 'hub_key';
const SETTING_VOTO_NAME = 'voto_name';
const SETTING_WINDOW_START = 'window_start';
const SETTING_WINDOW_END = 'window_end';
const NO_VOTO = '-';
/** Homey stores a new setting or capability value only after its listener has returned. */
const AFTER_STORED_MS = 1_000;

interface SettingsEvent {
  newSettings: Record<string, unknown>;
}

export default class NestHubDevice extends Homey.Device {
  private keeper!: DashboardKeeper;

  async onInit(): Promise<void> {
    // Created before the first await, because discovery events can arrive while onInit is still running.
    this.keeper = new DashboardKeeper({
      connect: connectToCastDevice,
      // The SDK types `driver` as the base class; this device exists only under NestHubDriver.
      address: () => (this.driver as NestHubDriver).addressOf(this.hubId()),
      isWanted: () => this.getCapabilityValue('onoff') === true && this.isInTimeWindow(),
      castUrl: async () =>
        buildCastUrl({
          version: String((this.homey.manifest as { version: unknown }).version),
          homey: homeyOrigin(await this.homey.cloud.getLocalAddress()),
          hub: this.hubId(),
          key: String(this.hubKey()),
        }),
      loadSession: () => (this.getStoreValue(STORE_SESSION) as DashboardSession | null | undefined) ?? null,
      saveSession: (session) => this.setStoreValue(STORE_SESSION, session),
      setReachable: (reachable) => this.showReachable(reachable),
      delay: (ms) =>
        new Promise((resolve) => {
          this.homey.setTimeout(resolve, ms);
        }),
      schedule: (task, delayMs) => {
        const timer = this.homey.setTimeout(task, delayMs);
        return () => this.homey.clearTimeout(timer);
      },
      log: (message) => this.log(message),
      error: (message, err) => this.error(message, err),
    });

    this.registerCapabilityListener('onoff', () => {
      this.checkSoon(AFTER_STORED_MS);
      return Promise.resolve();
    });

    if (typeof this.hubKey() !== 'string' || this.hubKey() === '') await this.setSettings({ [SETTING_KEY]: createHubKey() });
    if (typeof this.getCapabilityValue('onoff') !== 'boolean') await this.setCapabilityValue('onoff', false);
    this.checkSoon(0);
    await (this.homey.app as CastDashApp).syncModes();
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onSettings({ newSettings }: SettingsEvent): Promise<void> {
    for (const key of [SETTING_WINDOW_START, SETTING_WINDOW_END]) {
      if (parseTime(String(newSettings[key])) === null) throw new Error(this.homey.__('settings.invalid_time'));
    }
    this.checkSoon(AFTER_STORED_MS);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onDiscoveryAvailable(): Promise<void> {
    this.checkSoon(0);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onDiscoveryAddressChanged(): Promise<void> {
    this.checkSoon(0);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onUninit(): Promise<void> {
    this.keeper.stop();
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the SDK expects a promise
  async onDeleted(): Promise<void> {
    this.keeper.stop();
  }

  hubId(): string {
    return String((this.getData() as { id: unknown }).id);
  }

  hubKey(): unknown {
    const key: unknown = this.getSetting(SETTING_KEY);
    return key;
  }

  votoId(): string | null {
    const id: unknown = this.getStoreValue(STORE_VOTO_ID);
    return typeof id === 'string' ? id : null;
  }

  /** The last mode of the linked Voto other than off. */
  lastMode(): string | null {
    const mode: unknown = this.getStoreValue(STORE_LAST_MODE);
    return typeof mode === 'string' ? mode : null;
  }

  async rememberMode(mode: string): Promise<void> {
    if (mode !== this.lastMode()) await this.setStoreValue(STORE_LAST_MODE, mode);
  }

  isDashboardShowing(): boolean {
    return this.keeper.isShowing();
  }

  async setCasting(on: boolean): Promise<void> {
    await this.setCapabilityValue('onoff', on);
    this.checkSoon(0);
  }

  async linkVoto(voto: { id: string; name: string } | null): Promise<void> {
    // The remembered mode belongs to the Voto it was read from.
    if (voto?.id !== this.votoId()) await this.setStoreValue(STORE_LAST_MODE, null);
    await this.setStoreValue(STORE_VOTO_ID, voto?.id ?? null);
    await this.setSettings({ [SETTING_VOTO_NAME]: voto?.name ?? NO_VOTO });
  }

  /** The dashboard on the Hub still has the old key; the changed URL makes the next check cast it again. */
  async renewKey(): Promise<void> {
    await this.setSettings({ [SETTING_KEY]: createHubKey() });
    this.checkSoon(0);
  }

  private isInTimeWindow(): boolean {
    const start = parseTime(String(this.getSetting(SETTING_WINDOW_START)));
    const end = parseTime(String(this.getSetting(SETTING_WINDOW_END)));
    if (start === null || end === null) return false;
    return isInWindow(minutesInTimeZone(new Date(), this.homey.clock.getTimezone()), start, end);
  }

  private checkSoon(delayMs: number): void {
    this.homey.setTimeout(() => {
      this.keeper.check().catch((err: unknown) => this.error('Controle van de Hub mislukt', err));
    }, delayMs);
  }

  /** A warning instead of setUnavailable, which would block switching the dashboard off while the Hub is away. */
  private async showReachable(reachable: boolean): Promise<void> {
    if (reachable) await this.unsetWarning();
    else await this.setWarning(this.homey.__('device.unreachable'));
  }
}

module.exports = NestHubDevice;
