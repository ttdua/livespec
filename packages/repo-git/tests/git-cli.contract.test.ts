import { afterAll } from "bun:test";
import { describeGitContract } from "@livespec/contracts/testing";
import { cliSubject } from "./support/subject.ts";
import { cleanupTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

describeGitContract("GitCli", () => cliSubject());
