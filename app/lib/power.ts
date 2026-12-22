import { ApiError } from './apiError';
import type { ApiDevice } from './room';
import { MODE_OFF, modeOf, modeOptions } from './room';

/** What switching on means for a Voto that has never been seen in another mode than off. */
const DEFAULT_MODE = 'auto';

/** The mode to return to later, or null when this value says nothing about that. */
export function modeToRemember(mode: unknown): string | null {
  return typeof mode === 'string' && mode !== '' && mode !== MODE_OFF ? mode : null;
}

export function modeForPower(device: ApiDevice, on: unknown, remembered: string | null): string {
  if (typeof on !== 'boolean') throw new ApiError(400, 'on moet true of false zijn');
  const known = modeOptions(device);
  // Already on: a repeated request must not change what the thermostat is doing.
  const candidates = on ? [modeToRemember(modeOf(device)), remembered, DEFAULT_MODE] : [MODE_OFF];
  const mode = candidates.find((candidate) => candidate !== null && known.includes(candidate));
  if (mode === undefined || mode === null) throw new ApiError(409, 'Het gekoppelde apparaat kan niet aan of uit');
  return mode;
}
