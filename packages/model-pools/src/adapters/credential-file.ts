import { dirname, resolve } from "node:path";
import type { Credential, CredentialInfo, CredentialStore } from "@earendil-works/pi-ai";
import { nodeAtomicFs, type AtomicFs } from "@livespec/config";
import * as v from "valibot";
import { createSerial, type Serial } from "../server/serial.ts";

const FileSchema = v.object({
  version: v.literal(1),
  credentials: v.record(v.string(), v.object({ type: v.literal("api_key"), key: v.string() })),
});

type Credentials = v.InferOutput<typeof FileSchema>["credentials"];

/** One queue per file, so store instances on the same path serialise against each other. */
const serials = new Map<string, Serial>();

function serialFor(path: string): Serial {
  const key = resolve(path);
  const existing = serials.get(key);
  if (existing) return existing;
  const created = createSerial();
  serials.set(key, created);
  return created;
}

const MALFORMED = "orchestrator credentials file is malformed";

/** Parses the file; the error never carries file content. */
function parseFile(text: string | undefined): Credentials {
  if (text === undefined) return {};
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(MALFORMED);
  }
  const parsed = v.safeParse(FileSchema, json);
  if (!parsed.success) throw new Error(MALFORMED);
  return parsed.output.credentials;
}

async function writeAtomic(fs: AtomicFs, path: string, credentials: Credentials): Promise<void> {
  const text = `${JSON.stringify({ version: 1, credentials }, null, 2)}\n`;
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeTemp(tmp, text, 0o600);
    await fs.rename(tmp, path);
  } catch (error) {
    await fs.remove(tmp).catch(() => undefined);
    throw error;
  }
  // The rename already happened; a directory fsync failure is ignored.
  try {
    await fs.syncDir?.(dirname(path));
  } catch {
    // ignored on purpose
  }
}

/** The livespec-owned API key file behind pi-ai's `CredentialStore` (API keys only). */
export function fileCredentialStore(path: string, fs: AtomicFs = nodeAtomicFs): CredentialStore {
  const serial = serialFor(path);
  const load = async () => parseFile(await fs.readText(path));
  const own = (credentials: Credentials, id: string) =>
    Object.hasOwn(credentials, id) ? credentials[id] : undefined;

  return {
    read: (providerId) => serial(async () => own(await load(), providerId)),
    list: () =>
      serial(async (): Promise<readonly CredentialInfo[]> => {
        const credentials = await load();
        return Object.keys(credentials).map((providerId) => ({ providerId, type: "api_key" }));
      }),
    modify: (providerId, fn) =>
      serial(async () => {
        const credentials = await load();
        const current = own(credentials, providerId);
        const next: Credential | undefined = await fn(current);
        if (next === undefined) return current;
        if (next.type !== "api_key" || typeof next.key !== "string") {
          throw new Error("orchestrator credentials hold API keys only");
        }
        const stored = { type: "api_key", key: next.key } as const;
        await writeAtomic(fs, path, { ...credentials, [providerId]: stored });
        return stored;
      }),
    delete: (providerId) =>
      serial(async () => {
        const credentials = await load();
        if (!Object.hasOwn(credentials, providerId)) return;
        const { [providerId]: _removed, ...rest } = credentials;
        await writeAtomic(fs, path, rest);
      }),
  };
}
