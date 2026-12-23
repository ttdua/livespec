import { expect, test } from "bun:test";
import { add } from "../src/index";

test("add returns the sum", () => expect(add(2, 3)).toBe(5));
