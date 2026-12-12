/**
 * oxlint JS plugin for `bun:test`. oxlint's `jest/valid-expect` only recognises
 * `jest`/`vitest` imports, and `await-thenable` cannot judge `.rejects`/`.resolves`
 * because bun-types declare their matchers as returning `void`.
 */

type Node = { readonly type: string; readonly parent?: Node } & Readonly<Record<string, unknown>>;
type Context = { report(descriptor: { node: Node; message: string }): void };

const ASYNC_MODIFIERS: ReadonlySet<string> = new Set(["rejects", "resolves"]);
/** Parents through which a pending assertion is still handled by the enclosing expression. */
const HANDLED_BY: ReadonlySet<string> = new Set([
  "AwaitExpression",
  "ReturnStatement",
  "ArrowFunctionExpression",
  "VariableDeclarator",
  "AssignmentExpression",
  "ArrayExpression",
  "CallExpression",
]);

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value;

const child = (node: Node, key: string): Node | undefined => {
  const value = node[key];
  return isNode(value) ? value : undefined;
};

const propertyName = (member: Node): string | undefined => {
  const property = child(member, "property");
  return property?.type === "Identifier" && typeof property["name"] === "string"
    ? property["name"]
    : undefined;
};

/** True when `call` is `expect(…)…(.rejects|.resolves)….matcher(…)`. */
function isAsyncAssertion(call: Node): boolean {
  let current = child(call, "callee");
  let modified = false;
  while (current?.type === "MemberExpression") {
    const name = propertyName(current);
    if (name !== undefined && ASYNC_MODIFIERS.has(name)) modified = true;
    current = child(current, "object");
    if (current?.type === "CallExpression") {
      const callee = child(current, "callee");
      if (callee?.type === "Identifier" && callee["name"] === "expect") return modified;
      current = callee;
    }
  }
  return false;
}

/** The outermost expression of the matcher call chain that `call` ends. */
function chainTop(call: Node): Node {
  let node = call;
  while (node.parent?.type === "ChainExpression") node = node.parent;
  return node;
}

const awaitAsyncExpect = {
  create(context: Context) {
    return {
      CallExpression(node: Node) {
        if (!isAsyncAssertion(node)) return;
        const top = chainTop(node);
        const parent = top.parent;
        if (parent !== undefined && HANDLED_BY.has(parent.type)) return;
        context.report({
          node,
          message:
            "Async assertion (.rejects/.resolves) must be awaited or returned; otherwise its failure is lost.",
        });
      },
    };
  },
};

export default {
  meta: { name: "bun-test" },
  rules: { "await-async-expect": awaitAsyncExpect },
};
