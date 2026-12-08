#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/test-native-ios.sh
sh scripts/test-native-android.sh
