// The 5.0 SDK reports compass degrees and a fuel fraction. Never infer
// missing readings from the drive's unrelated spool/calibration ratios.
export function compass(degrees) {
  if (!Number.isFinite(degrees)) return null;
  // Wrap after rounding so 359.99 and 360 both read 000.0.
  const tenths = ((Math.round(degrees * 10) % 3600) + 3600) % 3600;
  return (tenths / 10).toFixed(1).padStart(5, '0');
}
export function fuelPercent(level) {
  if (!Number.isFinite(level) || level < 0 || level > 1) return null;
  if (level === 0 || level === 1) return level ? '100%' : '0%';
  const tenths = Math.round(level * 1000);
  if (tenths === 0) return '<0.1%';
  if (tenths === 1000) return '>99.9%';
  return (tenths / 10).toFixed(1) + '%';
}

export function universeClock(frame) {
  const ms = frame.game?.debug?.universe_time_unix_ms;
  if (!Number.isFinite(ms) || ms <= 0 || ms > 8.64e15) return null;
  return new Date(ms).toISOString().slice(11, 19) + ' UTC';
}
export function intensity(value) {
  return Number.isFinite(value) ? Math.round(100 * value) + '%' : null;
}
