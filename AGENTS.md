# Scope

These instructions apply only to this repository, Tweet-Watcher-v2. It is the second-generation development project, derived from Tweet-Watcher v3.5.0. Read `README.md`, `docs/DEVELOPMENT.md`, and `docs/SESSION_HANDOFF.md` before changes that depend on project history.

## Current state

- The 2026-12-08 audit repairs ship in `v0.3.0-beta.4`. See `docs/archive/2026-12-08-v03-beta4-audit-fixes.md` for the repair matrix. The release page records full testing and the deployment observation. Resolve the live systemd cwd and current symlink to identify the active snapshot.
- The earlier 2026-12-08 logging patch is included in GitHub prerelease `0.3.0-beta.3`: per-tweet AI diagnostics and routed Telegram retry logs. Its application code was previously deployed locally in the immutable `20261208-logging-0b1f6e7c6bfb` snapshot, whose package metadata remains `0.3.0-beta.2`; use the release manifest and `docs/SESSION_HANDOFF.md` to identify the running snapshot. The logging patch does not change retry policy or state formats.
- Package: `tweet-watcher-v2`, version `0.3.0-beta.4`; GitHub prerelease `0.3.0-beta.4` (2026-12-08). The collector now pins twscrape `725ff165efde87cde63010739c5fe281663a50ed` with bounded bootstrap caching and terminal-error preservation. See `docs/SESSION_HANDOFF.md` for the separately verified local deployment; do not infer deployment from package metadata.
- Automation development adds message history, target/topic routing, quiet hours, digests, alerts and AI usage. New outbox state uses version 3; older deployments must not read it. These features and the audit fixes were deployed locally as `0.3.0-beta.2` and are included in the cumulative `0.3.0-beta.3` GitHub prerelease. See `docs/AUTOMATION.md`.
- twscrape integration is implemented and authenticated live-validated; v2 has taken over the local production instance. twscrape is the only collector; removed first-generation executables, dependencies and routes must not be restored. Read docs/VERIFICATION.md for tested limits.
- Preserve Node UI, authentication, scheduling, durable outbox, and their safety properties unless the task explicitly changes them.
- Keep current facts, proposals, implemented behavior, and validation results distinct in documentation.

## Isolation

- Work in this repository for second-generation changes. `/www/tweet-watcher` is first-generation production; `/www/tweet-watcher-v1-dev` is its separate development clone.
- Do not copy production runtime data, credentials, session secrets, account databases, dependencies, or backups into this repository.
- Collection and Telegram delivery are disabled by default. Configuration changes and test endpoints must respect the process-level controls.
- Use synthetic data and offline probes for ordinary development. Live collection, message delivery, service deployment, and production migration are separate tasks; follow the user's actual authorization and do not ask again for work already authorized.

## Implementation and validation

- Install Node dependencies with `npm ci --ignore-scripts` and run `npm test` for runtime changes. Run focused regression coverage when suitable; documentation-only changes need link/content checks, not an application restart.
- Fail closed on malformed pages, partial responses, persistence failures, and unknown coverage. Do not advance a checkpoint before the complete page evidence is safely stored.
- Use string IDs at the Python/Node boundary and preserve repost, quote, reply, and edit relationships.
- Do not present upstream test success or synthetic probes as proof of authenticated live collection.
- Pin collector sources and dependencies; restrict credential scope, redirects, diagnostics, and telemetry when the Python integration is added.
- Never print, commit, or put real credentials or unredacted sensitive responses in reports and fixtures.
- Preserve MIT attribution and legacy history. Record source commits when porting fixes between generations.
