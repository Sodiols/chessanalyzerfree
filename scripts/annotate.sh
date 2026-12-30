#!/usr/bin/env bash
# Runs a command. If it fails, the end of its output becomes an annotation, so the reason is readable on the run page
# without opening the log. The exit code is unchanged.
title=$1; shift
log=$(mktemp)
"$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
if [ "$code" -ne 0 ]; then
  text=$(tail -c 3500 "$log" | sed 's/\x1b\[[0-9;]*m//g')
  text=${text//'%'/'%25'}; text=${text//$'\r'/}; text=${text//$'\n'/'%0A'}
  echo "::error title=$title::$text"
fi
exit "$code"
