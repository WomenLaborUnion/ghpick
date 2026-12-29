#!/usr/bin/env node
import { Command } from "commander";
import { realpathSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import {
  persist,
  product,
  version,
  env,
  update,
  read,
  find,
  home,
  type DB,
} from "./state.js";
import { discover, valid, run, sshCheck, capture, guard } from "./auth.js";
import {
  locate,
  record,
  analyze,
  choose,
  configure,
  git,
  type Location,
} from "./repo.js";
import { dispatch, credential, ssh, passthrough } from "./dispatch.js";
import { rc, integrate, installed } from "./shell.js";
const cli = new Command()
  .name(product)
  .version(version)
  .description("Repository-aware GitHub accounts")
  .option("--json", "Print structured results")
  .option("--silent", "Suppress result output")
  .option("--verbose", "Show discovery and scan progress")
  .option("--dry-run", "Preview without changing local settings")
  .option("-y, --yes", "Confirm removal of a linked account")
  .option("--no-interactive", "Fail when a prompt would be required")
  .option("--worktree", "Limit use/reset to this checkout");
const flags = () => cli.opts();
const interactive = () =>
  process.stdin.isTTY &&
  process.stdout.isTTY &&
  flags().interactive &&
  !flags().json &&
  !flags().silent &&
  !flags().yes;
function print(data: unknown) {
  if (flags().silent || data === undefined) return;
  if (flags().json) return console.log(JSON.stringify(data));
  if (flags().dryRun) console.log("Dry run · no changes");
  for (const item of Array.isArray(data) ? data : [data]) {
    if (typeof item === "object" && item)
      console.log(
        Object.entries(item)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => "  " + k.padEnd(15) + String(v))
          .join("\n") + "\n",
      );
    else console.log(item);
  }
}
function edit<T>(fn: (db: DB) => Promise<T> | T) {
  return update(fn, flags().dryRun);
}
async function select(db: DB, current?: string) {
  if (!interactive() || !db.accounts.length)
    throw Error(
      "Account required. Run " + product + " use <account> or set a default",
    );
  const p = await import("@clack/prompts");
  const value = await p.select({
    message: "Select an account",
    initialValue: current,
    options: db.accounts.map((a) => ({
      value: a.id,
      label: a.alias,
      hint: a.id === current ? "current" : a.login,
    })),
  });
  if (p.isCancel(value)) throw Error("Cancelled");
  return find(db, value);
}
function here() {
  const l = locate();
  if (!l) throw Error("Run inside a Git working tree");
  return l;
}
async function resolve(
  l: Location,
  mode = "auto",
  key?: string,
  allowPrompt = true,
) {
  return edit(async (db) => {
    const base = record(db, l);
    const tree =
      flags().worktree ||
      (mode !== "use" && db.repos.some((r) => r.id === l.tree && r.manual));
    const r = tree ? record(db, l, true) : base;
    const before = r.current ?? base.current;
    if (mode === "use")
      r.manual = (key ? find(db, key) : await select(db, before)).id;
    if (mode === "reset") delete r.manual;
    if (!r.manual || mode === "post" || mode === "use") {
      try {
        await analyze(db, base, l);
      } catch (error) {
        if (!r.manual) throw error;
        console.error(
          "Could not establish original account. Check history and aliases",
        );
      }
    }
    let choice: { a: ReturnType<typeof find>; source: string } | undefined =
      choose(db, r, l.path, undefined, base);
    if (!choice && allowPrompt) {
      const a = await select(db);
      choice = { a, source: "Selection" };
    }
    if (!choice) {
      if (mode === "reset") {
        delete r.current;
        r.source = "None";
        if (!flags().dryRun) configure(db, r);
      }
      return;
    }
    const { a, source } = choice;
    if (!flags().dryRun && mode !== "inspect") configure(db, r, a);
    if (mode === "post" && base.original && base.original !== a.id)
      console.error("First commit and selected account differ");
    return {
      a,
      source,
      before: db.accounts.find((a) => a.id === before)?.alias,
      first: base.first,
      strict: db.strict,
    };
  });
}
async function wrap(bin: string, args: string[]) {
  if (!["git", "gh"].includes(bin)) throw Error("Invalid wrapper");
  if (env.GHPICK_ACTIVE || passthrough(bin, args)) return run(bin, args);
  const l = locate();
  if (!l) return run(bin, args);
  const choice = await resolve(l);
  if (!choice) throw Error("No account");
  if (
    bin === "git" &&
    args.some((s) => s === "--author" || s.startsWith("--author="))
  ) {
    if (choice.strict) throw Error("Author override blocked by strict mode");
    console.error("Explicit author overrides repository account");
  }
  const code = await dispatch(bin, args, choice.a);
  if (!code && bin === "git" && !choice.first && !args.includes("--dry-run")) {
    const result = await resolve(l, "post", undefined, false).catch(() => {
      console.error(
        "Git succeeded. Could not lock the account. Run " + product + " whoami",
      );
      return undefined;
    });
    if (result && result.a.id !== choice.a.id)
      console.error("First recorded author differs from selected account");
  }
  return code;
}
async function register(
  mode: string,
  user?: string,
  options: Record<string, string> = {},
) {
  guard();
  if (mode === "login" && flags().dryRun)
    return { Action: "Authenticate via gh" };
  if (mode === "login" && !interactive())
    throw Error(
      "Use gh auth login in a terminal and then run " + product + " add",
    );
  if (mode === "login" && !flags().dryRun) {
    if (
      await run("gh", [
        "auth",
        "login",
        "--hostname",
        "github.com",
        "--skip-ssh-key",
      ])
    )
      throw Error("Login failed");
  }
  if (mode === "init" && !capture("git", ["--version"]))
    throw Error("Git required");
  if (options.email && !/^[^\s<>@]+@[^\s<>@]+$/.test(options.email))
    throw Error("Invalid email");
  const spinner = interactive()
    ? (await import("@clack/prompts")).spinner()
    : undefined;
  spinner?.start("Checking GitHub accounts");
  if (flags().verbose) console.error("Checking GitHub accounts…");
  const found = (() => {
    try {
      return discover();
    } finally {
      spinner?.stop("Finished account discovery");
    }
  })();
  return edit(async (db) => {
    const selected = user
      ? found.find(
          (a) =>
            a.login === user ||
            a.id === db.accounts.find((b) => b.alias === user)?.id,
        )
      : undefined;
    if (user && !selected) throw Error("Login unavailable in gh");
    if (
      mode === "add" &&
      !selected &&
      found.length > 1 &&
      Object.keys(options).length
    )
      throw Error("Specify a GitHub login");
    for (const a of selected ? [selected] : found) {
      const old = db.accounts.find((b) => b.id === a.id);
      a.alias = options.alias ?? old?.alias ?? a.login;
      a.key = options.sshKey ? realpathSync(options.sshKey) : old?.key;
      a.aliases = [
        ...new Set([
          ...(old?.aliases ?? []),
          ...(options.email ? [options.email] : []),
        ]),
      ];
      a.emails = [...new Set([...a.emails, ...a.aliases])];
      a.email =
        options.email ??
        (old && a.emails.includes(old.email) ? old.email : a.email);
      a.name = options.name ?? old?.name ?? a.name;
      if (old) Object.assign(old, a);
      else db.accounts.push(a);
    }
    for (const a of db.accounts) {
      find(db, a.alias);
      find(db, a.login);
      find(db, a.id);
    }
    if (mode === "init") {
      const file = rc(options.shell);
      if (db.accounts.length === 1) db.default ??= db.accounts[0].id;
      else if (!db.default && interactive()) db.default = (await select(db)).id;
      if (!flags().dryRun) {
        if (!db.shells.includes(file)) db.shells.push(file);
        persist(db);
        integrate(file);
      }
      return {
        Accounts: db.accounts.map((a) => a.alias),
        Shell: file,
        Next: "Restart shell or source this file",
      };
    }
    return db.accounts.map((a) => ({
      Login: a.login,
      Alias: a.alias,
      Email: a.email,
    }));
  });
}
function* walk(path: string): Generator<string> {
  if (existsSync(join(path, ".git"))) yield path;
  for (const e of readdirSync(path, { withFileTypes: true }))
    if (
      e.isDirectory() &&
      ![
        ".git",
        "node_modules",
        "dist",
        "build",
        ".next",
        "vendor",
        ".cache",
      ].includes(e.name)
    )
      yield* walk(join(path, e.name));
}
function restore(db: DB) {
  const errors: string[] = [];
  for (const r of db.repos.filter((r) => r.backup)) {
    try {
      configure(db, r);
      persist(db);
    } catch {
      errors.push(r.path);
    }
  }
  return errors;
}
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "_credential") {
    delete env.GH_TOKEN;
    return credential(args[0]);
  }
  if (cmd === "_ssh") return (process.exitCode = await ssh(args));
  if (cmd === "_wrap")
    return (process.exitCode = await wrap(args[0], args.slice(1)));
  cli
    .command("init")
    .description("Import gh accounts and install shell functions")
    .option("--shell <shell>")
    .action(async (o) => print(await register("init", undefined, o)));
  cli
    .command("add [login]")
    .description("Import an authenticated login or update its aliases")
    .option("--alias <alias>")
    .option("--email <email>")
    .option("--name <name>")
    .option("--ssh-key <file>")
    .action(async (u, o) => print(await register("add", u, o)));
  cli
    .command("login [account]")
    .description("Run gh login and verify the requested account")
    .action(async (u) => print(await register("login", u)));
  cli
    .command("accounts")
    .description("Verify registered identities")
    .action(() =>
      print(
        read().accounts.map((a) => ({
          Account: a.login,
          Alias: a.alias,
          ID: a.id,
          Email: a.email,
          Authenticated: valid(a),
        })),
      ),
    );
  cli
    .command("remove <account>")
    .description("Unregister locally, retaining historical ID locks")
    .action(async (key) =>
      print(
        await edit((db) => {
          const a = find(db, key),
            linked = db.repos.filter((r) =>
              [r.manual, r.original, r.current].includes(a.id),
            );
          if (linked.length && !flags().yes)
            throw Error(
              "Linked repositories: " +
                linked.map((r) => r.path).join(", ") +
                ". Use --yes to retain blocked mappings",
            );
          db.accounts = db.accounts.filter((b) => b !== a);
          if (db.default === a.id) delete db.default;
          for (const d in db.dirs) if (db.dirs[d] === a.id) delete db.dirs[d];
          return { Removed: a.alias, Blocked: linked.length };
        }),
      ),
    );
  for (const mode of ["use", "reset", "whoami"])
    cli
      .command(mode + (mode === "use" ? " [account]" : ""))
      .description(
        (
          {
            use: "Persist a repository override",
            reset: "Clear manual override",
            whoami: "Show effective identity",
          } as Record<string, string>
        )[mode],
      )
      .action(async (key) => {
        const l = here(),
          v = await resolve(
            l,
            mode === "whoami" ? "inspect" : mode,
            key,
            mode === "use",
          );
        if (!v) return print({ Repository: l.path, Account: "Unassigned" });
        print({
          Repository: basename(l.path),
          Previous: mode !== "whoami" ? v.before : undefined,
          Account: v.a.login,
          Alias: v.a.alias,
          Email: v.a.email,
          Source: v.source,
          First: v.first,
          Auth:
            mode === "whoami"
              ? valid(v.a)
                ? "Authenticated"
                : "Unavailable"
              : undefined,
          Git:
            git(l.path, "config", "user.email") === v.a.email
              ? "Configured"
              : "Process override pending",
        });
      });
  cli
    .command("list")
    .description("Show repository mappings")
    .action(() =>
      print(
        read().repos.map((r) => ({
          ...r,
          backup: undefined,
          applied: undefined,
          tip: undefined,
          locked: !!r.original,
        })),
      ),
    );
  cli
    .command("scan [path]")
    .description("Analyze repositories recursively")
    .option("--use <account>", "Apply a manual override in bulk")
    .action(async (path, o) => {
      const rows = [];
      for (const p of walk(realpathSync(path || "."))) {
        if (flags().verbose) console.error("Scanning", p);
        const l = locate(p);
        if (l) {
          const v = await resolve(l, o.use ? "use" : "scan", o.use, false);
          rows.push({ Path: p, Account: v?.a.alias, Source: v?.source });
        }
      }
      print(rows);
    });
  cli
    .command("bind <path> <account>")
    .description("Inherit an account below a directory")
    .action(async (path, key) =>
      print(
        await edit((db) => (db.dirs[realpathSync(path)] = find(db, key).id)),
      ),
    );
  cli
    .command("unbind <path>")
    .description("Remove inheritance")
    .action(async (path) =>
      print(await edit((db) => delete db.dirs[realpathSync(path)])),
    );
  cli
    .command("default <account>")
    .description("Choose fallback account")
    .action(async (key) =>
      print(await edit((db) => (db.default = find(db, key).id))),
    );
  cli
    .command("config [setting] [value]")
    .description("Show preferences or set strict true|false")
    .action(async (k, v) =>
      print(
        await edit((db) => {
          if (k) {
            if (k !== "strict" || !["true", "false"].includes(v))
              throw Error("Use config strict true|false");
            db.strict = v === "true";
          }
          return {
            Home: home,
            Strict: db.strict,
            Default: db.default,
            Directories: JSON.stringify(db.dirs),
          };
        }),
      ),
    );
  cli
    .command("doctor")
    .description("Check tools, authentication and shell")
    .action(() => {
      const db = read();
      print({
        Git: capture("git", ["--version"]) ?? "Missing",
        gh: capture("gh", ["--version"])?.split("\n")[0] ?? "Missing",
        Shell:
          db.shells.length && db.shells.every(installed)
            ? "Installed"
            : "Missing or modified",
        Conflict: [
          "GH_TOKEN",
          "GITHUB_TOKEN",
          "GH_HOST",
          "GIT_SSH_COMMAND",
          "GIT_AUTHOR_EMAIL",
        ].filter((k) => env[k]),
        ...Object.fromEntries(
          db.accounts.map((a) => [
            a.alias,
            "Auth " + valid(a) + ", SSH " + sshCheck(a),
          ]),
        ),
      });
    });
  cli
    .command("run <account> <args...>")
    .description("Run once with process-local settings")
    .action(async (key, [bin, ...args]) => {
      const a = find(read(), key);
      if (!flags().dryRun) {
        process.exitCode = await dispatch(bin, args, a, true);
        if (!process.exitCode && bin === "git" && args[0] === "commit") {
          const l = locate();
          if (l)
            await edit(async (db) => {
              const base = record(db, l);
              await analyze(db, base, l);
              choose(db, base, l.path);
            });
        }
      }
    });
  cli
    .command("uninstall")
    .description("Restore identities and remove shell functions")
    .action(async () =>
      print(
        await edit((db) => {
          if (!flags().dryRun) {
            const errors = restore(db);
            for (const f of db.shells) integrate(f, true);
            db.shells = [];
            if (errors.length) {
              persist(db);
              throw Error(
                "Shell integration removed. Backups retained for moved or externally modified repositories: " +
                  errors.join(", "),
              );
            }
          }
          return "Restart your shell. Mappings retained in " + home;
        }),
      ),
    );
  await cli.parseAsync();
}
main().catch((e) => {
  const message =
    e instanceof SyntaxError
      ? "Malformed JSON response or configuration"
      : e.message;
  console.error(
    flags().json
      ? JSON.stringify({ error: message })
      : product + ": " + message,
  );
  process.exitCode = 1;
});
