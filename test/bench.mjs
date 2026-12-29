import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
const cwd = mkdtempSync(join(tmpdir(), "bench-"));
const env = {
  PATH: cwd + ":" + process.env.PATH,
  HOME: cwd,
  XDG_CONFIG_HOME: cwd,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const cli = resolve(process.env.TEST_BIN || "dist/cli.js");
const call = (bin, ...args) =>
  execFileSync(bin, args, { cwd, env, stdio: "pipe" });
try {
  writeFileSync(
    join(cwd, "gh"),
    '#!/bin/sh\nif [ "$1" = auth ]; then echo fake; fi\n',
    { mode: 0o755 },
  );
  call("git", "init");
  call(cli, "config", "strict", "false");
  writeFileSync(
    join(cwd, "ghpick/config.json"),
    JSON.stringify({
      version: 1,
      default: "1",
      accounts: [
        {
          id: "1",
          name: "test",
          alias: "test",
          login: "test",
          emails: ["a@b.co"],
          email: "a@b.co",
        },
      ],
    }),
  );
  call(cli, "_wrap", "git", "commit", "--allow-empty", "-m", "test");
  call("git", "add", "gh");
  for (const args of [
    ["git", "commit", "--dry-run", "--allow-empty"],
    ["gh", "pr", "list"],
  ]) {
    const times = [];
    for (let i = 0; i < 21; i++) {
      const t = performance.now();
      call(...args);
      const mid = performance.now();
      call(cli, "_wrap", ...args);
      times.push(performance.now() - mid - (mid - t));
    }
    times.sort((a, b) => a - b);
    console.log(
      args.join(" "),
      "median",
      times[10].toFixed(1),
      "p95",
      times[19].toFixed(1),
      "ms",
    );
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
