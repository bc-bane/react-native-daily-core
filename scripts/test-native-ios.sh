#!/bin/sh
set -eu
cd "$(dirname "$0")/../native/DailyCoreContract"
echo "Compiling Swift contract"
swift build
echo "Running Swift contract tests"
swift test
