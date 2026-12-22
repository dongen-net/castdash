import { ApiError } from './apiError';
import { numberOrNull } from './json';

export const VOTO_APP_URI = 'homey:app:net.dongen.voto';
export const MODE_OFF = 'off';
const DEFAULT_STEP = 0.5;

interface EnumValue {
  id: string;
  title?: string;
}

export interface ApiCapability {
  value: unknown;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  values?: EnumValue[] | null;
}

export interface ApiDevice {
  id: string;
  name: string;
  zone: string;
  available: boolean;
  ownerUri?: string | null;
  driverUri?: string | null;
  capabilitiesObj?: Record<string, ApiCapability | undefined> | null;
}

interface Choice {
  id: string;
  title: string;
}

export interface RoomState {
  name: string;
  available: boolean;
  temperature: number | null;
  setpoint: { value: number | null; min: number; max: number; step: number } | null;
  on: boolean | null;
  windowOpen: boolean;
  comfort: Choice | null;
  /** What Voto wants for the room right now: idle, heat, cool or dehumidify. */
  action: Choice | null;
  ventilation: Choice | null;
}

export function isVotoDevice(device: ApiDevice): boolean {
  return device.ownerUri === VOTO_APP_URI || device.driverUri === VOTO_APP_URI;
}

const options = (capability: ApiCapability | undefined): Choice[] =>
  (capability?.values ?? []).map(({ id, title }) => ({ id, title: title ?? id }));
const currentChoice = (capability: ApiCapability | undefined): Choice | null =>
  options(capability).find(({ id }) => id === capability?.value) ?? null;

function setpointRange(device: ApiDevice): { value: number | null; min: number; max: number; step: number } | null {
  const capability = device.capabilitiesObj?.['target_temperature'];
  const min = numberOrNull(capability?.min);
  const max = numberOrNull(capability?.max);
  if (!capability || min === null || max === null) return null;
  const step = numberOrNull(capability.step);
  return { value: numberOrNull(capability.value), min, max, step: step !== null && step > 0 ? step : DEFAULT_STEP };
}

export function modeOf(device: ApiDevice): string | null {
  const mode = device.capabilitiesObj?.['thermostat_mode']?.value;
  return typeof mode === 'string' ? mode : null;
}

function isOn(device: ApiDevice): boolean | null {
  const mode = modeOf(device);
  return mode === null ? null : mode !== MODE_OFF;
}

export function modeOptions(device: ApiDevice): string[] {
  return options(device.capabilitiesObj?.['thermostat_mode']).map(({ id }) => id);
}

export function toRoomState(device: ApiDevice, zoneName: string): RoomState {
  const capabilities = device.capabilitiesObj ?? {};
  return {
    name: zoneName,
    available: device.available,
    temperature: numberOrNull(capabilities['measure_temperature']?.value),
    setpoint: setpointRange(device),
    on: isOn(device),
    windowOpen: capabilities['context_window']?.value === true,
    comfort: currentChoice(capabilities['comfort_state']),
    action: currentChoice(capabilities['climate_action']),
    ventilation: currentChoice(capabilities['ventilation_advice']),
  };
}

/** Rounds to the capability's step and keeps the result within its range. */
export function limitSetpoint(device: ApiDevice, value: unknown): number {
  const requested = numberOrNull(value);
  if (requested === null) throw new ApiError(400, 'value moet een getal zijn');
  const range = setpointRange(device);
  if (!range) throw new ApiError(409, 'Het gekoppelde apparaat heeft geen instelbare temperatuur');
  const { min, max, step } = range;
  const stepped = min + Math.round((requested - min) / step) * step;
  // Multiples of a step like 0.1 pick up floating point noise.
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(3));
}
