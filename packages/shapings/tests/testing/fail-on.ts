import type { KyselyPlugin, PluginTransformQueryArgs, RootOperationNode } from "kysely";

/** Throws on an insert or update of `table`: the unit fails after its earlier writes. */
export const failOn = (table: string): KyselyPlugin => ({
  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    const node = args.node;
    if (
      (node.kind === "InsertQueryNode" || node.kind === "UpdateQueryNode") &&
      JSON.stringify(node).includes(`"${table}"`)
    ) {
      throw new Error(`injected failure on ${table}`);
    }
    return node;
  },
  transformResult: async (args) => args.result,
});
