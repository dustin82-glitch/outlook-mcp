/**
 * Runs actions against the classic Outlook desktop app through PowerShell + COM.
 * No Azure app registration or Graph consent is involved: it uses the Outlook
 * profile that is already signed in on this PC.
 */
const { spawn } = require('child_process');
const path = require('path');

const SCRIPT_PATH = path.join(__dirname, 'outlook.ps1');
const TIMEOUT_MS = Number(process.env.OUTLOOK_DESKTOP_TIMEOUT_MS || 120000);

// Reads the UTF-8 JSON input (base64 on stdin, so non-ASCII text survives the
// console code page), then dot-sources outlook.ps1, which writes one JSON line.
const BOOTSTRAP = [
  "$ErrorActionPreference = 'Stop'",
  '$Action = $env:OUTLOOK_MCP_ACTION',
  '$InputJson = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()))',
  '. ([ScriptBlock]::Create([IO.File]::ReadAllText($env:OUTLOOK_MCP_SCRIPT)))'
].join('; ');

function parseOutput(stdout) {
  const text = stdout.replace(/^\uFEFF/, '').trim();
  const start = text.indexOf('{');
  if (start === -1) throw new Error(`No JSON in PowerShell output: ${text.slice(0, 500)}`);
  return JSON.parse(text.slice(start));
}

function runOutlookAction(action, args = {}, { spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32' && spawnFn === spawn) {
      reject(new Error('The Outlook desktop server only runs on Windows with classic Outlook installed.'));
      return;
    }

    const child = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', BOOTSTRAP], {
      env: { ...process.env, OUTLOOK_MCP_ACTION: action, OUTLOOK_MCP_SCRIPT: SCRIPT_PATH },
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Outlook did not respond within ${TIMEOUT_MS / 1000}s. Is classic Outlook open and not showing a dialog?`));
    }, TIMEOUT_MS);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('close', () => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = parseOutput(stdout);
      } catch (e) {
        reject(new Error(`${e.message}${stderr ? `\n${stderr.slice(0, 1000)}` : ''}`));
        return;
      }
      if (parsed.ok) resolve(parsed.result);
      else reject(new Error(parsed.error || 'Unknown Outlook error'));
    });

    child.stdin.end(Buffer.from(JSON.stringify(args), 'utf8').toString('base64'));
  });
}

module.exports = { runOutlookAction, parseOutput, BOOTSTRAP };
