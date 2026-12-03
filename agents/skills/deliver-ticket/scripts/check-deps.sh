#!/usr/bin/env bash
# Usage: check-deps.sh <worktree>
# Checks that the node_modules a worktree uses (the main checkout's, through a
# symlink, or its own) matches the worktree's package.json and yarn.lock, for the
# repo root and functions/. Prints one line per problem, or OK; exits 1 on any problem.
# Uses its own missing-package check because `yarn check --verify-tree` reports
# hoisted and aliased packages as wrong or missing.
set -uo pipefail

wt=$(cd "${1:-.}" && pwd) || exit 2
main=$(git -C "$wt" worktree list --porcelain | awk 'NR == 1 { print $2 }')
status=0

for sub in "" /functions; do
    label=${sub:+functions}
    label=${label:-root}
    modules="$wt$sub/node_modules"

    if [ -L "$modules" ]; then
        installed="$main$sub"
        if [ "$(readlink "$modules")" != "$main$sub/node_modules" ]; then
            echo "BAD_LINK $label: $modules points to $(readlink "$modules"), not $main$sub/node_modules"
            status=1
            continue
        fi
        for file in package.json yarn.lock; do
            if ! cmp -s "$main$sub/$file" "$wt$sub/$file"; then
                echo "DIFFERS $label/$file: the worktree's copy differs from the main checkout's"
                status=1
            fi
        done
    elif [ -d "$modules" ]; then
        installed="$wt$sub"
    else
        echo "NO_MODULES $label: $modules does not exist"
        status=1
        continue
    fi

    if ! (cd "$installed" && yarn check --integrity >/dev/null 2>&1); then
        echo "STALE $label: yarn check --integrity fails in $installed"
        status=1
    fi

    missing=$(cd "$installed" && node -e '
        const fs = require("fs");
        const pkg = require("./package.json");
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };
        const installed = (name) => fs.existsSync(`node_modules/${name}/package.json`);
        // Yarn installs a package declared both directly and as an alias
        // ("crypto": "npm:crypto-browserify") once, under the alias name.
        const aliasOf = Object.fromEntries(
            Object.entries(deps)
                .filter(([, spec]) => spec.startsWith("npm:"))
                .map(([alias, spec]) => [spec.slice(4).replace(/(.)@.*$/, "$1"), alias]),
        );
        const missing = Object.keys(deps).filter((name) => !installed(name) && !(aliasOf[name] && installed(aliasOf[name])));
        console.log(missing.join(" "));
    ')
    if [ -n "$missing" ]; then
        echo "MISSING $label: $missing"
        status=1
    fi
done

[ "$status" -eq 0 ] && echo "OK: dependencies in sync"
exit "$status"
