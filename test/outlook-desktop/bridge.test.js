const { EventEmitter } = require('events');
const { runOutlookAction, parseOutput } = require('../../outlook-desktop/bridge');

function fakeSpawn(stdoutText, { stderrText = '' } = {}) {
  const calls = [];
  const spawnFn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.stderr.setEncoding = () => {};
    child.kill = () => {};
    child.stdin = {
      end: data => {
        calls.push({ cmd, args, opts, stdin: data });
        setImmediate(() => {
          child.stdout.emit('data', stdoutText);
          if (stderrText) child.stderr.emit('data', stderrText);
          child.emit('close', 0);
        });
      }
    };
    return child;
  };
  return { spawnFn, calls };
}

describe('outlook desktop bridge', () => {
  test('passes action via env and args as base64 UTF-8 JSON on stdin', async () => {
    const { spawnFn, calls } = fakeSpawn('{"ok":true,"result":{"n":1}}');
    const result = await runOutlookAction('list-emails', { query: 'café' }, { spawnFn });
    expect(result).toEqual({ n: 1 });
    expect(calls[0].cmd).toBe('powershell.exe');
    expect(calls[0].args).toContain('-NoProfile');
    expect(calls[0].opts.env.OUTLOOK_MCP_ACTION).toBe('list-emails');
    expect(calls[0].opts.env.OUTLOOK_MCP_SCRIPT).toMatch(/outlook\.ps1$/);
    const decoded = JSON.parse(Buffer.from(calls[0].stdin, 'base64').toString('utf8'));
    expect(decoded).toEqual({ query: 'café' });
  });

  test('rejects with the Outlook error message', async () => {
    const { spawnFn } = fakeSpawn('{"ok":false,"error":"Folder \'x\' not found."}');
    await expect(runOutlookAction('list-emails', {}, { spawnFn })).rejects.toThrow("Folder 'x' not found.");
  });

  test('reports non-JSON output with stderr', async () => {
    const { spawnFn } = fakeSpawn('', { stderrText: 'ScriptBlock creation is not allowed' });
    await expect(runOutlookAction('whoami', {}, { spawnFn })).rejects.toThrow(/ScriptBlock creation/);
  });

  test('parseOutput strips a BOM and leading noise', () => {
    expect(parseOutput('\uFEFFwarning\n{"ok":true,"result":1}')).toEqual({ ok: true, result: 1 });
  });
});
