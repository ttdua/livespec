import type { AgentProfile, ProfileName, SkillDelivery } from "./profiles.ts";

/** An agent runtime livespec can launch by default, with the skill delivery resolved. */
export type KnownRuntime = {
  readonly profile: ProfileName;
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly skillDelivery: SkillDelivery;
};

/** The launchable profiles as runtimes, in the given order; profiles without `launch` are skipped. */
export function runtimesFrom(profiles: readonly AgentProfile[]): readonly KnownRuntime[] {
  return profiles.flatMap((p) => {
    if (p.launch === undefined) return [];
    return [
      {
        profile: p.name,
        label: p.launch.label,
        command: p.launch.command,
        args: p.launch.args,
        skillDelivery: p.skillDelivery ?? "flag",
      },
    ];
  });
}
