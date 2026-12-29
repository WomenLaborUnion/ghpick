import { spawnSync, spawn } from "node:child_process";
import { env, product, type Account } from "./state.js";
export function capture(
  bin: string,
  args: string[],
  extra: NodeJS.ProcessEnv = {},
  input?: string,
) {
  const r = spawnSync(bin, args, {
    encoding: "utf8",
    env: { ...env, ...extra },
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) return undefined;
  return r.stdout.trimEnd();
}
export async function run(
  bin: string,
  args: string[],
  extra: NodeJS.ProcessEnv = {},
) {
  return new Promise<number>((ok, fail) => {
    const p = spawn(bin, args, { stdio: "inherit", env: { ...env, ...extra } });
    p.on("error", () => fail(Error("Cannot start executable")));
    p.on("exit", (code, signal) => ok(code ?? (signal === "SIGINT" ? 130 : 1)));
  });
}
export function guard() {
  if (
    env.GH_TOKEN ||
    env.GITHUB_TOKEN ||
    (env.GH_HOST && env.GH_HOST !== "github.com")
  )
    throw Error("Unset GH_TOKEN, GITHUB_TOKEN and conflicting GH_HOST first");
}
export function token(user: string) {
  guard();
  const t = capture("gh", [
    "auth",
    "token",
    "--hostname",
    "github.com",
    "--user",
    user,
  ]);
  if (!t || /\s/.test(t))
    throw Error("Token unavailable. Run " + product + " login");
  return t;
}
export function profile(user: string) {
  const extra = {
    GH_TOKEN: token(user),
    GH_HOST: "github.com",
    GH_DEBUG: "",
    GH_PAGER: "cat",
  };
  const raw = capture("gh", ["api", "user"], extra);
  if (!raw) throw Error("GitHub authentication failed or API unavailable");
  const p = JSON.parse(raw);
  if (
    p.login.toLowerCase() !== user.toLowerCase() ||
    !Number.isSafeInteger(p.id)
  )
    throw Error("GitHub identity mismatch");
  return { p, extra };
}
export function valid(a: Account) {
  try {
    return String(profile(a.login).p.id) === a.id;
  } catch {
    return false;
  }
}
export function discover() {
  guard();
  const raw = capture("gh", [
    "auth",
    "status",
    "--hostname",
    "github.com",
    "--json",
    "hosts",
  ]);
  if (!raw) throw Error("Install current gh and run gh auth login");
  const rows = JSON.parse(raw).hosts?.["github.com"] ?? [];
  const found: Account[] = [];
  for (const row of rows) {
    if (row.tokenSource !== "keyring")
      console.error(
        "Check gh secure storage. Credentials may be stored in hosts.yml",
      );
    if (!row.login || row.state === "error") {
      console.error("Account requires reauthentication");
      continue;
    }
    try {
      const { p, extra } = profile(row.login);
      const rawEmails = capture(
        "gh",
        ["api", "user/emails", "--paginate", "--slurp"],
        extra,
      );
      const verified: { email: string; primary: boolean }[] = JSON.parse(
        rawEmails || "[]",
      )
        .flat()
        .filter((e: { verified: boolean }) => e.verified);
      if (!verified.length)
        console.error("No verified emails available. Using GitHub noreply");
      const noreply = p.id + "+" + p.login + "@users.noreply.github.com";
      found.push({
        login: p.login,
        id: String(p.id),
        alias: p.login,
        name: p.name || p.login,
        email: verified.find((e) => e.primary)?.email ?? noreply,
        emails: [
          ...verified.map((e) => e.email),
          noreply,
          p.login + "@users.noreply.github.com",
        ],
      });
    } catch {
      console.error("Could not verify a GitHub account. Check gh auth status");
    }
  }
  if (!found.length) throw Error("No usable accounts. Run gh auth login");
  return found;
}
export function sshCheck(a: Account) {
  if (!a.key) return "No key";
  const r = spawnSync(
    "ssh",
    [
      "-F",
      "/dev/null",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=8",
      "-i",
      a.key,
      "-T",
      "git@github.com",
    ],
    { encoding: "utf8" },
  );
  return r.stderr?.includes("Hi " + a.login + "!") ? "Verified" : "Failed";
}
