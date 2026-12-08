<p align="center">
  <a href="https://github.com/Aretaxia/sandbox-desktop">
    <img src="./assets/prod/logo.svg" width="80" height="80" alt="Sandbox logo" />
  </a>
</p>

<h1 align="center">Sandbox</h1>

<p align="center">An open-source desktop IDE & live Design Mode studio for coding agents.</p>

<p align="center">
  <a href="https://github.com/Aretaxia/sandbox-desktop/releases"><strong>Download</strong></a> ·
  <a href="./docs/README.md">Docs</a>
</p>

Sandbox runs the coding agents on your machine and gives them one fast interface—plus a live **Design Mode** studio (`@sandbox/design`) for visual editing, responsive previews, and direct React/JSX source updates.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, Sandbox can control it.

## What you get

- **Live Design Mode (`@sandbox/design`).** Inspect, edit text/styles, reorder blocks, toggle Blocks vs Freeform drag, and preview responsive viewports—writing clean edits straight back to your React/JSX source.
- **Your subscriptions.** Sandbox does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread, or pair across machines with linked environments.
- **Remote ready.** Connect over your local network, Tailscale, or pairing links.
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request.
- **Open source.** Source code is MIT licensed.

## Install

### Desktop app

Download installers for Windows and macOS from [GitHub Releases](https://github.com/Aretaxia/sandbox-desktop/releases).

### Build from source

See the [development runbook](./docs/operations/00_development.md#first-checkout) and [architecture overview](./docs/internals/01_architecture.md).

```bash
vp install
vp run dev:desktop
```

## Sign in to an agent

Sandbox needs at least one agent that is installed and signed in—for example, [Claude Code](https://claude.com/product/claude-code) (`claude auth login`), [Codex CLI](https://developers.openai.com/codex/cli) (`codex login`), or Antigravity.

## License & Attribution

The source code in this repository is licensed under the [MIT License](./LICENSE).

Sandbox is an independent, unofficial fork based on the MIT-licensed [T3 Code](https://github.com/pingdotgg/t3code) source code, and is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. See [TRADEMARK.md](./TRADEMARK.md) for T3 Tools, Inc.'s trademark policy.
