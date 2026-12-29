import { it, expect, beforeAll, afterAll } from "vitest";
import { execa } from "execa";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
  renameSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { match } from "../src/state.js";
import { safeUrl } from "../src/repo.js";
const home = mkdtempSync(join(tmpdir(), "pick-")),
  bin = join(home, "bin"),
  root = join(home, "repos"),
  db = join(home, ".config/ghpick/config.json");
const config = () => JSON.parse(readFileSync(db, "utf8"));
const env = {
  HOME: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  PATH: bin + ":" + process.env.PATH,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GH_CONFIG_DIR: home,
  SHELL: "/bin/bash",
  LANG: "C",
  GIT_TERMINAL_PROMPT: "0",
};
function exec(
  cwd: string,
  cmd: string,
  args: string[],
  extra = {},
  reject = true,
  input?: string,
) {
  return execa(cmd, args, {
    cwd,
    env: { ...env, ...extra },
    extendEnv: false,
    reject,
    input,
  });
}
const pick = (cwd: string, ...args: string[]) => exec(cwd, "ghpick", args);
const git = (cwd: string, ...args: string[]) => exec(cwd, "git", args);
const wrap = (cwd: string, ...args: string[]) => pick(cwd, "_wrap", ...args);
async function repo(name: string) {
  const dir = join(root, name);
  await git(root, "init", "-q", dir);
  return dir;
}
function script(name: string, body: string) {
  writeFileSync(join(bin, name), "#!/bin/sh\n" + body, { mode: 0o755 });
}
beforeAll(async () => {
  mkdirSync(bin);
  mkdirSync(root);
  writeFileSync(join(home, ".zshrc"), "# existing\n");
  script(
    "ghpick",
    'exec "' + resolve(process.env.TEST_BIN || "dist/cli.js") + '" "$@"',
  );
  script(
    "gh",
    `
case "$1 $2" in
'auth status') echo '{"hosts":{"github.com":[{"login":"alice","tokenSource":"keyring"},{"login":"bob","tokenSource":"keyring"}]}}';;
'auth token') [ -z "$EXPIRED" ] || exit 1; echo "fake-$6";;
'api user') case "$GH_TOKEN" in
fake-alice) echo '{"id":1,"login":"alice"}';;
fake-bob) echo '{"id":2,"login":"bob"}';;
*) exit 1;; esac;;
'api user/emails') echo '[[{"email":"'\${GH_TOKEN#fake-}'@example.org","verified":true,"primary":true},{"email":"other@example.org","verified":false}]]';;
'pr create') [ -z "$DENY" ] || exit 4; echo "\${GH_TOKEN#fake-}";;
*) echo unmanaged;;
esac`,
  );
  script(
    "ssh",
    `echo "$@" > "$HOME/ssh.log"
case "$*" in
*"git-upload-pack "*) exec git-upload-pack "$HOME/server.git";;
*"git-receive-pack "*) exec git-receive-pack "$HOME/server.git";;
*"-T git@github.com") echo 'Hi bob!' >&2;exit 1;;
*) exit 2;;
esac`,
  );
  await pick(home, "init");
  await pick(home, "default", "alice");
}, 15000);
afterAll(() => rmSync(home, { recursive: true, force: true }));
it("rejects other hosts and ambiguous email", () => {
  expect(safeUrl("https://github.com.evil/a/b")).toBe("");
  expect(() =>
    match(
      [
        { id: "1", emails: ["X"] },
        { id: "2", emails: ["x"] },
      ] as Parameters<typeof match>[0],
      "x",
    ),
  ).toThrow();
});
it("imports two accounts, verifies emails and installs once", async () => {
  await pick(home, "init");
  expect(config().accounts).toHaveLength(2);
  expect(config().accounts[0].emails).not.toContain("other@example.org");
  expect(
    readFileSync(join(home, ".bashrc"), "utf8").split("# >>>"),
  ).toHaveLength(2);
});
it("filters outsiders, sorts by author date across refs, freezes history and restores overrides", async () => {
  const d = await repo("old");
  for (const [i, email] of [
    "other@example.org",
    "alice@example.org",
    "2+bob@users.noreply.github.com",
  ].entries()) {
    await exec(
      d,
      "git",
      [
        "-c",
        "user.name=alice",
        "-c",
        "user.email=" + email,
        "commit",
        "--allow-empty",
        "-m",
        "x",
      ],
      { GIT_AUTHOR_DATE: ["2001", "2015", "2010"][i] + "-01-01T10:00:00Z" },
    );
  }
  await git(d, "update-ref", "refs/remotes/test/old", "HEAD");
  await git(d, "reset", "--hard", "HEAD~1");
  expect((await pick(d, "whoami")).stdout).toContain("bob");
  await git(d, "update-ref", "-d", "refs/remotes/test/old");
  await pick(d, "use", "alice");
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("alice");
  await pick(d, "reset");
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("bob");
});
it("pins only after success, honors one-off and verifies commit identity", async () => {
  const d = await repo("new");
  await exec(
    d,
    "ghpick",
    ["_wrap", "git", "commit", "-m", "failure"],
    {},
    false,
  );
  expect(
    config().repos.find((r: { path: string }) => r.path.endsWith("/new"))
      .original,
  ).toBeUndefined();
  await exec(d, "bash", [
    "-c",
    "source ~/.bashrc; git commit --allow-empty -m ok",
  ]);
  expect((await git(d, "log", "-1", "--format=%ae")).stdout).toBe(
    "alice@example.org",
  );
  await pick(
    d,
    "run",
    "bob",
    "--",
    "git",
    "commit",
    "--allow-empty",
    "-m",
    "once",
  );
  expect((await git(d, "log", "-1", "--format=%ae")).stdout).toBe(
    "bob@example.org",
  );
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("alice");
  expect(
    (await pick(d, "run", "bob", "--", "sh", "-c", 'echo "${GH_TOKEN-unset}"'))
      .stdout,
  ).toBe("unset");
});
it("isolates concurrent writes and gh, fails closed, avoids recursive dispatch", async () => {
  const a = await repo("a"),
    b = await repo("b");
  await Promise.all([pick(a, "use", "alice"), pick(b, "use", "bob")]);
  expect(
    (
      await Promise.all([
        wrap(a, "gh", "pr", "create"),
        wrap(b, "gh", "pr", "create"),
      ])
    ).map((x) => x.stdout),
  ).toEqual(["alice", "bob"]);
  for (const extra of [
    { EXPIRED: "1" },
    { DENY: "1" },
    { GH_TOKEN: "external" },
  ]) {
    const r = await exec(
      a,
      "ghpick",
      ["_wrap", "gh", "pr", "create"],
      extra,
      false,
    );
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr).not.toContain("external");
  }
  expect(
    (
      await exec(a, "ghpick", ["_wrap", "gh", "pr", "create"], {
        GHPICK_ACTIVE: "1",
      })
    ).stdout,
  ).toBe("");
});
it("real Git credential protocol and SSH invocation", async () => {
  const d = join(root, "b");
  await git(d, "remote", "add", "origin", "https://github.com/org/project.git");
  await git(d, "config", "credential.helper", "!exit 1");
  const fill = await exec(
    d,
    "ghpick",
    ["run", "bob", "--", "git", "credential", "fill"],
    {},
    true,
    "url=https://github.com/org/project.git\n\n",
  );
  expect(fill.stdout).toContain("username=bob");
  expect(fill.stdout).toContain("password=fake-bob");
  expect(readFileSync(db, "utf8")).not.toContain("fake-");
  await git(d, "remote", "set-url", "origin", "git@github.com:org/project.git");
  const key = join(home, "key ' space");
  writeFileSync(key, "");
  await pick(d, "add", "bob", "--ssh-key", key);
  await git(home, "init", "--bare", "server.git");
  await wrap(d, "git", "commit", "--allow-empty", "-m", "upload");
  await wrap(d, "git", "push", "origin", "HEAD:refs/heads/main");
  const client = await repo("download");
  await pick(client, "use", "bob");
  await git(
    client,
    "remote",
    "add",
    "origin",
    "ssh://git@github.com/org/project.git",
  );
  await wrap(client, "git", "pull", "origin", "main");
  expect((await git(client, "rev-parse", "HEAD")).stdout).toBe(
    (await git(d, "rev-parse", "HEAD")).stdout,
  );
  expect((await git(client, "log", "-1", "--format=%ae")).stdout).toBe(
    "bob@example.org",
  );

  expect(readFileSync(join(home, "ssh.log"), "utf8")).toContain(key);
  expect((await pick(d, "doctor")).stdout).toContain("Verified");
});
it("separates worktree and submodule, detects move and shallow clone", async () => {
  const d = join(root, "new"),
    w = join(root, "tree");
  await git(d, "worktree", "add", "-b", "topic", w);
  await pick(w, "use", "bob", "--worktree");
  expect((await wrap(w, "gh", "pr", "create")).stdout).toBe("bob");
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("alice");
  await git(
    d,
    "-c",
    "protocol.file.allow=always",
    "submodule",
    "add",
    join(root, "old"),
    "child",
  );
  await pick(join(d, "child"), "use", "bob");
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("alice");
  const shallow = join(root, "shallow");
  await git(root, "clone", "--depth=1", "file://" + d, shallow);
  expect((await pick(shallow, "whoami")).stderr).toContain("Incomplete");
  const moved = join(root, "moved");
  renameSync(join(root, "a"), moved);
  await pick(moved, "whoami");
  expect(
    config().repos.filter((r: { path: string }) => r.path.endsWith("/a")),
  ).toHaveLength(0);
});
it("uses zsh integration and keeps aliases through discovery", async () => {
  if (!existsSync("/bin/zsh")) return;
  await pick(home, "init", "--shell", "zsh");
  await pick(
    home,
    "add",
    "alice",
    "--alias",
    "personal",
    "--email",
    "alt@example.org",
  );
  await pick(home, "init", "--shell", "zsh");
  const d = await repo("alias");
  await exec(d, "zsh", [
    "-f",
    "-c",
    "source ~/.zshrc; git commit --allow-empty -m test",
  ]);
  expect((await git(d, "log", "-1", "--format=%ae")).stdout).toBe(
    "alt@example.org",
  );
  expect(JSON.parse((await pick(d, "whoami", "--json")).stdout).Alias).toBe(
    "personal",
  );
});
it("rejects non-GitHub helper requests, preserves dry runs and skips excluded trees", async () => {
  const before = readFileSync(db, "utf8");
  await pick(home, "default", "bob", "--dry-run");
  expect(readFileSync(db, "utf8")).toBe(before);
  const out = await exec(
    home,
    "ghpick",
    ["_credential", "get"],
    { GHPICK_ID: "1" },
    true,
    "protocol=https\nhost=example.com\npath=a/b.git\n\n",
  );
  expect(out.stdout.trim()).toBe("quit=true");
  const parent = join(root, "collection");
  mkdirSync(parent);
  await repo("collection/node_modules/skip");
  await repo("collection/test");
  expect(
    JSON.parse((await pick(parent, "scan", "--json")).stdout),
  ).toHaveLength(1);
});
it("uses the actual author after success, and rejects a mismatched SSH key", async () => {
  const d = await repo("actual");
  await wrap(
    d,
    "git",
    "commit",
    "--author=Bob <bob@example.org>",
    "--allow-empty",
    "-m",
    "author",
  );
  expect((await wrap(d, "gh", "pr", "create")).stdout).toBe("bob");
  await pick(d, "add", "alice", "--ssh-key", join(home, "key ' space"));
  const r = await exec(
    d,
    "ghpick",
    ["_ssh", "git@github.com", "git-upload-pack 'org/project.git'"],
    { GHPICK_ID: "1" },
    false,
  );
  expect(r.stderr).toContain("SSH account verification failed");
});
it("separates clones sharing a remote and preserves manual selection after a move", async () => {
  const src = join(root, "new"),
    left = join(root, "left"),
    right = join(root, "right"),
    renamed = join(root, "renamed");
  for (const d of [left, right]) await git(root, "clone", src, d);
  await pick(left, "use", "bob");
  await pick(right, "use", "alice");
  renameSync(left, renamed);
  expect((await wrap(renamed, "gh", "pr", "create")).stdout).toBe("bob");
  expect((await wrap(right, "gh", "pr", "create")).stdout).toBe("alice");
  expect(
    config().repos.filter((r: { path: string }) => r.path.endsWith("/left")),
  ).toHaveLength(0);
});
it("migrates v0 and refuses future schemas without overwriting", async () => {
  const original = readFileSync(db, "utf8");
  try {
    const old = config();
    old.version = 0;
    old.directories = old.dirs;
    delete old.dirs;
    writeFileSync(db, JSON.stringify(old));
    await pick(home, "config");
    expect(config().version).toBe(1);
    writeFileSync(db, '{"version":999}');
    expect(
      (await exec(home, "ghpick", ["default", "bob"], {}, false)).exitCode,
    ).toBe(1);
    expect(config().version).toBe(999);
  } finally {
    writeFileSync(db, original);
  }
});
it("blocks explicit conflicting authors in strict mode, passes through auth and rejects host overrides", async () => {
  const d = await repo("strict");
  await pick(d, "config", "strict", "true");
  const call = (...args: string[]) =>
    exec(d, "ghpick", ["_wrap", ...args], {}, false);
  expect(
    (
      await call(
        "git",
        "commit",
        "--allow-empty",
        "--author=Bob <bob@example.org>",
        "-m",
        "deny",
      )
    ).exitCode,
  ).toBe(1);
  expect((await call("gh", "auth", "switch")).stdout).toBe("unmanaged");
  expect(
    (await call("gh", "pr", "create", "-R", "other.example/org/project"))
      .exitCode,
  ).toBe(1);
  await pick(d, "config", "strict", "false");
});
it("fails closed for unavailable HTTPS tokens and removed IDs", async () => {
  const d = join(root, "right");
  const r = await exec(
    d,
    "ghpick",
    ["run", "alice", "--", "git", "credential", "fill"],
    { EXPIRED: "1" },
    false,
    "url=https://github.com/org/project.git\n\n",
  );
  expect(r.exitCode).not.toBe(0);
  expect(r.stdout).not.toContain("password=");
  const old = readFileSync(db, "utf8");
  try {
    await pick(d, "remove", "alice", "--yes");
    expect(
      (await exec(d, "ghpick", ["_wrap", "gh", "pr", "create"], {}, false))
        .exitCode,
    ).not.toBe(0);
  } finally {
    writeFileSync(db, old);
  }
});
it("inherits nearest directory, backs up identity, restores shell and config", async () => {
  const d = await repo("restore");
  await git(d, "config", "user.name", "original");
  await pick(d, "bind", d, "bob");
  await wrap(d, "git", "commit", "--allow-empty", "-m", "first");
  expect((await git(d, "config", "user.name")).stdout).toBe("bob");
  await pick(d, "uninstall");
  expect((await git(d, "config", "user.name")).stdout).toBe("original");
  expect(readFileSync(join(home, ".zshrc"), "utf8")).toBe("# existing\n");
  expect(
    existsSync(join(home, ".bashrc")) &&
      readFileSync(join(home, ".bashrc"), "utf8"),
  ).toBe("");
});
