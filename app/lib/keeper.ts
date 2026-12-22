import type { CastAddress, CastConnection } from './castClient';
import { hashUrl } from './castUrl';
import type { DashboardSession } from './dashboard';
import { DASHCAST_APP_ID, DASHCAST_NAMESPACE, decide } from './dashboard';

export const CHECK_INTERVAL_MS = 45_000;
/** DashCast navigates to the page one second after the message; after this the page has started its own receiver. */
const SETTLE_MS = 8_000;
const MAX_BACKOFF_MS = 15 * 60_000;
/** One missed check is common when the Hub is busy; only a run of failures is worth showing. */
const FAILURES_BEFORE_UNREACHABLE = 3;

export interface KeeperPorts {
  connect(address: CastAddress): Promise<CastConnection>;
  address(): CastAddress | null;
  /** Whether the dashboard should be on the Hub right now: switched on and within the time window. */
  isWanted(): boolean;
  castUrl(): Promise<string>;
  loadSession(): DashboardSession | null;
  saveSession(session: DashboardSession | null): Promise<void>;
  setReachable(reachable: boolean): Promise<void>;
  delay(ms: number): Promise<void>;
  schedule(task: () => void, delayMs: number): () => void;
  log(message: string): void;
  error(message: string, err: unknown): void;
}

/** Keeps the dashboard on one Hub: checks periodically and casts again once the Hub is idle. */
export class DashboardKeeper {
  private showing = false;
  private failures = 0;
  private stopped = false;
  private running: Promise<void> | null = null;
  private rerun = false;
  private cancelTimer: (() => void) | null = null;

  constructor(private readonly ports: KeeperPorts) {}

  isShowing(): boolean {
    return this.showing;
  }

  /** Checks right away. A call during a check queues one more, so a changed setting is never missed. */
  check(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.cancelTimer?.();
    this.running = this.run().finally(() => {
      this.running = null;
      this.scheduleNext();
    });
    return this.running;
  }

  stop(): void {
    this.stopped = true;
    this.cancelTimer?.();
  }

  private scheduleNext(): void {
    if (this.stopped) return;
    const delayMs = Math.min(CHECK_INTERVAL_MS * 2 ** this.failures, MAX_BACKOFF_MS);
    this.cancelTimer = this.ports.schedule(() => {
      this.check().catch((err: unknown) => this.ports.error('Controle van de Hub mislukt', err));
    }, delayMs);
  }

  private async run(): Promise<void> {
    do {
      try {
        await this.checkOnce();
        await this.recordSuccess();
      } catch (err) {
        await this.recordFailure(err);
      }
    } while (this.takeRerun() && !this.stopped);
  }

  private takeRerun(): boolean {
    const { rerun } = this;
    this.rerun = false;
    return rerun;
  }

  private async recordSuccess(): Promise<void> {
    if (this.failures > 0) this.ports.log('Hub weer bereikbaar');
    this.failures = 0;
    await this.ports.setReachable(true);
  }

  private async recordFailure(err: unknown): Promise<void> {
    this.showing = false;
    this.failures += 1;
    if (this.failures === 1) this.ports.error('Controle van de Hub mislukt; volgende pogingen met oplopende tussentijd', err);
    if (this.failures === FAILURES_BEFORE_UNREACHABLE) await this.ports.setReachable(false);
  }

  private async checkOnce(): Promise<void> {
    const wanted = this.ports.isWanted();
    const session = this.ports.loadSession();
    if (!wanted && session === null) {
      this.showing = false;
      return;
    }
    const address = this.ports.address();
    if (!address) throw new Error('De Hub is nog niet gevonden op het netwerk');

    const url = wanted ? await this.ports.castUrl() : null;
    const connection = await this.ports.connect(address);
    try {
      const decision = decide(await connection.apps(), session, url === null ? null : { urlHash: hashUrl(url) });
      switch (decision.action) {
        case 'none':
          this.showing = decision.showing;
          if (!decision.showing && session !== null) await this.ports.saveSession(null);
          break;
        case 'stop':
          await connection.stop(decision.sessionId);
          await this.ports.saveSession(null);
          this.showing = false;
          this.ports.log('Dashboard gestopt');
          break;
        case 'cast':
          for (const sessionId of decision.stopFirst) await connection.stop(sessionId);
          if (url !== null) await this.cast(connection, url);
          break;
      }
    } finally {
      connection.close();
    }
  }

  private async cast(connection: CastConnection, url: string): Promise<void> {
    const urlHash = hashUrl(url);
    await this.ports.saveSession({ id: null, loaded: false, urlHash });
    const app = await connection.launch(DASHCAST_APP_ID, DASHCAST_NAMESPACE);
    await this.ports.saveSession({ id: app.sessionId, loaded: false, urlHash });
    // force makes DashCast leave for the page instead of framing it, so the page itself is the receiver (ADR 0002).
    await connection.send(app, DASHCAST_NAMESPACE, { url, force: true, reload: false, reload_time: 0 });
    await this.ports.delay(SETTLE_MS);
    if (!(await connection.apps()).some(({ sessionId }) => sessionId === app.sessionId)) {
      throw new Error('Het dashboard verdween direct na het casten');
    }
    await this.ports.saveSession({ id: app.sessionId, loaded: true, urlHash });
    this.showing = true;
    this.ports.log('Dashboard op de Hub gezet');
  }
}
