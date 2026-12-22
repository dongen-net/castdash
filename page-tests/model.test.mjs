import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeDelta,
  formatDegrees,
  formatEuros,
  formatWatts,
  indicatorFor,
  noticeFor,
  parseParams,
  partLabel,
  PendingValue,
  ringSegments,
  stepSetpoint,
} from '../page/model.js';

const homey = 'https://192-168-1-10.homey.homeylocal.com';
const hashFor = (params) => `#${new URLSearchParams(params)}`;

describe('parseParams', () => {
  it('reads the Homey address, Hub and key from the fragment', () => {
    assert.deepEqual(parseParams(hashFor({ homey, hub: 'a&b', key: 'k_-1' })), { homey, hub: 'a&b', key: 'k_-1' });
  });

  it('allows a local test server', () => {
    assert.equal(parseParams(hashFor({ homey: 'http://localhost:8787', hub: 'h', key: 'k' }))?.homey, 'http://localhost:8787');
  });

  it('rejects missing parameters and addresses that are not a Homey on the LAN', () => {
    assert.equal(parseParams(''), null);
    assert.equal(parseParams(hashFor({ homey, hub: 'h' })), null);
    for (const other of ['https://example.com', 'https://homey.homeylocal.com.example.com', 'http://192-168-1-10.homey.homeylocal.com', 'javascript:alert(1)', 'x']) {
      assert.equal(parseParams(hashFor({ homey: other, hub: 'h', key: 'k' })), null, other);
    }
  });
});

describe('stepSetpoint', () => {
  const range = { min: 5, max: 30, step: 0.5 };

  it('moves one step and stays within the range', () => {
    assert.equal(stepSetpoint(20.5, 1, range), 21);
    assert.equal(stepSetpoint(20.5, -1, range), 20);
    assert.equal(stepSetpoint(30, 1, range), 30);
    assert.equal(stepSetpoint(5, -1, range), 5);
  });

  it('leaves no floating point noise', () => {
    assert.equal(stepSetpoint(20.2, 1, { ...range, step: 0.1 }), 20.3);
  });
});

describe('PendingValue', () => {
  it('holds false as a changed value', () => {
    const pending = new PendingValue();
    const version = pending.change(false);
    assert.equal(pending.shown(true), false);
    pending.failed(version);
    assert.equal(pending.shown(true), true);
  });

  it('shows the change until Homey reports it', () => {
    const pending = new PendingValue();
    const version = pending.change(21);
    pending.observe(20, 0);
    assert.equal(pending.shown(20), 21);
    pending.sent(version, 21, 1_000);
    pending.observe(20, 2_000);
    assert.equal(pending.shown(20), 21);
    pending.observe(21, 3_000);
    assert.equal(pending.active, false);
  });

  it('shows what Homey accepted when that differs from the request', () => {
    const pending = new PendingValue();
    pending.sent(pending.change(31), 30, 0);
    assert.equal(pending.shown(20), 30);
  });

  it('falls back to the reported value after a failure or without confirmation', () => {
    const pending = new PendingValue();
    pending.failed(pending.change(21));
    assert.equal(pending.shown(20), 20);
    pending.sent(pending.change(21), 21, 0);
    pending.observe(20, 20_001);
    assert.equal(pending.shown(20), 20);
  });

  it('ignores replies to an older change', () => {
    const pending = new PendingValue();
    const older = pending.change(21);
    pending.change(22);
    pending.sent(older, 21, 0);
    pending.failed(older);
    assert.equal(pending.shown(20), 22);
  });
});

describe('formatting', () => {
  it('uses Dutch notation', () => {
    assert.equal(formatDegrees(20.5), '20,5');
    assert.equal(formatEuros(4.6).replace(/\s/g, ' '), '€ 4,60');
    assert.equal(formatWatts(1769), '1.769 W');
  });

  it('shows a dash for unknown values and keeps zero', () => {
    assert.equal(formatDegrees(null), '–');
    assert.equal(formatEuros(undefined), '–');
    assert.equal(formatWatts(0), '0 W');
  });
});

