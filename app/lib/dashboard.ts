import type { CastApp } from './castClient';

export const DASHCAST_APP_ID = '84912283';
export const DASHCAST_NAMESPACE = 'urn:x-cast:com.madmod.dashcast';
const BACKDROP_APP_ID = 'E8C28D3C';

/**
 * The dashboard session this app started. `id` is null and `loaded` false between the launch request and the
 * check that the session survived loading the page, so a launch that was cut off is recognised as ours instead of as someone else's DashCast.
 */
export interface DashboardSession {
  id: string | null;
  loaded: boolean;
  urlHash: string;
}

export type Decision =
  | { action: 'none'; showing: boolean }
  | { action: 'stop'; sessionId: string }
  | { action: 'cast'; stopFirst: string[] };

function isBackdrop(app: CastApp): boolean {
  return app.appId === BACKDROP_APP_ID;
}

export function isIdle(app: CastApp): boolean {
  return isBackdrop(app) || app.isIdleScreen;
}

export function isOwnDashboard(app: CastApp, session: DashboardSession | null): boolean {
  if (app.appId !== DASHCAST_APP_ID || session === null) return false;
  return session.id === null || session.id === app.sessionId;
}

export function decide(apps: CastApp[], session: DashboardSession | null, wanted: { urlHash: string } | null): Decision {
  const own = apps.find((app) => isOwnDashboard(app, session));
  if (wanted === null) return own ? { action: 'stop', sessionId: own.sessionId } : { action: 'none', showing: false };

  if (own && session?.loaded === true && session.urlHash === wanted.urlHash) return { action: 'none', showing: true };
  if (apps.some((app) => app !== own && !isIdle(app))) return { action: 'none', showing: false };
  return { action: 'cast', stopFirst: apps.filter((app) => !isBackdrop(app)).map((app) => app.sessionId) };
}
