# Decisions
Use [shell functions](https://zsh.sourceforge.io/Doc/Release/Functions.html) and [Bash command resolution](https://www.gnu.org/software/bash/manual/bash.html) to bypass interception via direct executable spawning. No daemon or PATH shadow binaries.
Discover [hosts](https://cli.github.com/manual/gh_auth_status), resolve [user tokens](https://cli.github.com/manual/gh_auth_token) on demand and scope [GH_TOKEN](https://cli.github.com/manual/gh_help_environment) to gh. Associate numeric user IDs with [verified emails](https://docs.github.com/en/rest/users/emails).
Use [Git config](https://git-scm.com/docs/git-config) for persistent local author defaults and command-scoped overrides, reset [credential helpers](https://git-scm.com/docs/gitcredentials) for GitHub HTTPS and use [OpenSSH](https://man.openbsd.org/ssh_config) with isolated identities. Keep mapping authority outside projects.

## Trust and state

The first package bin key supplies the executable and directory name. A single versioned config.json contains accounts, repositories, directory rules, shell paths, preferences and restoration values so changes share one atomic rename. Version zero migrates directories to dirs on the next write. Future formats are rejected. No token cache, project mapping file, injected hook, global Git edit or log file is needed.

Writers take a proper-lockfile directory lock, reload and validate state with Zod, flush a private temporary file and rename it in place. The directory uses 0700 and the file uses 0600. A checkpoint records original local Git values before changing them. Git writes each field separately. Normal failures attempt rollback. External changes stop automatic restoration. Git config, the shell file and JSON cannot form a single crash-atomic transaction. Slow scans and interactive choices can delay other writers. Running Git and gh commands do not retain the writer lock.

Use device, inode and birth time of the common Git directory for clone identity, plus the per-checkout Git directory for a worktree override. This keeps same-filesystem moves independent from remotes. Filesystem changes or unstable identifiers may require reassignment. Only standard GitHub remotes are saved. Linked checkouts share the local identity, with command-level overrides to avoid enabling extensions.worktreeConfig. Enter submodules separately.

## Resolution lifecycle

A manual ID takes precedence over saved history. A direct run bypasses normal selection. Scan raw author email, Unix author time and hash from git log --branches --remotes as a stream. Ignore replacement objects, use the smallest (time, hash) pair and reject ambiguous email ownership. Cache misses against a digest of ref targets and registered emails. Never invalidate an established original when refs change. A failed child does not trigger post-commit analysis. A successful first commit is analyzed using Git history, including explicit author overrides. A provisional fallback does not become an original by itself.

Interactive shell functions delegate by argument array. The active marker guards reentry. Git credential and SSH launch strings contain only quoted executable paths and fixed internal subcommands. The account ID travels separately in the environment. The HTTPS helper validates host, path, expected login and numeric profile before replying on the credential pipe. SSH checks the greeting before opening a transfer, so network latency includes a separate connection. Managed gh commands reuse gh's per-login token and do not call a profile endpoint on every ordinary request. The security boundary and inherited process environment are described in SECURITY.md.

## Measurements

Local macOS arm64, Git 2.55.0. Run node test/bench.mjs after building or bash test/package.sh to benchmark the installed tarball. Each of 21 pairs measures a direct invocation followed by a wrapped invocation on a pinned fixture. Values below are added milliseconds, median / p95. The gh executable and token lookup are simulated. Initial history walks, OS keychain, network and SSH verification are outside this measurement.

| Runtime | git commit --dry-run --allow-empty | gh pr list |
| --- | --- | --- |
| Node 22.24.0, built CLI | 80.8 / 81.7 | 89.0 / 95.0 |
| Node 26.7.0, npm installation | 82.0 / 83.7 | 91.2 / 98.9 |

The target is under 100 ms for routine local dispatch. These measurements do not establish an end-to-end bound for live GitHub calls.
