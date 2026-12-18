#!/bin/bash
# usage: run.sh  -- installs the freshly built bundle into the cache, signs it ad hoc, runs it isolated
W=/Users/ankur/Coding-Projects/dadi/thaali/.claude/worktrees/browser-engine
pkill -f "dadi-cef/run/dadi.app" 2>/dev/null; sleep 1
rm -rf ~/Library/Caches/dadi-cef/run/dadi.app; cp -R $W/src-tauri/target/debug/bundle/macos/dadi.app ~/Library/Caches/dadi-cef/run/
rm -f $W/src-tauri/target/debug/bundle/macos/dadi.app.tar.gz*
codesign --force --deep -s - ~/Library/Caches/dadi-cef/run/dadi.app 2>&1 | tail -1
rm -rf /tmp/dadi-home; mkdir -p /tmp/dadi-home
(HOME=/tmp/dadi-home THAALI_MULTI_INSTANCE=1 THAALI_MOCK_KEYCHAIN=1 THAALI_DEBUG_PORT=9333 nohup ~/Library/Caches/dadi-cef/run/dadi.app/Contents/MacOS/thaali > /tmp/dadi-home/run.log 2>&1 &)
sleep 10; curl -s localhost:9333/json/list | grep -E '"(title|url|type)"'
