import { z } from "zod";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  existsSync,
  chmodSync,
} from "node:fs";
import lock from "proper-lockfile";
const manifest = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
export const product: string = Object.keys(manifest.bin)[0],
  version: string = manifest.version;
export const env = process.env,
  home = resolve(
    env.XDG_CONFIG_HOME ||
      (process.platform === "win32" && env.APPDATA) ||
      join(homedir(), ".config"),
    product,
  );
const file = join(home, "config.json");
const str = z.string(),
  clean = str.min(1).regex(/^[^\r\n\0]+$/),
  login = clean.regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*$/);
const account = z.object({
  id: str.regex(/^\d+$/),
  login,
  alias: clean,
  name: clean,
  email: clean,
  emails: z.array(clean),
  key: clean.optional(),
  aliases: z.array(clean).optional(),
});
const repo = z.object({
  id: str,
  path: str,
  common: str,
  remote: str,
  manual: str.optional(),
  original: str.optional(),
  current: str.optional(),
  source: str,
  first: str.optional(),
  tip: str.optional(),
  createdAt: str,
  updatedAt: str,
  backup: z.array(z.array(str)).optional(),
  applied: z.array(str).optional(),
  worktree: z.boolean(),
});
const schema = z.object({
  version: z.literal(1),
  strict: z.boolean().default(false),
  default: str.optional(),
  accounts: z.array(account).default([]),
  repos: z.array(repo).default([]),
  dirs: z.record(str, str).default({}),
  shells: z.array(str).default([]),
});
export type DB = z.infer<typeof schema>;
export type Account = z.infer<typeof account>;
export type Repo = z.infer<typeof repo>;
export function read(): DB {
  const data = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { version: 1 };
  if (data?.version === 0) {
    data.version = 1;
    data.dirs = data.directories ?? data.dirs;
  }
  const result = schema.safeParse(data);
  if (!result.success) throw Error("Invalid config or unsupported version");
  return result.data;
}
export function persist(db: DB) {
  if (!schema.safeParse(db).success) throw Error("Invalid account or settings");
  const temp = file + "." + crypto.randomUUID();
  writeFileSync(temp, JSON.stringify(db, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
    flush: true,
  });
  renameSync(temp, file);
}
export async function update<T>(fn: (db: DB) => Promise<T> | T, dry = false) {
  if (dry) return fn(read());
  mkdirSync(home, { recursive: true, mode: 0o700 });
  chmodSync(home, 0o700);
  const release = await lock.lock(home, {
    retries: { retries: 60, minTimeout: 20, maxTimeout: 250 },
    stale: 120000,
  });
  try {
    const db = read(),
      before =
        existsSync(file) && JSON.parse(readFileSync(file, "utf8")).version === 0
          ? ""
          : JSON.stringify(db),
      result = await fn(db);
    if (!existsSync(file) || before !== JSON.stringify(db)) persist(db);
    return result;
  } finally {
    await release();
  }
}
export function find(db: DB, key: string) {
  const matches = db.accounts.filter((a) =>
    [a.id, a.login, a.alias].some((k) => k.toLowerCase() === key.toLowerCase()),
  );
  if (matches.length !== 1)
    throw Error("Unknown or ambiguous account. Check " + product + " accounts");
  return matches[0];
}
export function match(accounts: Account[], email: string) {
  const hits = accounts.filter((a) =>
    a.emails.some((e) => e.toLowerCase() === email.toLowerCase()),
  );
  if (hits.length > 1)
    throw Error(
      "Ambiguous author email. Resolve aliases or use a manual account",
    );
  return hits[0]?.id;
}
