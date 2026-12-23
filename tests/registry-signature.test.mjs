import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { signRegistry, verifyRegistry } from '../scripts/registry-signature.mjs';

function keys() {
  return generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
}
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'registry-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, 'dist'));
  const zip = Buffer.from('example bytes');
  const download = 'dist/demo-1.zip';
  const entry = { id: 'demo', versions: [{ download, size: zip.length, sha256: createHash('sha256').update(zip).digest('hex') }] };
  const json = JSON.stringify({ schemaVersion: 1, plugins: [entry] });
  writeFileSync(join(directory, 'registry.json'), json);
  writeFileSync(join(directory, download), zip);
  return { directory, json, download };
}

test('detached registry signature requires a trusted public key and matching package bytes', t => {
  const { directory, json, download } = fixture(t);
  const { publicKey, privateKey } = keys();
  assert.throws(() => verifyRegistry(directory, publicKey), /ENOENT/);
  assert.throws(() => signRegistry(directory, privateKey, keys().publicKey), /不匹配/);
  signRegistry(directory, privateKey, publicKey);
  assert.equal(verifyRegistry(directory, publicKey), 1);
  assert.throws(() => verifyRegistry(directory, keys().publicKey), /不匹配/);
  writeFileSync(join(directory, 'registry.json'), json + '\n');
  assert.throws(() => verifyRegistry(directory, publicKey), /不匹配/);
  writeFileSync(join(directory, 'registry.json'), json);
  writeFileSync(join(directory, download), 'changed bytes');
  assert.throws(() => verifyRegistry(directory, publicKey), /插件包/);
});

test('release step stops when only one key is configured and verifies signed output', t => {
  const { directory } = fixture(t);
  const { publicKey, privateKey } = keys();
  const keyPath = join(directory, 'public.pem');
  const run = key => spawnSync(process.execPath, ['scripts/registry-signature.mjs', 'publish', directory, keyPath],
    { env: { WEAVE_REGISTRY_SIGNING_KEY: key }, encoding: 'utf8' });
  assert.match(run('').stderr, /未签名/);
  assert.notEqual(run(privateKey).status, 0);
  writeFileSync(keyPath, publicKey);
  assert.notEqual(run('').status, 0);
  assert.equal(run(privateKey).status, 0);
  assert.equal(verifyRegistry(directory, publicKey), 1);
});

test('published disclosures follow extension permissions and match the packaged descriptions', () => {
  const json = file => JSON.parse(readFileSync(file, 'utf8'));
  const registry = json('registry.json');
  for (const name of ['task-board', 'notes-library', 'keep-awake', 'excalidraw']) {
    const { access } = registry.plugins.find(plugin => plugin.id === 'studio.' + name);
    const { permissions } = json('packages/' + name + '/extension/pi-studio.extension.json');
    assert.deepEqual(access, { ...json('packages/' + name + '/access.json'), host: permissions });
    assert.equal(Boolean(access.administrator), name === 'keep-awake');
  }
});