describe('noticeFor', () => {
  const room = { available: true };
  const costs = { stale: false };

  it('is silent when everything is current', () => {
    assert.equal(noticeFor({ error: null, state: { linked: true, room, costs } }), null);
    assert.equal(noticeFor({ error: null, state: null }), null);
  });

  it('names the most important problem', () => {
    const notice = (state, error = null) => noticeFor({ error, state });
    assert.match(notice({ linked: true, room, costs }, 'lost'), /Geen verbinding/);
    assert.match(notice(null, 'denied'), /sleutel/);
    assert.match(notice({ linked: false, room: null, costs }), /Kies/);
    assert.match(notice({ linked: true, room: null, costs }), /niet te lezen/);
    assert.match(notice({ linked: true, room: { available: false }, costs }), /niet bereikbaar/);
    assert.match(notice({ linked: true, room, costs: null }), /Kostenmonitor/);
    assert.match(notice({ linked: true, room, costs: { stale: true } }), /niet actueel/);
  });
});

describe('indicatorFor', () => {
  const room = { windowOpen: false, on: true, action: { id: 'heat', title: 'Verwarmen' }, ventilation: { id: 'none', title: 'Niets' } };

  it('shows what Voto is doing', () => {
    assert.deepEqual(indicatorFor(room), { kind: 'heat', text: 'Verwarmen' });
    assert.equal(indicatorFor({ ...room, action: { id: 'cool', title: 'x' } }).text, 'Koelen');
    assert.equal(indicatorFor({ ...room, action: { id: 'dehumidify', title: 'x' } }).text, 'Ontvochtigen');
    assert.equal(indicatorFor({ ...room, action: { id: 'idle', title: 'Niets' } }).text, 'In rust');
  });

  it('puts the reason that nothing happens first', () => {
    const advice = { id: 'cool', title: 'Raam open om te koelen' };
    assert.equal(indicatorFor({ ...room, windowOpen: true, on: false, ventilation: advice }).kind, 'window');
    assert.equal(indicatorFor({ ...room, on: false, ventilation: advice }).kind, 'off');
    assert.deepEqual(indicatorFor({ ...room, ventilation: advice }), { kind: 'ventilate', text: 'Raam open om te koelen' });
  });

  it('follows a switch that Homey has not confirmed yet', () => {
    assert.equal(indicatorFor(room, false).kind, 'off');
    assert.equal(indicatorFor({ ...room, on: false }, true).kind, 'heat');
  });

  it('stays away without data and copes with an unknown action', () => {
    assert.equal(indicatorFor(null), null);
    assert.equal(indicatorFor({ windowOpen: false }), null);
    assert.deepEqual(indicatorFor({ ...room, action: { id: 'defrost', title: 'Ontdooien' } }), { kind: 'idle', text: 'Ontdooien' });
  });
});

describe('ringSegments', () => {
  it('divides the ring by cost, one after the other', () => {
    const segments = ringSegments([{ key: 'electricity', eur: 3 }, { key: 'gas', eur: 1 }]);
    assert.deepEqual(segments.map(({ key, start }) => [key, start]), [['electricity', 0], ['gas', 75]]);
    assert.ok(segments[0].length < 75 && segments[0].length > 74);
  });

  it('leaves out parts that are zero, negative or too small to see', () => {
    const parts = [{ key: 'electricity', eur: -2 }, { key: 'gas', eur: 0 }, { key: 'water', eur: 0.001 }, { key: 'fixed', eur: 1 }];
    assert.deepEqual(ringSegments(parts).map(({ key }) => key), ['fixed']);
  });

  it('is empty without costs', () => {
    assert.deepEqual(ringSegments([]), []);
    assert.deepEqual(ringSegments([{ key: 'gas', eur: 0 }]), []);
  });

  it('labels the parts in Dutch', () => {
    assert.equal(partLabel('electricity'), 'Stroom');
    assert.equal(partLabel('heat'), 'heat');
  });
});

describe('describeDelta', () => {
  it('tells below from above last year', () => {
    assert.deepEqual(describeDelta(-32.7), { trend: 'below', text: '▼ 33%', label: 'onder vorig jaar' });
    assert.deepEqual(describeDelta(12.4), { trend: 'above', text: '▲ 12%', label: 'boven vorig jaar' });
    assert.equal(describeDelta(-0.3).trend, 'equal');
  });

  it('is absent without a comparison', () => {
    assert.equal(describeDelta(null), null);
    assert.equal(describeDelta(undefined), null);
  });
});
