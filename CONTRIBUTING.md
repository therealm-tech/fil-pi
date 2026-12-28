# Contributing

Bug reports and feature requests go to the
[issue tracker](https://github.com/therealm-tech/fil-pi/issues), and vulnerabilities through
[SECURITY.md](SECURITY.md). In short: set up with mise, keep `task lint` and `task test` green, open
a pull request.

## Development setup

Install [mise](https://mise.jdx.dev/installing-mise.html); it installs everything
[`mise.toml`](mise.toml) lists.

```sh
mise trust
```

```sh
mise install
```

```sh
task setup
```

The setup works when `task test` passes. `task --list` shows the other commands.

`task setup` also deploys the agent skills [`pollen.yaml`](pollen.yaml) declares. Add one there,
never in `.claude/skills/`, which is not committed.

## Running the tests

```sh
task test
```

A subset, by name:

```sh
task test -- -t "session id"
```

[`tests/fil.test.ts`](tests/fil.test.ts) runs the real `fil`, at the version `mise.toml` pins, on a
database of its own. The other tests replace it with a script, which only runs on macOS and Linux: on
Windows, run that file alone, as CI does.

```sh
task test -- tests/fil.test.ts
```

`task coverage` measures the coverage, and writes an HTML report to `coverage/`.

New behaviour comes with tests, and a fix with a regression test.

## Pre-commit hooks

`task setup` installs them, and they must pass before a push. The whole repository:

```sh
task lint
```

One hook of [`.pre-commit-config.yaml`](.pre-commit-config.yaml):

```sh
pre-commit run biome --all-files
```

A red hook is a finding: fix it rather than bypass it with `--no-verify` or `SKIP=`, since CI runs
the same hooks. `npx biome check --write` fixes most formatting findings.

## Continuous integration

| Workflow | Purpose | Reproduce locally |
| --- | --- | --- |
| [`quality.yaml`](.github/workflows/quality.yaml) | hooks and tests, those of the real `fil` on Windows too | `task lint`, `task test` |
| [`release.yaml`](.github/workflows/release.yaml) | GitHub release of a tag, see [Releasing](#releasing) | — |
| [`security.yaml`](.github/workflows/security.yaml) | known vulnerabilities and secrets | `trivy fs --scanners vuln,secret .` |
| [`coverage.yaml`](.github/workflows/coverage.yaml) | coverage report, not required | `task coverage` |
| [`scorecard.yaml`](.github/workflows/scorecard.yaml) | OpenSSF Scorecard, on the default branch only | — |
| [`renovate.yaml`](.github/workflows/renovate.yaml) | dependency updates, as [`renovate.json`](renovate.json) says | — |

`security` also runs every day, so it can fail without a change to the code.

Renovate opens its pull requests with the `RENOVATE_TOKEN` secret, because those opened with
`GITHUB_TOKEN` do not trigger the CI. They are read, then merged by hand. An update it holds back only
shows in its log: run the workflow by hand with `dryRun` ticked and `logLevel` set to `debug`.

## Submitting a change

- Imperative, lowercase commit subjects, as in `git log --oneline`; the pull request title follows
  the same style.
- A pull request carries one change, with its tests and documentation, and a green CI.
- It has one label of [`.github/release.yaml`](.github/release.yaml), which sorts it in the release
  notes, and `breaking` on top when users have to change something to upgrade.
- A change that makes an answer in [`.bestpractices.json`](.bestpractices.json) false updates it: the
  OpenSSF Best Practices badge reads that file.

## Releasing

[`scripts/release.sh`](scripts/release.sh), run through `task release`, is the only supported way to
cut a release. From a clean `main`, up to date with `origin`:

```sh
task release -- app --minor
```

`--major` and `--patch` work the same way. An explicit version, such as `0.3.0-rc.1`, is the only way
to cut a pre-release, and to release the version `package.json` already holds. `--dry-run` prints
what would change.

The script sets the version in `package.json`, its lockfile and the install command of the README,
commits and tags, then asks before pushing. The tag is the release: Pi installs the extension from
it. Pushing it starts [`release.yaml`](.github/workflows/release.yaml), which creates the GitHub
release and its notes. A pre-release gets neither the README change nor a GitHub release.
