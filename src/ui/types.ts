export type ViewMode = 'combined' | 'needle' | 'strobe';

/** High-frequency state shared with the canvas visuals without React renders. */
export interface LivePitch {
  active: boolean;
  cents: number;
  locked: boolean;
  inTune: boolean;
  lockProgress: number;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export type PwaState = 'online' | 'ready' | 'offline';

export type StrobeHint = 'idle' | 'flat' | 'sharp' | 'tuned' | 'locked';
