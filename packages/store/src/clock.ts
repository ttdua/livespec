/** Source of the current time; inject it so tests control time. */
export interface Clock {
  now(): Date;
}
