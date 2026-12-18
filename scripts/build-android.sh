#!/usr/bin/env bash
# Compile the Capacitor Android project and copy the debug APK to android/OhMySnaps.apk.
set -euo pipefail
cd "$(dirname "$0")/.."

export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"

if [ ! -f android/local.properties ] && [ -d "$ANDROID_HOME" ]; then
  echo "sdk.dir=$ANDROID_HOME" > android/local.properties
fi

cd android
chmod +x gradlew
./gradlew assembleDebug --no-daemon
cp app/build/outputs/apk/debug/app-debug.apk OhMySnaps.apk

echo "Built android/OhMySnaps.apk ($(du -sh OhMySnaps.apk | cut -f1))"
