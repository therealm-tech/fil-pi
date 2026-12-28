#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/release.sh app (<version> | --major | --minor | --patch) [--dry-run]

Cut a fil-pi release: set its version in package.json and package-lock.json,
and in the install command of README.md, commit, create the annotated tag
v<version>, then ask before pushing both. When no file changes, skip the
commit and tag HEAD. Pushing the tag starts the release workflow, which
publishes the GitHub release.

The first argument names the artefact: app, the extension. This repository has
no chart.

Then exactly one of:
  <version>   semver, without the leading v. A pre-release version (with a
              `-`) leaves README.md alone and gets no GitHub release.
  --major     Bump the major version of package.json: 1.3.2 -> 2.0.0.
  --minor     Bump the minor version of package.json: 1.3.2 -> 1.4.0.
  --patch     Bump the patch version of package.json: 1.3.2 -> 1.3.3.
A bump flag needs a stable version in package.json: from a pre-release, give
the version.

Options:
  --dry-run   Print what would change, then stop. Changes nothing.
  -h, --help  Show this help.

Examples:
  scripts/release.sh app --minor
  scripts/release.sh app --patch --dry-run
  scripts/release.sh app 0.3.0-rc.1
EOF
}

die() {
  echo "release: $*" >&2
  exit 1
}

usage_error() {
  usage >&2
  echo >&2
  die "$@"
}

case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
  app) shift ;;
  chart) usage_error "this repository has no chart: release the extension with scripts/release.sh app" ;;
  "") usage_error "missing the artefact: scripts/release.sh app" ;;
  *) usage_error "unknown artefact $1: scripts/release.sh app" ;;
esac

dry_run=false
version=""
bump=""
while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    --dry-run) dry_run=true ;;
    --major | --minor | --patch)
      [ -z "$bump" ] || usage_error "one bump flag only"
      bump="${1#--}"
      ;;
    -*) usage_error "unknown option $1" ;;
    *)
      [ -z "$version" ] || usage_error "one version only"
      version="$1"
      ;;
  esac
  shift
done

if [ -n "$version" ] && [ -n "$bump" ]; then
  usage_error "give a version or a bump flag, not both"
fi
[ -n "$version" ] || [ -n "$bump" ] \
  || usage_error "missing the version or a bump flag: --major, --minor or --patch"
semver='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
[ -z "$version" ] || [[ "$version" =~ $semver ]] \
  || usage_error "${version} is not a semver version such as 1.2.3 or 1.2.3-rc.1"

cd "$(git rev-parse --show-toplevel)"

command -v npm > /dev/null || die "npm is missing: run mise install"

current="$(npm pkg get version | tr -d '"')"
if [ -n "$bump" ]; then
  [[ "$current" =~ $semver ]] || die "package.json says ${current}, which is not semver"
  [ -z "${BASH_REMATCH[4]}" ] \
    || die "package.json is at the pre-release ${current}: give the version to release instead of --${bump}"
  major="${BASH_REMATCH[1]}" minor="${BASH_REMATCH[2]}" patch="${BASH_REMATCH[3]}"
  case "$bump" in
    major) version="$((major + 1)).0.0" ;;
    minor) version="${major}.$((minor + 1)).0" ;;
    patch) version="${major}.${minor}.$((patch + 1))" ;;
  esac
fi

tag="v${version}"
branch="main"

[ -z "$(git status --porcelain)" ] || die "the working tree is not clean: commit or stash first"
[ "$(git rev-parse --abbrev-ref HEAD)" = "$branch" ] || die "releases are cut from ${branch}: git switch ${branch}"
git fetch --quiet --tags origin "$branch"
[ "$(git rev-list --count "HEAD..origin/${branch}")" -eq 0 ] \
  || die "${branch} is behind origin/${branch}: git pull --ff-only"
! git rev-parse --quiet --verify "refs/tags/${tag}" > /dev/null || die "tag ${tag} already exists"

install="pi install git:github.com/therealm-tech/fil-pi"
installed="$(grep -E "^${install}(@v[^ ]+)?$" README.md)" \
  || die "README.md has no install command '${install}'"
[ "$(wc -l <<< "$installed")" -eq 1 ] || die "README.md has several install commands"

readme=false
if [[ "$version" != *-* ]] && [ "$installed" != "${install}@${tag}" ]; then
  readme=true
fi
manifest=false
[ "$current" = "$version" ] || manifest=true

subject="release ${version}"
if [ "$manifest" = true ]; then
  echo "version: ${current} -> ${version}"
else
  echo "version: ${version} (already in package.json)"
fi
if [ "$readme" = true ]; then
  echo "readme:  ${installed} -> ${install}@${tag}"
else
  echo "readme:  unchanged"
fi
if [ "$manifest" = true ] || [ "$readme" = true ]; then
  echo "commit:  ${subject}"
else
  echo "commit:  none, tagging HEAD"
fi
echo "tag:     ${tag}"

if [ "$dry_run" = true ]; then
  exit 0
fi

if [ "$manifest" = true ]; then
  npm version "$version" --no-git-tag-version > /dev/null
  git add package.json package-lock.json
fi
if [ "$readme" = true ]; then
  # Through a variable: `sed -i` takes different arguments on macOS and Linux.
  updated="$(sed "s|^${installed}\$|${install}@${tag}|" README.md)"
  printf '%s\n' "$updated" > README.md
  git add README.md
fi
if [ "$manifest" = true ] || [ "$readme" = true ]; then
  git commit --quiet --message "$subject"
fi
git tag --annotate "$tag" --message "fil-pi ${version}"

push=(git push --atomic origin "$branch" "$tag")
if [ ! -t 0 ]; then
  echo "No terminal: not pushing. Publish with: ${push[*]}"
  exit 0
fi
printf 'push %s and %s to origin? this publishes the release. [y/N] ' "$branch" "$tag"
read -r reply
case "$reply" in
  y | Y | yes) "${push[@]}" ;;
  *) echo "Not pushed. Publish with: ${push[*]}" ;;
esac
