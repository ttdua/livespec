import type { TimelineService } from "#lib/features/timelines/server/timeline.service.ts";

/** Dev-only counter of the timeline service, installed through `decorateTimelineService`. */
export interface TimelineCounter {
  readonly decorateTimelineService: (service: TimelineService) => TimelineService;
  /** `versions` counts the live version reads, `reads` every other call. */
  calls(): { reads: number; versions: number };
  reset(): void;
}

export function timelineCounter(): TimelineCounter {
  let reads = 0;
  let versions = 0;
  const read =
    <A extends readonly unknown[], R>(call: (...args: A) => R) =>
    (...args: A): R => {
      reads++;
      return call(...args);
    };
  return {
    decorateTimelineService: (service) => ({
      item: read((ref) => service.item(ref)),
      timeline: read((ref) => service.timeline(ref)),
      detail: read((id) => service.detail(id)),
      activity: read((id, before) => service.activity(id, before)),
      activityDetail: read((id, seq) => service.activityDetail(id, seq)),
      inputs: read((id) => service.inputs(id)),
      thread: read((id, cursor) => service.thread(id, cursor)),
      version(ref) {
        versions++;
        return service.version(ref);
      },
    }),
    calls: () => ({ reads, versions }),
    reset() {
      reads = 0;
      versions = 0;
    },
  };
}
