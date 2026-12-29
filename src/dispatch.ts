import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env, read, find, type Account } from "./state.js";
import { run, token, profile, guard, sshCheck } from "./auth.js";
import { git, safeUrl } from "./repo.js";
const entry = fileURLToPath(new URL("./cli.js", import.meta.url));
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
const helper = [process.execPath, entry].map(quote).join(" ");
export function credential(op: string) {
  if (op !== "get") return;
  try {
    const input = Object.fromEntries(
      readFileSync(0, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((s) => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]),
    );
    const a = find(read(), env.GHPICK_ID ?? "");
    if (
      input.protocol !== "https" ||
      input.host !== "github.com" ||
      !safeUrl("https://github.com/" + input.path) ||
      (input.username && input.username !== a.login)
    )
      throw Error();
    const { p, extra } = profile(a.login);
    if (String(p.id) !== a.id) throw Error();
    process.stdout.write(
      "username=" + a.login + "\npassword=" + extra.GH_TOKEN + "\n\n",
    );
  } catch {
    process.stdout.write("quit=true\n\n");
  }
}
export async function ssh(args: string[]) {
  delete env.GH_TOKEN;
  const a = find(read(), env.GHPICK_ID ?? "");
  const [host, command, ...rest] = args;
  if (
    !a.key ||
    host !== "git@github.com" ||
    rest.length ||
    !/^git-(upload|receive)-pack '\/?[\w.-]+\/[\w.-]+'$/.test(command)
  )
    throw Error("Unsupported SSH target");
  if (sshCheck(a) !== "Verified")
    throw Error("SSH account verification failed. Check key and known_hosts");
  return run("ssh", [
    "-F",
    "/dev/null",
    "-o",
    "IdentitiesOnly=yes",
    "-o",
    "BatchMode=yes",
    "-i",
    a.key,
    host,
    command,
  ]);
}
const builtins =
  "pr issue repo api release run workflow search label project gist codespace cache status browse org ruleset variable secret attestation".split(
    " ",
  );
export function passthrough(bin: string, args: string[]) {
  return bin === "gh"
    ? !builtins.includes(args[0])
    : ![
        "commit",
        "push",
        "pull",
        "fetch",
        "merge",
        "rebase",
        "cherry-pick",
        "revert",
        "tag",
      ].includes(args[0]);
}
export async function dispatch(
  bin: string,
  args: string[],
  a: Account,
  once = false,
) {
  const vars: NodeJS.ProcessEnv = { GHPICK_ACTIVE: "1", GHPICK_ID: a.id };
  const managedGh = bin === "gh";
  if (bin === "gh") {
    if (!builtins.includes(args[0])) return run(bin, args);
    guard();
    if (
      args.some(
        (s, i) =>
          (s === "--hostname" && args[i + 1] !== "github.com") ||
          (s.startsWith("--hostname=") && s !== "--hostname=github.com") ||
          (/^https?:\/\//.test(s) &&
            !/^https:\/\/(api\.)?github\.com\//.test(s)),
      )
    )
      throw Error("Unsupported GitHub host");
    if (
      args.some((s, i) => {
        const spec = ["--repo", "-R"].includes(args[i - 1])
          ? s
          : s.startsWith("--repo=")
            ? s.slice(7)
            : s.startsWith("-R")
              ? s.slice(2)
              : "";
        return (
          spec.split("/").length > 2 &&
          !spec.startsWith("github.com/") &&
          !spec.startsWith("https://github.com/")
        );
      })
    )
      throw Error("Unsupported GitHub repository host");
    vars.GH_HOST = "github.com";
    vars.GH_DEBUG = "";
    vars.GH_PAGER = "cat";
  }
  if (!managedGh && bin !== "git")
    return run(bin, args, {
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      GIT_AUTHOR_NAME: a.name,
      GIT_AUTHOR_EMAIL: a.email,
      GIT_COMMITTER_NAME: a.name,
      GIT_COMMITTER_EMAIL: a.email,
    });
  if (
    env.GIT_AUTHOR_EMAIL ||
    env.GIT_COMMITTER_EMAIL ||
    env.GIT_AUTHOR_NAME ||
    env.GIT_COMMITTER_NAME
  )
    throw Error("Unset Git author/committer overrides");
  const config = [
    ["user.name", a.name],
    ["user.email", a.email],
  ];
  if (
    ["push", "pull", "fetch"].includes(args[0]) ||
    once ||
    (managedGh && ["pr", "repo"].includes(args[0]))
  ) {
    const names = git(".", "remote")?.split("\n").filter(Boolean) ?? [];
    const urls = names.flatMap((n) =>
      ["fetch", "push"].flatMap(
        (kind) =>
          git(
            ".",
            "remote",
            "get-url",
            ...(kind === "push" ? ["--push"] : []),
            "--all",
            n,
          )?.split("\n") ?? [],
      ),
    );
    if (
      [
        ...urls,
        ...args.filter((s) => /^(https?:|ssh:|git@)/.test(s) && bin === "git"),
      ].some((u) => /github\.com/i.test(u) && !safeUrl(u))
    )
      throw Error("Unsupported GitHub remote URL");
    guard();
    const prefix = "credential.https://github.com.";
    config.push(
      [prefix + "helper", ""],
      [prefix + "helper", "!" + helper + " _credential"],
      [prefix + "useHttpPath", "true"],
      [prefix + "username", a.login],
      ["http.https://github.com.extraHeader", ""],
      ["http.https://github.com.followRedirects", "false"],
    );
    if (
      (urls.some((u) => safeUrl(u) && u.includes("git@")) ||
        args.some((s) => s.includes("git@github.com"))) &&
      (!managedGh ||
        a.key ||
        (args[1] === "create" && urls.some((u) => u.includes("git@"))))
    ) {
      if (!a.key || env.GIT_SSH_COMMAND || env.GIT_SSH)
        throw Error(
          "Set an SSH key with add --ssh-key and clear SSH command overrides",
        );
      vars.GIT_SSH_COMMAND = helper + " _ssh";
      vars.GIT_SSH_VARIANT = "simple";
    }
  }
  let count = Number(env.GIT_CONFIG_COUNT ?? 0);
  for (const [k, v] of config) {
    vars["GIT_CONFIG_KEY_" + count] = k;
    vars["GIT_CONFIG_VALUE_" + count++] = v;
  }
  vars.GIT_CONFIG_COUNT = String(count);
  return run(bin, args, {
    ...vars,
    GH_TOKEN: managedGh ? token(a.login) : undefined,
    GITHUB_TOKEN: undefined,
  });
}
