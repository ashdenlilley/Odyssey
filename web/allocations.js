// Power switch telemetry and allocation estimates have different sources.
// A Windows acknowledgement is evidence of delivery, never of in-game state.
import { slug } from './data.js';

export const pipGroups = { weapons: 'Weapons', engines: 'Thrusters', shields: 'Shields' };
export const pipMoves = { up: 'Increase', down: 'Decrease', max: 'Maximum', min: 'Minimum' };
export const groups = Object.keys(pipGroups);
export const maxPips = 32;
const maxShips = 512;
export function pipAction(name) {
  const [group, move, ...rest] = name.split('_');
  return (
    name === 'power_reset' ||
    (!rest.length && Object.hasOwn(pipGroups, group) && Object.hasOwn(pipMoves, move))
  );
}

function shipKey(v) {
  const code = v?.class_name?.trim();
  const key = code ? 'class_' + code.toLowerCase() : 'name_' + slug(v?.name);
  return /^(class|name)_[a-z0-9_-]{1,96}$/.test(key) ? key : '';
}

function valid({ min, max, current }) {
  return (
    Number.isInteger(min) &&
    Number.isInteger(max) &&
    min >= 0 &&
    min < max &&
    max <= maxPips &&
    (current === null || (Number.isInteger(current) && current >= min && current <= max))
  );
}
export function allocationProfiles(raw) {
  const saved = Object.create(null);
  for (const [ship, rows] of Object.entries(raw || {}).slice(-maxShips)) {
    if (!/^(class|name)_[a-z0-9_-]{1,96}$/.test(ship)) continue;
    const profile = {};
    for (const id of groups) {
      if (rows?.[id] && valid(rows[id])) {
        const { min, max, current } = rows[id];
        profile[id] = { min, max, current };
      }
    }
    if (Object.keys(profile).length) saved[ship] = profile;
  }
  return saved;
}

// Optional normalised input for a future telemetry adapter. The current 5.0
// schema has no such readings. In particular, never consume demo frame.pips.
function reading(v, id) {
  const value = v?.power_allocations?.[id];
  if (!value || !Number.isInteger(value.current)) return;
  const row = { min: value.min ?? 0, current: value.current, max: value.max };
  return valid(row) ? row : undefined;
}
export function switchState(v, id) {
  return v?.power?.[id === 'shields' ? 'shield_generators' : id];
}
export class PipTracker {
  serial = 0;
  tracked = false;
  observe(s) {
    const v = !s.demo && s.connected && s.station === 'ship' && s.frame.vehicle?.state;
    const ship = v ? shipKey(v) : '';
    const available = ship ? groups.filter((id) => typeof switchState(v, id) === 'boolean') : [];
    const context = JSON.stringify([
      ship,
      s.session,
      s.powerEpoch,
      s.frame.actor?.state?.seat_name,
      available,
    ]);
    const changed = context !== this.context;
    if (changed) {
      this.invalidate();
      this.context = context;
      this.ship = ship;
      this.available = available;
    }
    this.book = s.options.allocations;
    this.vehicle = v;
    this.enabled = !!(s.windows && available.length);
    this.configured = this.enabled && s.keys.some(pipAction);
    this.showBanks =
      this.enabled && (this.configured || this.available.some((id) => this.row(id).source !== 'unknown'));
    return changed;
  }
  invalidate() {
    this.context = undefined;
    this.tracked = false;
    this.finish();
  }
  finish() {
    clearTimeout(this.timer);
    this.pending = null;
  }
  get saved() {
    return this.book[this.ship] || {};
  }
  row(id) {
    const live = reading(this.vehicle, id);
    if (live) return { ...live, source: 'live' };
    const saved = this.saved[id];
    return { ...saved, source: saved?.current == null ? 'unknown' : 'estimate' };
  }
  get label() {
    if (this.pending) return 'Sending';
    if (!this.configured) return 'Keys off';
    const sources = this.available.map((id) => this.row(id).source);
    if (sources.every((k) => k === 'live')) return 'Live';
    if (sources.includes('unknown')) return 'Sync needed';
    return this.tracked ? 'Estimated' : 'Saved estimate';
  }
  draft() {
    return Object.fromEntries(
      this.available.map((id) => {
        const row = this.row(id);
        return [id, { min: row.min ?? 0, current: row.current ?? null, max: row.max ?? 5 }];
      }),
    );
  }
  store(profile) {
    delete this.book[this.ship];
    if (!Object.keys(profile).length) return;
    this.book[this.ship] = profile;
    const ids = Object.keys(this.book);
    if (ids.length > maxShips) delete this.book[ids[0]];
  }
  sync(draft) {
    if (!this.enabled || this.pending) return false;
    const next = { ...this.saved };
    for (const id of this.available) {
      const row = reading(this.vehicle, id) ?? draft[id];
      if (!row || !valid(row) || row.current == null) return false;
      next[id] = { ...row };
    }
    this.store(next);
    this.tracked = true;
    return true;
  }
  start(s, name, timeout) {
    if (
      !this.enabled ||
      !pipAction(name) ||
      !s.keys.includes(name) ||
      this.pending ||
      this.vehicle.power?.powerplants === false
    )
      return;
    const [id] = name.split('_');
    if (name !== 'power_reset' && (!this.available.includes(id) || !switchState(this.vehicle, id))) return;
    const powerId = (this.serial = (this.serial % 0xffffffff) + 1);
    this.pending = { name, session: s.session, powerId };
    this.timer = setTimeout(() => {
      this.finish();
      this.tracked = false;
      timeout();
    }, 2500);
    return { ...this.pending, keyboard: true, powerEpoch: s.powerEpoch };
  }
  result(data) {
    const p = this.pending;
    if (!p || p.powerId !== data.powerId || p.session !== data.session || p.name !== data.name) return;
    this.finish();
    if (data.ok !== true) return { message: data.error || 'Power shortcut failed' };
    const next = { ...this.saved };
    if (p.name === 'power_reset') {
      // F8 resets the ship to an unknown, loadout-dependent distribution.
      // Keep the measured limits but discard the old estimate.
      for (const [key, row] of Object.entries(next)) next[key] = { ...row, current: null };
      this.store(next);
      this.tracked = false;
      return { changed: true, message: 'Reset sent · Sync with the ship MFD' };
    }
    const [id, move] = p.name.split('_');
    if (reading(this.vehicle, id)) return {};
    const row = next[id];
    if (!row || (row.current == null && ['up', 'down'].includes(move)))
      return { message: 'Shortcut sent · Sync to display counts' };
    const { min, max, current } = row;
    const target = { min, max, up: current + 1, down: current - 1 }[move];
    next[id] = { min, max, current: Math.min(max, Math.max(min, target)) };
    this.store(next);
    return { changed: true };
  }
}
