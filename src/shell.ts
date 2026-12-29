import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { homedir } from "node:os";
import { product, env } from "./state.js";
export function rc(shell = basename(env.SHELL || "bash")) {
  if (shell === "fish")
    return join(
      env.XDG_CONFIG_HOME || join(homedir(), ".config"),
      "fish",
      "conf.d",
      product + ".fish",
    );
  if (shell === "zsh") return join(env.ZDOTDIR || homedir(), ".zshrc");
  if (shell === "bash") return join(homedir(), ".bashrc");
  throw Error("Supported shells are bash, zsh and fish");
}
const start = "# >>> " + product + " >>>",
  end = "# <<< " + product + " <<<";
function block(file: string) {
  const cmds = "commit|push|fetch|pull|merge|rebase|cherry-pick|revert|tag";
  return [
    "",
    start,
    ...["git", "gh"].map((b) =>
      file.endsWith(".fish")
        ? "function " +
          b +
          "\n  command " +
          product +
          " _wrap " +
          b +
          " $argv\nend"
        : b +
          "() { " +
          (b === "git"
            ? 'case "$1" in ' +
              cmds +
              ') ;; *) command git "$@"; return ;; esac; '
            : "") +
          "command " +
          product +
          " _wrap " +
          b +
          ' "$@"; }',
    ),
    end,
    "",
  ].join("\n");
}
export function installed(file: string) {
  return existsSync(file) && readFileSync(file, "utf8").includes(block(file));
}
export function integrate(file: string, remove = false) {
  const old = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (old.includes(start) && !installed(file))
    throw Error("Shell integration was edited. Review " + file);
  const next = remove
    ? old.replace(block(file), "")
    : installed(file)
      ? old
      : old + block(file);
  if (next !== old) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, next, { mode: 0o600 });
  }
}
