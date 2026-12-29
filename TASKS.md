# ghpick 0.1.0

- [x] 01 Investigate GitHub CLI, Git credentials/config, SSH and shell dispatch. Record tradeoffs in ARCHITECTURE.md.
- [x] 02 Set up strict TypeScript, Commander, pnpm and formatting.
- [x] 03 Import registered accounts, verified emails, noreply and aliases. Validate versioned private state.
- [x] 04 Stream author history, cache negative results and preserve original locks. Test rewritten refs, unknown authors, shallow repositories and commit failure.
- [x] 05 Dispatch scoped gh tokens. Exercise auth passthrough, expiration, permissions and parallel users with mocked gh.
- [x] 06 Back up and restore Git identity. Exercise real Git credential protocol with fake tokens and a conflicting helper.
- [x] 07 Check SSH login and key selection. Push and pull real commits through a fake SSH transport to a local bare Git server.
- [x] 08 Install shell functions once and remove them. Exercise zsh and Bash. Generate Fish integration.
- [x] 09 Implement account and repository management, scans, worktree overrides, submodules, moves and clone isolation.
- [x] 10 Validate remote hosts, environment conflicts, private writes, schema migration and error handling.
- [x] 11 Run Vitest and local latency measurements. See ARCHITECTURE.md.
- [x] 12 Write English and Korean guides, CI and manual release workflow. Test npm pack and isolated global installation.

## Remaining validation and scope

- [ ] Validate live GitHub API, keyring, HTTPS and SSH using separately authorized test identities and a disposable remote.
- [ ] Run CI on hosted macOS and Linux, and exercise Fish and WSL. Native PowerShell integration is outside this release.
- [ ] Check registry ownership and trusted publishing configuration before any separately approved release.
