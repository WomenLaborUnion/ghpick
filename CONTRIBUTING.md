# Contributing

Use Node 22.12+ or 24+, pnpm, Git and a POSIX shell. Run `pnpm install --frozen-lockfile`, `pnpm format`, `pnpm typecheck`, `pnpm lint` and `pnpm test`. Run `bash test/package.sh` for the packed global installation and timing suite. Its temporary prefix is removed on exit. Tests create disposable homes and Git repositories, with explicit fake gh and ssh on PATH. Never point fixtures at personal repositories.

Include a regression test and run `pnpm changeset` for user-visible changes. Use `pnpm exec changeset version` on a release branch and review version changes. For publication, first check package ownership and license, configure npm trusted publishing for release.yml, require approval on the npm GitHub environment, and review the tarball. The workflow requires manual dispatch on main and a matching version. No publish step runs in CI.

The first package.json bin key is the CLI and config directory name. Update both name and bin for a rename, then migrate existing shell markers and config directories before upgrading users.
