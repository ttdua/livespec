import { expect, test } from "bun:test";
import { ROOT, workspaceManifests } from "./helpers";

const NOTICE = "Required Notice: Copyright 2026 ttdua (https://github.com/ttdua/livespec)";
const BODY_SHA256 = "9eb48619fbc193ab7bb327b090cfcc703000265b83e670f81f231d0b1c43c56e";

test("license is PolyForm Strict 1.0.0 with the required notice", async () => {
  const text = await Bun.file(`${ROOT}/LICENSE.md`).text();
  const [firstLine = "", ...rest] = text.split("\n\n");
  expect(firstLine).toBe(NOTICE);
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(rest.join("\n\n"));
  expect(hasher.digest("hex")).toBe(BODY_SHA256);
});

test("every manifest points to the license", async () => {
  for (const { path, json } of await workspaceManifests()) {
    expect({ path, license: json.license }).toEqual({
      path,
      license: "SEE LICENSE IN LICENSE.md",
    });
  }
});

test("readme names the license", async () => {
  const readme = await Bun.file(`${ROOT}/README.md`).text();
  expect(readme).toContain("PolyForm Strict License 1.0.0");
  expect(readme).toContain("](LICENSE.md)");
});
