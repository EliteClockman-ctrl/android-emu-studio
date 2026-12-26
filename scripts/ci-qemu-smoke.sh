#!/usr/bin/env bash
set -euo pipefail

echo "=== Verifying ADB & boot state ==="
test "$(adb get-state | tr -d '\r')" = "device"
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1"

echo "=== Collecting boot report ==="
{
  echo "serial=$(adb devices | awk 'NR==2{print $1}')"
  echo "ro.build.version.release=$(adb shell getprop ro.build.version.release | tr -d '\r')"
  echo "ro.build.version.sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
  echo "ro.product.model=$(adb shell getprop ro.product.model | tr -d '\r')"
  echo "ro.product.cpu.abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')"
  echo "wm.size=$(adb shell wm size | tr -d '\r')"
} | tee boot-report.log

echo "=== Capturing first boot screenshot ==="
adb exec-out screencap -p > android-first-boot.png
test -s android-first-boot.png
ls -lh android-first-boot.png
