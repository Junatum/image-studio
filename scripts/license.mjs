// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {cpSync, lstatSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import {frontendRuntime,validateFrontendLock} from './frontend.mjs';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const GPL = 'GPL-3.0-or-later';
const ignoredRoot = new Set(['.git', 'dist', 'node_modules', '.venv', '.DS_Store', '.preview']);
const read = (root, path) => readFileSync(join(root, path), 'utf8');
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const sorted = values => [...values].sort();

function files(root, prefix = '', source = false) {
  const result = [];
  for (const name of readdirSync(join(root, prefix))) {
    if (source && ((!prefix && ignoredRoot.has(name)) ||
        (prefix === 'tests' && name === '__pycache__'))) continue;
    const path = prefix ? `${prefix}/${name}` : name;
    const stat = lstatSync(join(root, path));
    assert(!stat.isSymbolicLink(), `Unreviewed symlink: ${path}`);
    // A local npm install is allowed, but is never authored or packaged source.
    if (source && path === 'frontend/node_modules') {
      assert(stat.isDirectory(), `Invalid dependency cache: ${path}`);
      continue;
    }
    if (stat.isDirectory()) result.push(...files(root, path, source));
    else {
      assert(stat.isFile(), `Unsupported file: ${path}`);
      result.push(path);
    }
  }
  return sorted(result);
}

export function checkLicense(root = rootDir) {
  const policy = JSON.parse(read(root, 'license-policy.json'));
  const pkg = JSON.parse(read(root, 'package.json'));
  const make = read(root, 'Makefile');
  assert.equal(policy.license, GPL);
  assert.equal(pkg.license, GPL);
  assert.match(make, /^PKG_LICENSE:=GPL-3\.0-or-later$/m);
  assert.match(make, /^PKG_LICENSE_FILES:=source\/LICENSE source\/LICENSES\/GPL-3\.0-or-later\.txt$/m);
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  const version = make.match(/^PKG_VERSION:=(.+)$/m)?.[1];
  const release = make.match(/^PKG_RELEASE:=(.+)$/m)?.[1];
  assert.equal(pkg.version, version);
  assert.match(release??'', /^[1-9]\d*$/, 'PKG_RELEASE must be a positive integer');
  // Current baseline: no npm dependencies, no alternative package manager metadata.
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies',
    'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies',
    'overrides', 'resolutions', 'workspaces', 'packageManager']) {
    assert(!Object.hasOwn(pkg, key), `Unreviewed npm dependency metadata: ${key}`);
  }
  assert.deepEqual(JSON.parse(read(root,'frontend/package.json')),policy.frontendManifest,'Unreviewed frontend dependency metadata');
  validateFrontendLock(JSON.parse(read(root,'frontend/package-lock.json')),policy.frontendManifest);
  assert.deepEqual(policy.systemDependencies, [{name: 'uhttpd', license: 'ISC', version: null}]);
  assert.deepEqual([...make.matchAll(/^\s*DEPENDS\s*[:+?]?=\s*(.*?)\s*$/gm)].map(m => m[1]), ['+uhttpd']);
  assert.deepEqual(policy.testRequirements, ['playwright==1.57.0', 'Pillow==12.3.0']);
  assert.deepEqual(read(root, 'tests/requirements.txt').trim().split(/\r?\n/), policy.testRequirements);
  const sourcePaths = files(root, '', true);
  // npm install may generate a root lockfile even when no packages are installed.
  // Validate it before excluding this optional, generated metadata from the archive.
  if (sourcePaths.includes('package-lock.json')) {
    const lock = JSON.parse(read(root, 'package-lock.json'));
    assert.deepEqual(lock, {
      name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true,
      packages: {'': {name: pkg.name, version: pkg.version, license: pkg.license, engines: pkg.engines}}
    }, 'Unreviewed npm lockfile metadata or dependencies');
  }
  assert.deepEqual(sourcePaths.filter(path => path !== 'package-lock.json'),
    sorted(policy.sourceFiles), 'Unreviewed or missing source paths');
  for (const path of policy.sourceFiles) {
    if (path === 'Makefile' || /\.(?:c|h|js|mjs|ts|tsx|css|html|svg|py|yml|yaml)$/.test(path)) {
      assert(read(root, path).split('\n').slice(0, 3).join('\n').includes(`SPDX-License-Identifier: ${GPL}`), `Missing SPDX header: ${path}`);
    }
  }
  const license = read(root, 'LICENSE');
  assert(license.includes('GNU GENERAL PUBLIC LICENSE') && license.includes('Version 3, 29 June 2007'));
  assert.equal(license, read(root, `LICENSES/${GPL}.txt`));
  assert.equal(hash('sha256', license), '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986', 'Unexpected GPL license text');
  return {policy, pkg};
}

