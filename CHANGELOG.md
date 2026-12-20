# Changelog

## 0.1.1

- Claude Code now shows a progress label at `full` privacy for the built-in tools Bash, Read, Write, Edit, Grep and Glob. Other tools, including MCP tools, show no label.
- Progress labels are shortened to 40 characters on the status line.
- At `full` privacy with the default header, the project name no longer repeats in the details line when the status line already names the workspace.
- An animated idle logo (512 × 512 WebP, 50 fps, 168 frames, 1,592,860 bytes, one 5400 ms loop) replaces the built-in Orca icon when no agent is active or the agent is unrecognised. It was 10 fps and 331,172 bytes before. The size cap is raised from 716800 to 1835008 bytes (1.75 MiB) on owner request, so the 512000-byte target is no longer met.
- Idle card: the details no longer read `AI Agent -` and the state no longer reads `Fleet idle`. When every agent is done, the details show the project name, the state reads `Idle · agent ready` or `Idle · N agents ready`, and the elapsed timer is hidden. The stored timer is not reset.
- Marketplace listing gets an icon, a cover, five screenshots, and a README preview. All images are rendered from sample data and are not screenshots of Discord.

## 0.1.0 — first release in this repository

- Moved from aditya11201/orca-discord-presence (now archived) to a standalone repository.
  Version numbers restart here; the plugin id `discord-presence` is unchanged.
- Display name is now "Agent Presence for Discord".
- Manifest declares `$schema`, `license` and `homepage`.