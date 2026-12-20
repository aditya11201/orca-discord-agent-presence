# Agent Presence for Discord

Show your [Orca](https://github.com/stablyai/orca) agents in Discord Rich Presence — with live agent activity, dynamic artwork and optional workspace context.

<!-- These are artwork assets, not screenshots of Discord. -->
<p align="center">
  <img src="assets/omp-tetris-transparent.webp" alt="Animated Oh My Pi logo" width="100">
  <img src="assets/opencode-wave.webp" alt="Optional animated OpenCode logo" width="100">
  <img src="assets/claude-working.gif" alt="Optional animated working badge" width="100">
</p>

Example presence while an agent is working (illustrative, not a Discord screenshot):

```text
Oh My Pi (OMP)
Vibing · 2/5 working · 1 blocked
00:14 elapsed
```

OpenCode animation and the working badge are optional overrides.

[Preview](#preview) · [Quick start](#quick-start) · [Features](#features) · [Privacy](#privacy) · [Configuration](#configuration) · [Troubleshooting](#troubleshooting)

## Preview

These images are illustrations rendered from the plugin's own output with sample data. They are not screenshots of Discord. Independent community plugin, not affiliated with or endorsed by Discord or Orca.

![Agent Presence for Discord: title, tagline and a sample Playing card showing a project with several agents working.](assets/marketplace/cover.png)

| Screenshot | Image |
| --- | --- |
| Idle | ![An idle Discord presence card with the project name, an Idle line and the default logo, and no timer.](assets/marketplace/screenshot-1-idle.png) |
| Working with progress | ![A Discord Rich Presence card while Claude Code is working: project name, the progress label Running command, and an elapsed timer.](assets/marketplace/screenshot-2-working.png) |
| Several agents | ![A Discord Rich Presence card for several agents: two working and one blocked, all in one workspace, with an elapsed timer.](assets/marketplace/screenshot-3-multi-agent.png) |
| Privacy levels | ![Two Discord Rich Presence cards from the same state, labeled Full privacy and Minimal privacy: full shows the project and progress, minimal hides them.](assets/marketplace/screenshot-4-privacy.png) |
| Commands | ![A plain list of the six Discord Presence commands: toggle, privacy level, header, agent logo, reconnect and connection status.](assets/marketplace/screenshot-5-commands.png) |

Card text in each state (copied from the plugin's output):

| State | Line 1 (details) | Line 2 (state) | Timer |
| --- | --- | --- | --- |
| Idle | demo project | Idle · agent ready | none |
| Working with progress | Claude Code - demo project | In the flow · 1/1 working · Running command | 12:34 |
| Several agents | AI Agent | In the flow · 2/3 working · 1 blocked · in demo-project | 12:34 |
| Minimal privacy | Claude Code | In the flow · 1/1 working | 12:34 |

## Quick start

**Requirements:** Orca `>=1.4.246` (declared minimum), and Discord desktop running where the Orca worker can access its local IPC socket. The browser client alone is not sufficient. No Discord Developer Portal setup is required with the built-in application ID.

Enable plugins in Orca's Settings → Plugins, then install the latest release:

```bash
orca plugin install aditya11201/orca-discord-agent-presence
```

If your CLI uses the newer source syntax, see the [upstream plugin authoring guide](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md). Review the requested access and approve the plugin in Orca. If the CLI reports that approval is required, follow its review and approval instructions rather than bypassing them.

Open the Orca command palette and run **Discord Presence: Show Connection Status**. Start an agent and check your Discord profile. Presence is enabled by default with `minimal` privacy. Use **Discord Presence: Reconnect** if the connection fails.

> **Version note:** versions restart at 0.1.0 in this repository. The install command picks the newest `vX.Y.Z` release.

See [installation and updates](docs/installation.md) for version details and development installation.

## Features

- **Agent presence:** follow the latest identified agent and its artwork.
- **Fleet activity:** display working, waiting and blocked counts with rotating working labels.
- **Workspace context:** include the focused workspace at `full` privacy.
- **Agent progress:** optionally publish the current tool at `full` privacy for OMP, OpenCode and Claude Code.
- **Privacy controls:** select `minimal`, `full` or `off`.
- **Custom artwork:** configure agent images and an optional working badge.
- **Elapsed time:** persist the timer across worker and agent changes. It may also survive an Orca restart, so it is not a reliable measure of the current app session.

### Supported agent artwork and progress

This table describes built-in mappings, not a live-tested provider support guarantee.

| Agent | Artwork | Progress at `full` |
| --- | --- | --- |
| Oh My Pi (OMP) | Animated custom image | Intent label |
| OpenCode / OpenCode 2 | Upstream image | Tool title |
| Claude Code | Custom image | Tool label (Bash, Read, Edit, Write, Grep, Glob) |
| OpenClaude | Upstream image | — |
| Antigravity | Custom image | — |
| Other identified agents | Fallback | — |

Structured Orca chat and bot identities are resolved through the Orca CLI. A selected bot can display its name at `full` privacy. Provider progress depends on available local metadata and falls back to ordinary activity when unavailable.

Progress labels on the card are cut to 40 characters. A longer label ends in `...`.

## Privacy

Privacy defaults to **`minimal`**, which suppresses automatically resolved workspace, branch, bot and progress information.

| Level | What Discord may receive |
| --- | --- |
| `minimal` (default) | Agent identity, configured header, fleet counts, rotating activity labels, artwork and elapsed time |
| `full` | The above plus focused workspace, conditional busy workspace names, branch information (template or fallback), and provider progress; bot names may also be published |
| `off` | Presence is cleared |

Custom headers, artwork URLs and tooltip text are not automatically redacted. Tool titles and intent labels may contain confidential task or environment names. Use `minimal` if they should not be public.

The plugin reads local metadata to build presence; privacy controls restrict what is published, not all local processing. Raw prompts, assistant messages, tool inputs and outputs are not deliberately copied into the presence payload. The worker uses local Discord IPC; image URLs may be fetched by Discord.

See [privacy and permissions](docs/privacy.md) for the exact data sources and capability scope.

## Commands

Open the Orca command palette and search for **Discord Presence**.

| Command | Effect |
| --- | --- |
| Toggle | Enable or disable publishing |
| Cycle Privacy Level | Cycle `full` → `minimal` → `off` |
| Set Header | Cycle header presets; accepts a custom argument if the host supplies one |
| Toggle Agent Logo | Switch between the latest agent image and the configured fixed image |
| Reconnect | Re-establish the connection and publish when enabled |
| Show Connection Status | Report connection, selected logo, privacy and diagnostic information |

Commands that change settings persist those settings when storage access is available. You can assign your own shortcuts in Settings → Shortcuts → Plugins.

## Configuration

All settings have defaults. For example:

```json
{
  "enabled": true,
  "privacy": "minimal",
  "header": "{agent}",
  "dynamicAgentImage": true
}
```

Use the command palette for everyday changes. Edit the plugin settings file for custom headers, images, badges or your own Discord application ID. See the [configuration guide](docs/configuration.md) for paths, all settings and artwork examples.

## Compatibility and limitations

- The manifest declares Orca `>=1.4.246`; the recorded compatibility baseline is historical (`1.4.192`, manifest v1), not a live verification of v2.
- Presence may disappear when Orca stops an inactive worker. New agent events can restart it; use Reconnect when necessary.
- Focus and progress are refreshed periodically, so changes may not appear immediately.
- Local IPC discovery includes Windows named pipes and Unix sockets, including common Linux sandbox locations. End-to-end compatibility across platforms is not established by the Ubuntu CI job.
- Agent metadata and the worker lifecycle depend on Orca internals that may change.

See [compatibility details](docs/compatibility.md) and [architecture](docs/architecture.md).

## Troubleshooting

| Symptom | First action |
| --- | --- |
| No Discord activity | Start Discord desktop; run Show Connection Status |
| Disconnected or quiet fleet | Run Reconnect |
| Wrong or fixed artwork | Check Toggle Agent Logo and `dynamicAgentImage` |
| Missing workspace or progress | Check privacy and agent support |

See the [troubleshooting guide](docs/troubleshooting.md) for diagnostic steps.

## Documentation and contributing

- [Installation and updates](docs/installation.md)
- [Configuration](docs/configuration.md)
- [Privacy and permissions](docs/privacy.md)
- [Compatibility](docs/compatibility.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Architecture](docs/architecture.md)
- [Contributing](CONTRIBUTING.md) and [release process](docs/releasing.md)

Report reproducible problems through [GitHub Issues](https://github.com/aditya11201/orca-discord-agent-presence/issues). Remove sensitive workspace names, paths, tool titles and other private data from logs or screenshots before sharing them.

## License and attribution

MIT — see [LICENSE](LICENSE). Maintained by [aditya11201](https://github.com/aditya11201), based on [Lutica_CANARD's Orca Discord Presence](https://github.com/LuticaCANARD/orca-discord-presence). The original copyright © 2026 Lutica_CANARD and MIT license are retained.
