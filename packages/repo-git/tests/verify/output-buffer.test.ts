import { describe, expect, test } from "bun:test";
import { OutputBuffer } from "../../src/verify/output-buffer.ts";

const encode = (text: string) => new TextEncoder().encode(text);

describe("OutputBuffer", () => {
  test("secret split across chunks", () => {
    const buffer = new OutputBuffer(["tok-123"]);
    buffer.append(encode("tok-"));
    buffer.append(encode("123\n"));
    expect(buffer.tail()).toBe("[redacted]\n");
  });

  test("burst output keeps a bounded tail", () => {
    const secret = "tok-123";
    const buffer = new OutputBuffer([secret]);
    const chunk = new Uint8Array(65536).fill(120);
    for (let i = 0; i < 16; i++) buffer.append(chunk);
    expect(buffer.retainedBytes).toBeLessThanOrEqual(8192 + 2 * secret.length);
    expect(new TextEncoder().encode(buffer.tail()).length).toBeLessThanOrEqual(8192);
  });
});

describe("OutputBuffer trim cut", () => {
  const secret = "QWERTYUIOPASDFGHJKLZXCVBNMQWERTYUIOPASDF";
  const fragments = (text: string) =>
    Array.from({ length: text.length - 3 }, (_, i) => text.slice(i, i + 4));

  test("a secret straddling the trim cut never appears, even partially", () => {
    for (let shift = 0; shift < secret.length; shift++) {
      const buffer = new OutputBuffer([secret], 64);
      buffer.append(encode("a".repeat(shift) + secret.repeat(10)));
      const tail = buffer.tail();
      for (const piece of fragments(secret)) expect(tail).not.toContain(piece);
    }
  });

  test("the same holds when the output arrives in many chunks", () => {
    const buffer = new OutputBuffer([secret], 64);
    const text = "a".repeat(7) + secret.repeat(10);
    for (let i = 0; i < text.length; i += 13) buffer.append(encode(text.slice(i, i + 13)));
    const tail = buffer.tail();
    for (const piece of fragments(secret)) expect(tail).not.toContain(piece);
  });

  test("a multi-byte character at the cut decodes cleanly", () => {
    const buffer = new OutputBuffer(["tok-123"], 64);
    buffer.append(encode("é".repeat(200)));
    expect(buffer.tail()).not.toContain("\uFFFD");
  });
});
