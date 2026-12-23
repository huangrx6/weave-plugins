// Sign the exact registry bytes. Trust is supplied independently by the caller,
// never by a key bundled with a downloaded registry.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function verifyPackages(directory, bytes) {
  const { plugins, schemaVersion } = JSON.parse(bytes);
  if (schemaVersion !== 1 || !Array.isArray(plugins) || !plugins.length) throw new Error('无效的注册表');
  let count = 0;
  const seen = new Set();
  for (const plugin of plugins) {
    if (!plugin.versions?.length || seen.has(plugin.id)) throw new Error('缺少版本或重复的插件');
    seen.add(plugin.id);
    for (const { download, sha256, size } of plugin.versions) {
      if (typeof download !== 'string' || !/^dist\/[a-zA-Z0-9_.+-]+\.zip$/.test(download)) throw new Error('无效的插件包路径');
      const zip = readFileSync(join(directory, download));
      if (zip.length !== size || createHash('sha256').update(zip).digest('hex') !== sha256) {
        throw new Error('插件包与注册表不符 ' + download);
      }
      count++;
    }
  }
  return count;
}

function checkSignature(bytes, signature, publicPem) {
  const key = createPublicKey(publicPem);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, bytes, key, signature)) {
    throw new Error('注册表签名与指定的发布公钥不匹配');
  }
}

export function signRegistry(directory, privatePem, publicPem) {
  const key = createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('发布签名需要 Ed25519 密钥');
  const bytes = readFileSync(join(directory, 'registry.json'));
  const signature = sign(null, bytes, key);
  checkSignature(bytes, signature, publicPem);
  verifyPackages(directory, bytes);
  writeFileSync(join(directory, 'registry.json.sig'), signature, { flag: 'wx' });
}

export function verifyRegistry(directory, publicPem) {
  const bytes = readFileSync(join(directory, 'registry.json'));
  checkSignature(bytes, readFileSync(join(directory, 'registry.json.sig')), publicPem);
  return verifyPackages(directory, bytes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , command, directory = 'site', pinned = 'registry-public.pem'] = process.argv;
  if (command === 'publish' && !existsSync(pinned) && !process.env.WEAVE_REGISTRY_SIGNING_KEY) {
    console.warn('::warning::未设置发布公钥，当前注册表未签名');
  } else {
    const publicPem = readFileSync(pinned);
    if (command === 'publish' || command === 'sign') {
      if (!process.env.WEAVE_REGISTRY_SIGNING_KEY) throw new Error('未配置发布签名密钥，已停止发布');
      signRegistry(directory, process.env.WEAVE_REGISTRY_SIGNING_KEY, publicPem);
    } else if (command !== 'verify') throw new Error('用法：node scripts/registry-signature.mjs sign|verify [目录] [可信公钥路径]');
    console.log('注册表签名与插件包校验通过，共', verifyRegistry(directory, publicPem), '个包');
  }
}
