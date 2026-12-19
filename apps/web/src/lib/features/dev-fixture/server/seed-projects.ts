import type { ProjectService } from "@livespec/projects";
import type { ModelRef } from "@livespec/contracts";

type Input = {
  count?: number | undefined;
  repositories?: readonly { name: string; connection: string }[] | undefined;
};

/**
 * Stores projects without cloning them: `count` projects `acme/bulk-<n>` (for list-size checks)
 * and the named `repositories` on github.com with their connection reference. A project that
 * already exists is left as it is.
 */
export async function seedProjectsOn(
  projects: Pick<ProjectService, "add">,
  { count, repositories }: Input,
  orchestratorModel: ModelRef,
): Promise<void> {
  const wanted = [
    ...Array.from({ length: count ?? 0 }, (_, n) => ({
      owner: "acme",
      name: `bulk-${n + 1}`,
      connection: "conn-1",
    })),
    ...(repositories ?? []).map((r) => {
      const [owner = "", name = ""] = r.name.split("/");
      return { owner, name, connection: r.connection };
    }),
  ];
  for (const { owner, name, connection } of wanted) {
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner, name },
      integrationBranch: "main",
      connection,
      orchestratorModel: orchestratorModel,
    });
    if (!added.ok && added.error.code !== "project-exists") throw new Error(added.error.message);
  }
}
