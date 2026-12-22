import type { CastApp, CastConnection } from '../lib/castClient';
import type { DashboardSession } from '../lib/dashboard';
import { DASHCAST_APP_ID } from '../lib/dashboard';
import type { KeeperPorts } from '../lib/keeper';
import { CHECK_INTERVAL_MS, DashboardKeeper } from '../lib/keeper';

const app = (appId: string, sessionId: string, isIdleScreen = false): CastApp => ({ appId, sessionId, transportId: sessionId, isIdleScreen, namespaces: ['n'] });
const backdrop = app('E8C28D3C', 'idle', true);
const spotify = app('CC32E753', 'music');

/** Behaves like a Hub: one app at a time, back to the backdrop when it stops. */
class FakeHub implements CastConnection {
  running: CastApp = backdrop;
  readonly urls: unknown[] = [];
  readonly messages: Record<string, unknown>[] = [];
  open = 0;
  launches = 0;
  survivesLoading = true;

  apps(): Promise<CastApp[]> {
    return Promise.resolve([this.running]);
  }

  launch(appId: string): Promise<CastApp> {
    this.launches += 1;
    this.running = app(appId, `dash-${this.launches}`);
    return Promise.resolve(this.running);
  }

  stop(sessionId: string): Promise<void> {
    if (this.running.sessionId === sessionId) this.running = backdrop;
    return Promise.resolve();
  }

  send(_app: CastApp, _namespace: string, payload: Record<string, unknown>): Promise<void> {
    this.messages.push(payload);
    this.urls.push(payload['url']);
    if (!this.survivesLoading) this.running = backdrop;
    return Promise.resolve();
  }

  close(): void {
    this.open -= 1;
  }
}

function setUp() {
  const hub = new FakeHub();
  const world = {
    hub,
    wanted: true,
    reachable: true,
    url: 'https://page/#1',
    session: null as DashboardSession | null,
    delays: [] as number[],
    shownReachable: [] as boolean[],
    logged: [] as string[],
    errors: [] as string[],
  };
  const ports: KeeperPorts = {
    connect: () => {
      if (!world.reachable) return Promise.reject(new Error('unreachable'));
      hub.open += 1;
      return Promise.resolve(hub);
    },
    address: () => ({ host: 'hub', port: 8009 }),
    isWanted: () => world.wanted,
    castUrl: () => Promise.resolve(world.url),
    loadSession: () => world.session,
    saveSession: (session) => {
      world.session = session;
      return Promise.resolve();
    },
    setReachable: (reachable) => {
      world.shownReachable.push(reachable);
      return Promise.resolve();
    },
    delay: () => Promise.resolve(),
    schedule: (_task, delayMs) => {
      world.delays.push(delayMs);
      return () => undefined;
    },
    log: (message) => world.logged.push(message),
    error: (message) => world.errors.push(message),
  };
  return { world, hub, ports, keeper: new DashboardKeeper(ports) };
}

describe('DashboardKeeper', () => {
  it('casts on an idle Hub, then leaves it alone', async () => {
    const { hub, keeper, world } = setUp();
    await keeper.check();
    await keeper.check();
    expect(hub.launches).toBe(1);
    expect(hub.urls).toEqual([world.url]);
    expect(keeper.isShowing()).toBe(true);
    expect(hub.open).toBe(0);
  });

  it('casts again after another app was used', async () => {
    const { hub, keeper } = setUp();
    await keeper.check();
    hub.running = spotify;
    await keeper.check();
    expect(hub.running).toBe(spotify);
    expect(keeper.isShowing()).toBe(false);
    hub.running = backdrop;
    await keeper.check();
    expect(hub.running.appId).toBe(DASHCAST_APP_ID);
    expect(keeper.isShowing()).toBe(true);
  });

  it('stops its own dashboard when it is no longer wanted', async () => {
    const { hub, keeper, world } = setUp();
    await keeper.check();
    world.wanted = false;
    await keeper.check();
    expect(hub.running).toBe(backdrop);
    expect(world.session).toBeNull();
    expect(keeper.isShowing()).toBe(false);
  });

  it('does not even connect while there is nothing to do', async () => {
    const { keeper, world } = setUp();
    world.wanted = false;
    world.reachable = false;
    await keeper.check();
    expect(world.errors).toEqual([]);
    expect(world.delays).toEqual([CHECK_INTERVAL_MS]);
  });

  it('replaces the dashboard when the URL changes', async () => {
    const { hub, keeper, world } = setUp();
    await keeper.check();
    world.url = 'https://page/#2';
    await keeper.check();
    expect(hub.urls).toEqual(['https://page/#1', 'https://page/#2']);
  });

  it('has DashCast navigate to the page instead of framing it', async () => {
    const { hub, keeper, world } = setUp();
    await keeper.check();
    expect(hub.messages).toEqual([{ url: world.url, force: true, reload: false, reload_time: 0 }]);
  });

  it('counts a session that ends while loading as a failure and casts again', async () => {
    const { hub, keeper, world } = setUp();
    hub.survivesLoading = false;
    await keeper.check();
    expect(keeper.isShowing()).toBe(false);
    expect(world.errors).toHaveLength(1);
    hub.survivesLoading = true;
    await keeper.check();
    expect(hub.launches).toBe(2);
    expect(keeper.isShowing()).toBe(true);
  });

  it('replaces its own dashboard when a cast was cut off halfway', async () => {
    const { hub, keeper, world } = setUp();
    hub.running = app(DASHCAST_APP_ID, 'cut-off');
    world.session = { id: null, loaded: false, urlHash: 'old' };
    await keeper.check();
    expect(hub.running.sessionId).toBe('dash-1');
    expect(keeper.isShowing()).toBe(true);
  });

  it('recognises its dashboard after an app restart', async () => {
    const { hub, keeper, ports } = setUp();
    await keeper.check();
    const restarted = new DashboardKeeper(ports);
    await restarted.check();
    expect(hub.launches).toBe(1);
    expect(restarted.isShowing()).toBe(true);
  });

  it('backs off, logs a streak of failures once, and recovers', async () => {
    const { keeper, world } = setUp();
    world.reachable = false;
    for (let i = 0; i < 7; i++) await keeper.check();
    expect(world.delays).toEqual([90_000, 180_000, 360_000, 720_000, 900_000, 900_000, 900_000]);
    expect(world.errors).toHaveLength(1);
    expect(world.shownReachable).toEqual([false]);

    world.reachable = true;
    await keeper.check();
    expect(world.delays.at(-1)).toBe(CHECK_INTERVAL_MS);
    expect(world.shownReachable).toEqual([false, true]);
    expect(world.logged).toEqual(['Hub weer bereikbaar', 'Dashboard op de Hub gezet'].reverse());
  });

  it('runs once more when a setting changes during a check', async () => {
    const { hub, keeper, world } = setUp();
    const first = keeper.check();
    world.wanted = false;
    await Promise.all([first, keeper.check()]);
    expect(hub.running).toBe(backdrop);
    expect(world.delays).toHaveLength(1);
  });

  it('schedules nothing after it is stopped', async () => {
    const { keeper, world } = setUp();
    const check = keeper.check();
    keeper.stop();
    await check;
    await keeper.check();
    expect(world.delays).toEqual([]);
  });
});
