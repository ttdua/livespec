/** Source of the current instant. Adapters: `systemClock`; fake: `ManualClock`. */
export interface Clock {
  now(): Date;
}
