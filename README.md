# fil-pi

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/therealm-tech/fil-pi/badge)](https://scorecard.dev/viewer/?uri=github.com/therealm-tech/fil-pi)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18918/badge)](https://www.bestpractices.dev/projects/18918)

[Pi](https://pi.dev) extension that lets fil recognise Pi sessions and record the pull requests they
open.

## Description

fil is an MCP server that groups coding-agent sessions by topic. On its own it does not know which
Pi session calls it, so that session cannot join a topic, and its pull requests are not recorded.

With this extension:

- a Pi session can join a topic, and keeps its place in it when it is resumed;
- a pull request opened with `gh pr create`, or a merge request opened with `glab mr create`, joins
  the topic of the session by itself.

With herdr and its Pi integration, fil also lists Pi sessions, gives them messages, and reopens them
with their conversation. See the [limitations](ARCHITECTURE.md#limitations).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and the reasoning behind it.

## Getting started

### Prerequisites

- macOS or Linux.
- Pi ≥ 1.12.0.
- `fil`, whose repository is private, on the `PATH` Pi starts with.
- With [herdr](https://herdr.dev), its Pi integration: `herdr integration install pi`.

### Installation

```sh
pi install git:github.com/therealm-tech/fil-pi@v0.1.0
```

An extension installed from a tag stays on it: to upgrade, install the tag of a later
[release](https://github.com/therealm-tech/fil-pi/releases).

If fil was already declared to Pi, remove it: that entry would win over the extension, and its
sessions would go unrecognised.

```sh
pi mcp remove fil
```

### Configuration

The extension has no setting. fil reads its own variables from the environment Pi starts in, so
export them in your shell profile, with the values your other agents give fil:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `FIL_BACKEND` | no | `none` | What displays the sessions: `herdr`, or `none` |
| `FIL_SCOPES` | no | — | Directories whose topics are kept apart, as `name=directory`, separated by commas |
| `FIL_DATABASE` | no | `~/.local/share/fil/fil.db` | Database shared by all your sessions |

With another database or other scopes than your other agents, a Pi session does not see their topics.

### Usage

Start Pi, and check that `/mcp` lists `fil` as connected. Then ask, in the session:

- "Which topics do I have?"
- "Put this session in the SBOM rollout topic."
- "Where are the pull requests of this topic?"

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Apache-2.0 — see [LICENSE](LICENSE).
