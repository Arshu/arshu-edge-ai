#!/bin/sh
# Double-click in Finder: runs runArshuLauncherEdgeAI.sh beside this file.
cd "$(dirname "$0")" || exit 1
exec sh ./runArshuLauncherEdgeAI.sh "$@"
