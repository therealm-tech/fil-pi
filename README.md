# fil-pi

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/therealm-tech/fil-pi/badge)](https://scorecard.dev/viewer/?uri=github.com/therealm-tech/fil-pi)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18918/badge)](https://www.bestpractices.dev/projects/18918)

[Pi](https://pi.dev) extension that lets fil recognise Pi sessions and record the pull requests they
open.

## Description

[fil](https://github.com/therealm-tech/fil) is an MCP server that groups coding-agent sessions by
topic. On its own it does not know which Pi session calls it, so that session cannot join a topic,
and its pull requests are not recorded.

With this extension:

- a Pi session can join a topic, and keeps its place in it when it is resumed;
- a Pi session you open yourself is seen by fil under herdr-core, like those fil opens;
- a pull request opened with `gh pr create`, or a merge request opened with `glab mr create`, joins
  the topic of the session by itself;
- a new Pi session starts with the model last selected in its
  [scope](https://github.com/therealm-tech/fil#scopes).

What fil can do beyond that, such as reopening a Pi session or sending it a message, depends on what
displays your sessions: see [its README](https://github.com/therealm-tech/fil#readme).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and the reasoning behind it.

## Getting started

### Prerequisites

- macOS, Linux or Windows.
- Pi ≥ 1.12.0.
- [`fil`](https://github.com/therealm-tech/fil#installation), on the `PATH` Pi starts with.

### Installation

```sh
pi install git:github.com/therealm-tech/fil-pi@v0.3.0
```

An extension installed from a tag stays on it: to upgrade, install the tag of a later
[release](https://github.com/therealm-tech/fil-pi/releases).

If fil was already declared to Pi, remove it: that entry would win over the extension, and its
sessions would go unrecognised.

```sh
pi mcp remove fil
```

### Configuration

Every setting is optional, and goes in `~/.pi/agent/fil.json`:

```json
{
  "backend": "herdr",
  "scopes": {
    "work": "~/work",
    "home": ["~/personal", "~/notes"]
  }
}
```

Each one stands for a [variable of fil](https://github.com/therealm-tech/fil#configuration), whose
documentation gives its values and its default:

| Setting | Variable of fil | Value |
| --- | --- | --- |
| `database` | `FIL_DATABASE` | path, absolute or starting with `~/` |
| `backend` | `FIL_BACKEND` | string |
| `scopes` | `FIL_SCOPES` | object: the directory of each scope, a list of them, or an object, see [Model of a scope](#model-of-a-scope) |
| `logFilter` | `FIL_LOG_FILTER` | string |
| `logFormat` | `FIL_LOG_FORMAT` | string |

A variable set in the environment Pi starts in wins over the file. A change to the file applies to
the next session, or after `/reload`.

Use the values your other agents give fil: with different ones, a Pi session may not see their
topics. Only Pi reads this file: `fil browse` takes the variables from its own environment.

#### Model of a scope

Select a model in Pi, with `/model` for example, and the next new sessions of the same scope start
with it. The directories outside every scope keep Pi's own default.

To choose the model a scope starts with until you select one there, write the scope as an object:

```json
{
  "scopes": {
    "work": {
      "directories": ["~/work", "~/clients"],
      "model": "anthropic/claude-opus-5-6"
    }
  }
}
```

`--model` and `--models` win over the model of the scope, and a session you resume keeps its own. The
last selected models are in `~/.pi/agent/fil-state.json`: delete it to forget them.

### Usage

Start Pi, and check that `/mcp` lists `fil` as connected. Then ask, in the session:

- "Which topics do I have?"
- "Put this session in the SBOM rollout topic."
- "Where are the pull requests of this topic?"

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Apache-2.0 — see [LICENSE](LICENSE).
