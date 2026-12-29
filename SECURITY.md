# Security

Report privately via the hosting repository's security advisory feature or privately to a maintainer. Omit tokens, private keys, complete configuration, command traces and credential protocol output. Revoke exposed credentials through GitHub immediately.

ghpick trusts your user account, shell startup files, executable search path, Git configuration, installed hooks, gh, its aliases, editors, extensions and their descendants. Use trusted repositories. Git can execute hooks and transport helpers and gh can launch editors or Git with an inherited environment. No shell integration can sandbox hostile executables. Review remotes, URL rewrites, proxies and hooks before working with sensitive accounts. Disable tracing and avoid putting secrets in URLs or arguments.

Only trusted user state stores mappings. Git history is a heuristic anyone can forge. Inspect whoami before a sensitive push and use a manual binding. Numeric identities are checked during import, status and HTTPS credential retrieval. Ordinary gh commands request the selected login from gh. Reimport after a rename or credential reassignment.

No token is persisted by ghpick. Git's credential protocol necessarily passes secrets over pipes. Never run credential fill to collect diagnostics. gh may store credentials in hosts.yml when the OS keyring is unavailable. Resolve warnings in gh before use. Secure the user config and its backups, which contain names, emails, paths and account metadata.