export function writeLicenseArtifacts(root, dist) {
  const {policy, pkg} = checkLicense(root);
  cpSync(join(root, 'LICENSES'), join(dist, 'LICENSES'), {recursive: true});
  cpSync(join(root, 'THIRD_PARTY_NOTICES.md'), join(dist, 'THIRD_PARTY_NOTICES.txt'));
  // The official Linux builder sets a fixed epoch; local macOS builds keep BSD tar compatibility.
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch !== undefined) assert.match(epoch, /^\d{1,10}$/);
  const deterministic = epoch === undefined ? [] : ['--sort=name', `--mtime=@${epoch}`, '--owner=0', '--group=0', '--numeric-owner', '--mode=0644'];
  const archive = spawnSync('tar', [...deterministic, '-czf', join(dist, 'source.tar.gz'), '-C', root, '--', ...policy.sourceFiles], {stdio: 'inherit',env:{...process.env,COPYFILE_DISABLE:'1'}});
  if (archive.error || archive.status !== 0) throw archive.error || new Error('Corresponding source archive failed');
  const listing=spawnSync('tar',['-tzf',join(dist,'source.tar.gz')],{encoding:'utf8',env:{...process.env,COPYFILE_DISABLE:'1'}});
  if(listing.error||listing.status!==0)throw listing.error||new Error('Corresponding source archive listing failed');
  assert.deepEqual(sorted(listing.stdout.trim().split('\n')),sorted(policy.sourceFiles),'Unexpected corresponding source archive entries');
  assert.deepEqual(files(dist), sorted(policy.payloadFiles), 'Unreviewed or missing distribution payload');
  const wasm = new WebAssembly.Module(readFileSync(join(dist, 'engine.wasm')));
  assert.deepEqual(WebAssembly.Module.imports(wasm), [], 'Unexpected WASM imports');
  const entries = policy.payloadFiles.map((path, index) => {
    const bytes = readFileSync(join(dist, path));
    return {
      fileName: `./${path}`, SPDXID: `SPDXRef-File-${index + 1}`,
      checksums: ['sha1', 'sha256'].map(algorithm => ({algorithm: algorithm.toUpperCase(), checksumValue: hash(algorithm, bytes)})),
      licenseConcluded: path.startsWith('LICENSES/') || ['editor.js','frontend-lock.json','frontend-provenance.json','source.tar.gz'].includes(path) ? 'NOASSERTION' : GPL, licenseInfoInFiles: ['NOASSERTION'], copyrightText: 'NOASSERTION'
    };
  });
  const frontendLock = validateFrontendLock(JSON.parse(read(dist,'frontend-lock.json')),policy.frontendManifest);
  const frontendProvenance=JSON.parse(read(dist,'frontend-provenance.json'));
  assert.deepEqual(frontendProvenance.runtime,frontendRuntime);
  for(const [key,path] of Object.entries({lockSha256:'frontend-lock.json',bundleSha256:'editor.js'}))assert.equal(frontendProvenance[key],hash('sha256',readFileSync(join(dist,path))));
  const frontendPackages=Object.entries(frontendRuntime).map(([name,pin],i)=>({name,SPDXID:`SPDXRef-Frontend-${i+1}`,versionInfo:pin.version,downloadLocation:frontendLock.packages['node_modules/'+name].resolved,filesAnalyzed:false,licenseDeclared:pin.license,licenseConcluded:'NOASSERTION',copyrightText:'NOASSERTION',comment:`Pinned runtime archive integrity ${pin.integrity}; bundled notice and corresponding source archive included; distribution review required.`}));
  const verification = hash('sha1', sorted(entries.map(entry => entry.checksums[0].checksumValue)).join(''));
  const document = {
    spdxVersion: 'SPDX-2.3', dataLicense: 'CC0-1.0', SPDXID: 'SPDXRef-DOCUMENT',
    name: `${pkg.name}-${pkg.version}`,
    documentNamespace: `https://spdx.org/spdxdocs/${pkg.name}-${pkg.version}-${epoch === undefined ? randomUUID() : hash('sha256', JSON.stringify(entries))}`,
    creationInfo: {created: new Date(epoch === undefined ? Date.now() : Number(epoch) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'), creators: ['Tool: image-studio-license-generator']},
    packages: [{name: 'smartsafehub-app-image-studio', SPDXID: 'SPDXRef-App', versionInfo: pkg.version,
      downloadLocation: 'NOASSERTION', filesAnalyzed: true,
      packageVerificationCode: {packageVerificationCodeValue: verification, packageVerificationCodeExcludedFiles: ['./sbom.spdx.json']},
      licenseConcluded: GPL, licenseDeclared: GPL, licenseInfoFromFiles: ['NOASSERTION'], copyrightText: 'NOASSERTION',
      comment: 'Installed app payload including corresponding source archive. Build tools and external firmware packages are not bundled.'},
    {name: 'uhttpd', SPDXID: 'SPDXRef-uhttpd', downloadLocation: 'https://github.com/openwrt/uhttpd', filesAnalyzed: false,
      licenseDeclared: 'ISC', licenseConcluded: 'NOASSERTION', copyrightText: 'NOASSERTION', comment: 'Separate OpenWrt dependency; installed version not known at app build time.'},
    ...frontendPackages],
    files: entries,
    relationships: [{spdxElementId: 'SPDXRef-DOCUMENT', relationshipType: 'DESCRIBES', relatedSpdxElement: 'SPDXRef-App'},
      {spdxElementId: 'SPDXRef-App', relationshipType: 'DEPENDS_ON', relatedSpdxElement: 'SPDXRef-uhttpd'},
      ...frontendPackages.map(p=>({spdxElementId:'SPDXRef-App',relationshipType:'DEPENDS_ON',relatedSpdxElement:p.SPDXID})),
      ...entries.map(entry => ({spdxElementId: 'SPDXRef-App', relationshipType: 'CONTAINS', relatedSpdxElement: entry.SPDXID}))]
  };
  writeFileSync(join(dist, 'sbom.spdx.json'), JSON.stringify(document, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {pkg} = checkLicense();
  console.log(`License policy passed: ${pkg.version}`);
}
