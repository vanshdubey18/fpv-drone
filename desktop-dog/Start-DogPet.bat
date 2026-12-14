@echo off
rem Double-click to run Desktop Dog from source (needs Node.js from https://nodejs.org).
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, one moment...
  call npm install
)
call npm start
