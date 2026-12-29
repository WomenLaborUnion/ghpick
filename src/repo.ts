import { realpathSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { sep } from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { capture } from "./auth.js";
import { persist, match, type DB, type Repo, type Account } from "./state.js";
export function git(path: string, ...args: string[]) {
  return capture("git", ["-C", path, ...args]);
}
export function identity(dir: string) {
  const s = statSync(dir, { bigint: true });
  return [s.dev, s.ino, s.birthtimeNs].join("-");
}
export function locate(path = process.cwd()) {
  const out = git(
    path,
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-common-dir",
    "--git-dir",
    "--is-shallow-repository",
  );
  if (!out) return;
  const [root, common, dir, shallow] = out.split("\n");
  if (!shallow) throw Error("Unsupported repository path");
  return {
    path: realpathSync(root),
    common: realpathSync(common),
    id: identity(common),
    tree: identity(common) + "/" + identity(dir),
    shallow: shallow === "true",
  };
}
export type Location = NonNullable<ReturnType<typeof locate>>;
export function safeUrl(url: string) {
  return /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[\w.-]+\/[\w.-]+\/?$/.test(
    url,
  )
    ? url
    : "";
}
export function record(db: DB, l: Location, tree = false) {
  const id = tree ? l.tree : l.id;
  let r = db.repos.find((r) => r.id === id);
  const now = new Date().toISOString();
  if (!r) {
    r = {
      id,
      path: l.path,
      common: l.common,
      remote: "",
      source: "None",
      createdAt: now,
      updatedAt: now,
      worktree: tree,
    };
    db.repos.push(r);
  }
  if (r.common !== l.common || tree || (r.path !== l.path && !locateSame(r)))
    r.path = l.path;
  r.common = l.common;
  r.remote = safeUrl(git(l.path, "remote", "get-url", "origin") ?? "");
  return r;
}
function locateSame(r: Repo) {
  try {
    return locate(r.path)?.id === r.id;
  } catch {
    return false;
  }
}
export async function analyze(db: DB, r: Repo, l: Location) {
  if (r.original) return;
  if (
    l.shallow ||
    git(
      l.path,
      "config",
      "--get-regexp",
      "^(extensions\\.partialclone|remote\\..*\\.promisor)$",
    )
  ) {
    console.error(
      "Incomplete history. Fetch full history before automatic locking",
    );
    if (db.strict) throw Error("Incomplete history");
    return;
  }
  const refs = git(
    l.path,
    "for-each-ref",
    "--format=%(objectname)",
    "refs/heads",
    "refs/remotes",
  );
  if (refs === undefined) throw Error("Cannot read branch tips");
  const tip = createHash("sha256")
    .update(JSON.stringify([refs, db.accounts.map((a) => [a.id, a.emails])]))
    .digest("hex");
  if (r.tip === tip) return;
  if (!refs) {
    r.tip = tip;
    return;
  }
  const p = spawn(
    "git",
    [
      "-C",
      l.path,
      "--no-replace-objects",
      "log",
      "--no-show-signature",
      "--format=%at%x00%H%x00%ae",
      "--branches",
      "--remotes",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const done = new Promise((resolve) => {
    p.once("close", resolve);
    p.once("error", () => resolve(1));
  });
  let oldest = Infinity,
    hash = "",
    email = "";
  const emails = new Set(
    db.accounts.flatMap((a) => a.emails.map((e) => e.toLowerCase())),
  );
  for await (const line of createInterface({ input: p.stdout })) {
    const [at, h, e] = line.split("\0");
    if (
      emails.has(e?.toLowerCase()) &&
      (+at < oldest || (+at === oldest && h < hash))
    ) {
      oldest = +at;
      hash = h;
      email = e;
    }
  }
  if ((await done) !== 0) throw Error("Incomplete or unreadable Git history");
  if (hash) {
    r.original = match(db.accounts, email);
    r.first = hash;
  }
  r.tip = tip;
}
export function choose(
  db: DB,
  r: Repo,
  path: string,
  once?: string,
  parent?: Repo,
) {
  const dir = Object.keys(db.dirs)
    .filter((d) => path === d || path.startsWith(d.endsWith(sep) ? d : d + sep))
    .sort((a, b) => b.length - a.length)[0];
  const choices = [
    ["Once", once],
    ["Manual", r.manual ?? parent?.manual],
    ["First commit", r.original ?? parent?.original],
    ["Directory", db.dirs[dir]],
    ["Default", db.default],
  ] as const;
  const entry = choices.find(([, id]) => id);
  if (!entry) return;
  const [source, id] = entry,
    a = db.accounts.find((a) => a.id === id);
  if (!a) throw Error("Mapped account missing. Re-add or use another account");
  if (!once && (r.current !== id || r.source !== source)) {
    r.current = id;
    r.source = source;
    r.updatedAt = new Date().toISOString();
  }
  return { a, source };
}
const fields = ["user.name", "user.email"];
function values(r: Repo) {
  return fields.map((k) => {
    const raw = git(
      r.path,
      "config",
      "--local",
      "--no-includes",
      "--null",
      "--get-all",
      k,
    );
    return raw === undefined ? [] : raw.split("\0").slice(0, -1);
  });
}
function set(r: Repo, items: string[][]) {
  fields.forEach((k, i) => {
    if (items[i].length === 0) {
      if (
        git(r.path, "config", "--local", "--no-includes", "--get", k) !==
          undefined &&
        git(r.path, "config", "--local", "--unset-all", k) === undefined
      )
        throw Error("Cannot restore Git config");
    }
    items[i].forEach((v, j) => {
      if (
        git(
          r.path,
          "config",
          "--local",
          j ? "--add" : "--replace-all",
          k,
          v,
        ) === undefined
      )
        throw Error("Cannot write Git config");
    });
  });
}
export function configure(db: DB, r: Repo, a?: Account) {
  if (r.worktree) return;
  if (locate(r.path)?.id !== r.id)
    throw Error("Repository moved during configuration");
  const prev = values(r),
    next = a ? [[a.name], [a.email]] : r.backup;
  if (!next) return;
  if (
    a &&
    !r.backup &&
    !r.manual &&
    prev[1].some((email) => email !== a.email)
  ) {
    if (db.strict)
      throw Error(
        "Local email conflicts with automatic identity. Select an account with use",
      );
    console.error(
      "Local email differs from selected account. Backing up the previous identity",
    );
  }
  if (
    r.applied &&
    prev.some((v, i) => v.length !== 1 || v[0] !== r.applied![i]) &&
    JSON.stringify(prev) !== JSON.stringify(r.backup)
  )
    throw Error(
      "Local Git identity changed externally. Review before restoring " +
        r.path,
    );
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    if (!r.backup) {
      r.backup = prev;
      persist(db);
    }
    try {
      set(r, next);
    } catch (e) {
      set(r, prev);
      throw e;
    }
  }
  r.applied = a && r.backup ? [a.name, a.email] : undefined;
  if (!a) delete r.backup;
}
