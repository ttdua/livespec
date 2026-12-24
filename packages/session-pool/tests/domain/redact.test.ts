import { describe, expect, test } from "bun:test";
import { redactPath, redactSecrets, secretForms } from "../../src/domain/redact.ts";

describe("redactSecrets", () => {
  test("the longer of two overlapping secrets wins", () => {
    const secrets = ["s3cret-value", "Bearer s3cret-value"];
    expect(redactSecrets("Bearer s3cret-value, s3cret-value", secrets)).toBe(
      "[redacted], [redacted]",
    );
  });

  test("partly overlapping secrets leave no part of either", () => {
    expect(redactSecrets("<abcdefghijkl>", ["abcdefgh", "efghijkl"])).toBe("<[redacted]>");
  });

  test("overlapping occurrences of one secret go whole", () => {
    expect(redactSecrets("abababababX", ["abababab"])).toBe("[redacted]X");
  });

  test("an empty secret is found nowhere", () => {
    expect(redactSecrets("abc", [""])).toBe("abc");
    expect(redactPath("a/b", ["/w"], [""])).toBe("a/b");
  });

  test("secrets that only touch are replaced one by one", () => {
    expect(redactSecrets("abcdefghijklmnop", ["abcdefgh", "ijklmnop"])).toBe(
      "[redacted][redacted]",
    );
  });
});

describe("secretForms", () => {
  test("a secret inside one form of the working directory is known in every form", () => {
    expect(secretForms(["/link/k.pem", "token-value", "/linked/x"], ["/link", "/real/"])).toEqual([
      "/link/k.pem",
      "/real/k.pem",
      "token-value",
      "/linked/x",
    ]);
  });
});

describe("secrets and the forms of the working directory", () => {
  const cwds = ["/private/w", "/w"];
  const redacted = (text: string, ...secrets: string[]) =>
    redactSecrets(text, secretForms(secrets, cwds));

  test("a value shorter than 8 characters is left alone", () => {
    expect(redacted("true 1234567 12345678", "true", "", "1234567", "12345678")).toBe(
      "true 1234567 [redacted]",
    );
    expect(redacted("/w/a /private/w/a", "/w/a")).toBe("/w/a /private/w/a");
  });

  test("a form shorter than 8 characters goes with its secret", () => {
    expect(redacted("cat /private/w/a /w/a", "/private/w/a")).toBe("cat [redacted] [redacted]");
  });

  test("a secret equal to the working directory is known in every form", () => {
    expect(redacted("cd /private/w && ls /w/src", "/private/w")).toBe(
      "cd [redacted] && ls [redacted]/src",
    );
    expect(secretForms(["/private/w/"], cwds)).toEqual(["/private/w/", "/w/"]);
  });

  test("a short form is matched up to the end of its name", () => {
    const secret = "/private/w/a";
    for (const other of ["/w/api.ts", "/w/a.ts", "/w/a-b", "/w/a_b", "/w/a\u00e9"]) {
      expect(redacted(other, secret)).toBe(other);
    }
    for (const [text, clean] of [
      ["'/w/a': no such file", "'[redacted]': no such file"],
      ["/w/a/key and /w/a.", "[redacted]/key and [redacted]."],
      ["file:///w/a:3", "file://[redacted]:3"],
      ["P=/w/a,/w/api", "P=[redacted],/w/api"],
      ["http://localhost:3000/w/a", "http://localhost:3000[redacted]"],
      ["\u001b[32m/w/a\u001b[0m", "\u001b[32m[redacted]\u001b[0m"],
      ["-I/w/a", "-I[redacted]"],
      [String.raw`x\n/w/a`, String.raw`x\n[redacted]`],
    ] as const) {
      expect(redacted(text, secret)).toBe(clean);
    }
  });

  test("a short form of the working directory leaves other folders readable", () => {
    expect(redacted("src/widgets /web /w /w/src", "/private/w")).toBe(
      "src/widgets /web [redacted] [redacted]/src",
    );
    expect(redactPath("src/widgets/a.ts", cwds, secretForms(["/private/w"], cwds))).toBe(
      "src/widgets/a.ts",
    );
  });

  test("the root is no form: it would hide every path", () => {
    const forms = secretForms(["/private/w", "/private/w/"], ["/private/w", "/"]);
    expect(forms).toContain("/private/w");
    expect(forms).not.toContain("/");
    expect(forms).not.toContain("");
  });
});

describe("redactPath", () => {
  test("a secret inside cwd is matched without cwd up to a path boundary", () => {
    const secrets = ["/long/cwd/a", "/long/cwd/keys/"];
    const paths = ["apps/x.ts", "a", "a/x.ts", "keys/a.ts"];
    expect(paths.map((path) => redactPath(path, ["/long/cwd"], secrets))).toEqual([
      "apps/x.ts",
      "[redacted]",
      "[redacted]/x.ts",
      "[redacted]a.ts",
    ]);
  });
});
