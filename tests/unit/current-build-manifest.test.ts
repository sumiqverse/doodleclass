import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const resolver = resolve('scripts/resolve-current-build.ps1'), writer = resolve('scripts/write-current-build.mjs');
const relativeExe = 'release/teaching refinement/win-unpacked/DoodleClass.exe';
const roots: string[] = [];
let fixture: string, fixtureRoot: string, sha256: string;
const version = process.versions.node;
function project() {
  const root = mkdtempSync(join(tmpdir(), 'DoodleClass build ')); roots.push(root);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }));
  const target = join(root, relativeExe); mkdirSync(dirname(target), { recursive: true }); linkSync(fixture, target);
  return { root, target, local: join(root, 'Local App Data') };
}
function manifest(root: string, override = {}) {
  writeFileSync(join(root, 'release/current-build.json'), JSON.stringify({ version, relativeExe, sha256, ...override }));
}
function runResolver(root: string, local: string) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resolver, '-ProjectRoot', root, '-LocalAppData', local, '-ResolveOnly'], { encoding: 'utf8', windowsHide: true });
}
function runWriter(root: string) {
  return spawnSync(process.execPath, [writer, '--root', root, '--relative-exe', relativeExe], { encoding: 'utf8', windowsHide: true });
}

describe.skipIf(process.platform !== 'win32')('verified current-build launcher', () => {
  beforeAll(() => {
    fixtureRoot = mkdtempSync(join(tmpdir(), 'DoodleClass PE fixture ')); fixture = join(fixtureRoot, 'packaged.exe');
    // A real Windows PE version resource, not a text file or a mocked version reader.
    copyFileSync(process.execPath, fixture); sha256 = createHash('sha256').update(readFileSync(fixture)).digest('hex');
  });
  afterAll(() => { for (const root of [...roots, fixtureRoot]) rmSync(root, { recursive: true, force: true }); });
  it('uses the installed application when no project build has been selected', () => {
    const { root, local } = project(); const installed = join(local, 'Programs/DoodleClass/DoodleClass.exe');
    mkdirSync(dirname(installed), { recursive: true }); linkSync(fixture, installed);

    const result = runResolver(root, local);
    expect(result.status, result.stderr).toBe(0); expect(result.stdout.trim()).toBe(installed);
  });
  it('chooses a verified selected project build even when an older installation exists', () => {
    const {root,target,local}=project();manifest(root);
    const installed=join(local,'Programs/DoodleClass/DoodleClass.exe');mkdirSync(dirname(installed),{recursive:true});linkSync(fixture,installed);
    const result=runResolver(root,local);expect(result.status,result.stderr).toBe(0);expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(target));
    writeFileSync(join(root,'release/current-build.json'),'{broken');
    expect(runResolver(root,local).status).not.toBe(0);
  });
  it('selects only the canonical manifest target when several older packages exist', () => {
    const { root, target, local } = project(); manifest(root);
    for (const folder of ['visual-refinement', 'startup-fix', 'old']) {
      const older = join(root, 'release', folder, 'win-unpacked/DoodleClass.exe'); mkdirSync(dirname(older), { recursive: true }); linkSync(fixture, older);
    }
    const result = runResolver(root, local);
    expect(result.status, result.stderr).toBe(0); expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(target));
  });
  it('resolves the default project root from the script location in Windows PowerShell', () => {
    const { root, target, local } = project(); manifest(root);
    const scripts = join(root, 'scripts'); mkdirSync(scripts);
    const copiedResolver = join(scripts, 'resolve-current-build.ps1'); copyFileSync(resolver, copiedResolver);
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', copiedResolver, '-LocalAppData', local, '-ResolveOnly'], { encoding: 'utf8', windowsHide: true });
    expect(result.status, result.stderr).toBe(0); expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(target));
  });
  it('refuses historical fallback without a manifest and explains how to recover', () => {
    const { root, local } = project(); const result = runResolver(root, local);
    expect(result.status).not.toBe(0); expect(result.stderr).toMatch(/manifest|current-build/i); expect(result.stderr).toMatch(/npm run package/i);
  });
  it.each([
    ['path escape', { relativeExe: '../DoodleClass.exe' }],
    ['absolute path', { relativeExe: 'C:/Windows/DoodleClass.exe' }],
    ['non-release path', { relativeExe: 'downloads/win-unpacked/DoodleClass.exe' }],
    ['hash mismatch', { sha256: '0'.repeat(64) }],
    ['version mismatch', { version: '1.2.3' }],
    ['invalid schema', { unexpected: true }],
  ])('refuses %s in the manifest', (_, invalid) => {
    const { root, local } = project(); manifest(root, invalid); const result = runResolver(root, local);
    expect(result.status).not.toBe(0); expect(result.stderr).toMatch(/npm run package/i);
  });
  it('refuses a removed target', () => {
    const { root, target, local } = project(); manifest(root); rmSync(target);
    const result = runResolver(root, local); expect(result.status).not.toBe(0); expect(result.stderr).toMatch(/missing|not found/i);
  });
  it('checks the actual executable version even when metadata and hash agree', () => {
    const { root, local } = project(); writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '1.2.3' })); manifest(root, { version: '1.2.3' });
    const result = runResolver(root, local); expect(result.status).not.toBe(0); expect(result.stderr).toMatch(/version/i);
  });
  it('rejects a release-directory junction that escapes the project', () => {
    const { root, local } = project(); const other = project();
    const escape = join(root, 'release/escape');
    const result = spawnSync('cmd.exe', ['/c', 'mklink', '/J', escape, join(other.root, 'release/teaching refinement')], { encoding: 'utf8', windowsHide: true });
    expect(result.status, result.stderr).toBe(0);
    manifest(root, { relativeExe: 'release/escape/win-unpacked/DoodleClass.exe' });
    const resolved = runResolver(root, local); expect(resolved.status).not.toBe(0); expect(resolved.stderr).toMatch(/junction|link|reparse/i);
    rmdirSync(escape);
  });
  it('writes a manifest from verified packaged bytes that the real resolver accepts', () => {
    const { root, target, local } = project(); const written = runWriter(root);
    expect(written.status, written.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(root, 'release/current-build.json'), 'utf8'))).toEqual({ version, relativeExe, sha256 });
    const resolved = runResolver(root, local); expect(resolved.status, resolved.stderr).toBe(0); expect(realpathSync.native(resolved.stdout.trim())).toBe(realpathSync.native(target));
  });
  it('returns a failing launcher exit code when no verified build can be selected', () => {
    const { root, local } = project(); mkdirSync(join(root, 'scripts'));
    copyFileSync(resolver, join(root, 'scripts/resolve-current-build.ps1'));
    copyFileSync(resolve('Launch DoodleClass.cmd'), join(root, 'Launch DoodleClass.cmd'));
    const result = spawnSync('cmd.exe', ['/d', '/c', 'call', join(root, 'Launch DoodleClass.cmd')], { cwd: root, env: { ...process.env, LOCALAPPDATA: local }, input: '\r\n', encoding: 'utf8', windowsHide: true });
    expect(result.status).toBe(1); expect(result.stderr).toMatch(/npm run package/i);
  });
  it('leaves the last canonical manifest intact when packaged verification fails', () => {
    const { root } = project(); const path = join(root, 'release/current-build.json'); writeFileSync(path, 'previous verified build');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '1.2.3' }));
    const result = runWriter(root); expect(result.status).not.toBe(0); expect(readFileSync(path, 'utf8')).toBe('previous verified build');
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });
});
