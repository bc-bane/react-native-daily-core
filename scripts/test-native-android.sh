#!/bin/sh
set -eu
cd "$(dirname "$0")/../native/DailyCoreContract/kotlin"
echo "Compiling and running Kotlin contract tests"
if [ -x ./gradlew ]; then
  ./gradlew test --console=plain
else
  gradle test --console=plain
fi
