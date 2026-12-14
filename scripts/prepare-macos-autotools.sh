#!/usr/bin/env bash
set -euo pipefail

# audiopus_sys 0.1 builds its vendored libopus with autoreconf.
brew install autoconf automake libtool

# Autoreconf expects GNU libtoolize by name. Homebrew puts it in gnubin on macOS.
gnu_bin="$(brew --prefix libtool)/libexec/gnubin"
export PATH="$gnu_bin:$PATH"
printf '%s\n' "$gnu_bin" >> "$GITHUB_PATH"

command -v autoreconf
command -v libtoolize
command -v automake
