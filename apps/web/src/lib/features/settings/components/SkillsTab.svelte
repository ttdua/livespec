<script lang="ts">
  import { formatTime } from "../domain/format.ts";
  import { useSkillLibrary } from "../hooks/use-skill-library.svelte.ts";
  import SkillImportForm from "./SkillImportForm.svelte";
  import SkillVersions from "./SkillVersions.svelte";
  import SourceUpdateForm from "./SourceUpdateForm.svelte";

  const skills = useSkillLibrary();
  const library = $derived(await skills.library);
</script>

<section class="flex flex-col gap-3" aria-labelledby="sources-title">
  <h2 id="sources-title" class="text-lg font-medium">Sources</h2>
  <table class="w-full text-left text-sm">
    <thead>
      <tr><th>Kind</th><th>Location</th><th>Ref</th><th>Revision</th><th>Fetched</th><th></th></tr>
    </thead>
    <tbody>
      {#each library.sources as source (source.id)}
        <tr>
          <td>{source.spec.kind}</td>
          <td>{source.spec.kind === "git" ? source.spec.url : source.spec.path}</td>
          <td>{source.spec.kind === "git" ? source.spec.ref : ""}</td>
          <td>{source.revision.slice(0, 12)}</td>
          <td>{formatTime(source.fetchedAt)}</td>
          <td><SourceUpdateForm form={skills.update(source.id)} id={source.id} /></td>
        </tr>
      {:else}
        <tr><td colspan="6" class="text-muted-foreground">No sources yet.</td></tr>
      {/each}
    </tbody>
  </table>
  <SkillImportForm form={skills.importForm} />
</section>

<section class="flex flex-col gap-3" aria-labelledby="skills-title">
  <h2 id="skills-title" class="text-lg font-medium">Skills</h2>
  <table class="w-full text-left text-sm">
    <thead>
      <tr><th>Name</th><th>Description</th><th>Latest version</th><th></th></tr>
    </thead>
    <tbody>
      {#each library.skills as skill (skill.name)}
        <tr>
          <td>{skill.name}</td>
          <td>{skill.description}</td>
          <td>{skill.latestVersion}{skill.orphaned ? " (orphaned)" : ""}</td>
          <td><SkillVersions versions={skill.versions} name={skill.name} /></td>
        </tr>
      {:else}
        <tr><td colspan="4" class="text-muted-foreground">No skills yet.</td></tr>
      {/each}
    </tbody>
  </table>
</section>
