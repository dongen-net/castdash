import type { CastApp } from '../lib/castClient';
import type { DashboardSession } from '../lib/dashboard';
import { DASHCAST_APP_ID, decide } from '../lib/dashboard';

const app = (appId: string, sessionId: string, isIdleScreen = false): CastApp => ({ appId, sessionId, transportId: sessionId, isIdleScreen, namespaces: [] });
const backdrop = app('E8C28D3C', 'idle', true);
const spotify = app('CC32E753', 'music');
const dashcast = app(DASHCAST_APP_ID, 'ours');
const loaded: DashboardSession = { id: 'ours', loaded: true, urlHash: 'u1' };
const wanted = { urlHash: 'u1' };

describe('decide', () => {
  describe('when the dashboard is wanted', () => {
    it('casts on a Hub that shows the backdrop', () => {
      expect(decide([backdrop], null, wanted)).toEqual({ action: 'cast', stopFirst: [] });
    });

    it('recognises the backdrop by app id alone', () => {
      expect(decide([app('E8C28D3C', 'idle')], null, wanted)).toEqual({ action: 'cast', stopFirst: [] });
    });

    it('casts on a Hub without any app', () => {
      expect(decide([], null, wanted)).toEqual({ action: 'cast', stopFirst: [] });
    });

    it('stops a leftover session on its idle screen before casting', () => {
      expect(decide([app('OTHER', 'left', true)], null, wanted)).toEqual({ action: 'cast', stopFirst: ['left'] });
    });

    it('leaves another app alone', () => {
      expect(decide([spotify], loaded, wanted)).toEqual({ action: 'none', showing: false });
    });

    it('leaves a DashCast session of someone else alone', () => {
      expect(decide([app(DASHCAST_APP_ID, 'theirs')], loaded, wanted)).toEqual({ action: 'none', showing: false });
      expect(decide([app(DASHCAST_APP_ID, 'theirs')], null, wanted)).toEqual({ action: 'none', showing: false });
    });

    it('does nothing while the dashboard is on the Hub', () => {
      expect(decide([dashcast], loaded, wanted)).toEqual({ action: 'none', showing: true });
    });

    it('casts again when the URL changed, for example after renewing the key', () => {
      expect(decide([dashcast], loaded, { urlHash: 'u2' })).toEqual({ action: 'cast', stopFirst: ['ours'] });
    });

    it('casts again when an earlier launch never confirmed its URL', () => {
      expect(decide([dashcast], { ...loaded, loaded: false }, wanted)).toEqual({ action: 'cast', stopFirst: ['ours'] });
      expect(decide([dashcast], { id: null, loaded: false, urlHash: 'u1' }, wanted)).toEqual({ action: 'cast', stopFirst: ['ours'] });
    });
  });

  describe('when the dashboard is not wanted', () => {
    it('stops its own session', () => {
      expect(decide([dashcast], loaded, null)).toEqual({ action: 'stop', sessionId: 'ours' });
    });

    it('never stops anything else', () => {
      expect(decide([spotify], loaded, null)).toEqual({ action: 'none', showing: false });
      expect(decide([app(DASHCAST_APP_ID, 'theirs')], loaded, null)).toEqual({ action: 'none', showing: false });
      expect(decide([backdrop], null, null)).toEqual({ action: 'none', showing: false });
    });
  });
});
