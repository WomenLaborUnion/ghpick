# ghpick

Keep a GitHub.com identity per local repository. After setup, use ordinary Git and GitHub CLI commands in each terminal.

[한국어](README.ko.md) · [Design](ARCHITECTURE.md) · [Security](SECURITY.md)

## Install

Requires Node.js 22+, recent Git, and a current GitHub CLI with `gh auth status --json hosts` and `gh auth token --user`. The 0.1.0 build is unpublished. From a source checkout use `pnpm install --frozen-lockfile && npm pack`, then install the archive. After publication the registry command will be `npm install -g ghpick`.

```sh
npm install -g ./ghpick-0.1.0.tgz
gh auth status
# Run gh auth login for each missing account before importing.
ghpick init
# Open a new terminal. Select the default during interactive setup.
ghpick accounts
ghpick doctor
```

Use `ghpick init --shell zsh`, `bash` or `fish` to specify the shell. The installer adds a marked block in .zshrc, .bashrc or fish/conf.d/ghpick.fish. Check `type git` and `type gh` after restarting. Bash login shells must load .bashrc. Existing aliases or functions with these names can conflict.

## Example

```sh
ghpick add alice --alias personal
ghpick add alice-work --alias company --name "Alice Park" --email me@company.com
ghpick default personal
ghpick bind ~/Developer/company company

cd ~/Developer/company/project
ghpick whoami
git commit -m "feat: add feature"
git push
gh pr create

cd ~/Developer/personal/project
git commit -m "fix: handle empty input"
git push
gh pr create
```

`--email` adds a trusted matching alias and selects the outgoing address. Repeat to add more aliases. Check the outgoing email before publishing commits. Import prefers the verified primary address, even if private, then falls back to noreply.

## Resolution

1. `ghpick run company -- gh pr list` applies once.
2. `ghpick use [account]` stores a manual choice. Add `--worktree` to limit the override to this checkout.
3. A saved original ID survives rebases, branch deletion, merges and force pushes. `ghpick reset` clears the manual choice and resolves again. Use `reset --worktree` for a checkout override.
4. Search all reachable local and remote-tracking branch commits by oldest author timestamp. Match raw email against registered verified addresses, both GitHub noreply forms and explicit aliases. Ignore names and unrelated authors. Equal times use ascending commit hash. Shared emails require manual resolution.
5. Use the nearest bound parent, then the default, then an interactive selection. Noninteractive commands fail when a choice is required.

A new repository gets a provisional author. The wrapper checks history after a successful commit. Failed or cancelled commits create no original lock. A one-off first commit can establish the original. Negative results are cached by branch tips and email set. Shallow or detected partial clones warn and defer locking. Altered timestamps, forged identities, missing branches, detached commits and rewritten history can change the initial result. A lock records local evidence, never proof of ownership.

## Management

| Command | Effect |
| --- | --- |
| `login [account]` | Run interactive gh login, then verify and import. Select the intended user in gh. |
| `add [login]` | Import existing gh accounts, optionally setting alias, name, email or SSH key. |
| `accounts`, `whoami`, `list` | Verify accounts, inspect the current identity, list saved mappings. |
| `scan [path]` | Analyze and apply local identities recursively. Preview with `--dry-run`. Add `--use company` for bulk override. |
| `bind <path> <account>`, `unbind <path>`, `default <account>` | Manage fallbacks. |
| `remove <account>` | Unregister locally. Linked records require `--yes`. Missing locked IDs block use until reimport or manual override. |
| `config`, `config strict true` | Inspect preferences or reject explicit author overrides and incomplete automatic analysis. |
| `doctor` | Check versions, shell blocks, authentication, SSH and environment conflicts. |

Use `--help`, `--version`, `--json`, `--silent`, `--verbose`, `--dry-run`, `--yes` and `--no-interactive` as applicable. NO_COLOR disables prompt color. Diagnostics go to stderr. Child commands own their output. Dry runs skip local edits but may query gh, which can refresh credentials.

## Authentication and scope

Git includeIf rules can select authors. ghpick also selects credentials per process, without switching the active gh login globally. The shared local user.name and user.email are backed up before changes. Worktree-specific choices use process overrides. Submodules are independent when entered directly.

- HTTPS uses a command-scoped credential helper for `https://github.com/OWNER/REPO.git`. It resets inherited helpers for GitHub and checks the returned numeric ID.
- For SSH use `ghpick add alice-work --ssh-key ~/.ssh/id_work` with an existing key already registered on GitHub. Verify the GitHub host key first and load encrypted keys into your agent. Use standard `git@github.com:OWNER/REPO.git` URLs. The wrapper checks the SSH greeting, uses IdentitiesOnly, ignores custom SSH config and leaves the file unchanged.
- Managed gh built-ins get GH_TOKEN from gh on demand. Authentication commands, extensions and unknown commands pass through. Arbitrary commands under run receive Git author variables without an injected token.
- The shell intercepts commit, push, pull, fetch, merge, rebase, cherry-pick, revert and tag when the subcommand comes first. IDEs, absolute paths, Git aliases, leading global options, nested subprocesses and recursive submodule operations may bypass selection. Work inside the target repository. GitHub Enterprise, SSH host aliases and native PowerShell are unsupported.
- Local verification used macOS arm64, Bash and zsh with real Git and mocked gh/SSH. Linux CI is configured. Fish and WSL require further validation. Live GitHub transfers and keychain behavior need a separate authorized smoke test.

## Troubleshooting and removal

Unset conflicting GH_TOKEN, GITHUB_TOKEN, GH_HOST, Git author or SSH overrides. Check `gh auth status`, then `ghpick login`. For missing verified emails, grant gh email access or register an explicit alias. Fetch full history before relying on automatic detection. Review untrusted hooks and remotes before use. See [security notes](SECURITY.md).

Run `ghpick uninstall` before `npm uninstall -g ghpick`, then restart the shell. Mappings remain in `$XDG_CONFIG_HOME/ghpick/config.json` or `~/.config/ghpick/config.json`. If restoration reports moved repositories, run whoami at the new location and retry. Resolve external edits manually using backup and applied values in the private configuration. Remove the directory only after verifying restoration. gh logins and SSH keys stay in place.
# ghpick
