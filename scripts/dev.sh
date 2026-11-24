#!/usr/bin/env bash

set -euo pipefail
cd "$(dirname "$0")/.."

TMPDIR=`mktemp -d -t cdev-wrangler.XXXXXX`

trap 'rm -r "$TMPDIR" || true' EXIT
trap 'exit 130' INT TERM

# dynamically ignore assets that are too large
cp scripts/.assetsignore.template .assetsignore
find . \( -path '*/.*' -o -name node_modules \) -prune -o -type f -size +25M -print \
	| sed 's|^\./|/|' \
	| while read -r f; do
		echo "Ignoring large file: ${f#/}" >&2
		echo "$f" >> .assetsignore
	done

wrangler dev \
	--config desmos/wrangler.dev.toml \
	--persist-to "$TMPDIR" \
	--port "${PORT:-8787}" \
	"$@"
