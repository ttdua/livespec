import { describe, expect, test } from "bun:test";
import { OutputBuffer } from "./output-buffer.ts";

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
    expect(buffer.retainedBytes).toBeLessThanOrEqual(8192 + secret.length);
    expect(new TextEncoder().encode(buffer.tail()).length).toBeLessThanOrEqual(8192);
  });
});
