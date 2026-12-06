// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {checkLicense,writeLicenseArtifacts} from '../scripts/license.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const {policy, pkg} = checkLicense(root);
const dist = join(root, 'dist');
const read = path => readFileSync(join(root, path), 'utf8');
const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'image-license-'));
  try {
    for (const path of policy.sourceFiles) {
      mkdirSync(dirname(join(dir, path)), {recursive:true});
      cpSync(join(root, path), join(dir, path));
    }
    fn(dir);
  } finally {rmSync(dir,{recursive:true,force:true});}
}
function change(dir, path, fn) {
  const name=join(dir,path);writeFileSync(name,fn(readFileSync(name,'utf8')));
}
test('GPL 정책과 전체 소스 파일의 고지가 일치한다',()=>assert.equal(checkLicense(root).pkg.license,'GPL-3.0-or-later'));
test('새 npm 의존성 또는 비정상 잠금 파일은 검토 없이 허용하지 않는다',()=>fixture(dir=>{
  change(dir,'package.json',s=>JSON.stringify({...JSON.parse(s),dependencies:{example:'1.0.0'}}));
  assert.throws(()=>checkLicense(dir),/npm dependency/);
  cpSync(join(root,'package.json'),join(dir,'package.json'));
  writeFileSync(join(dir,'package-lock.json'),'{}');
  assert.throws(()=>checkLicense(dir),/npm lockfile/);
}));
function emptyLock() {
  return {name:pkg.name,version:pkg.version,lockfileVersion:3,requires:true,
    packages:{'':{name:pkg.name,version:pkg.version,license:pkg.license,engines:pkg.engines}}};
}
test('외부 의존성이 없는 npm v3 잠금 파일은 선택적으로 허용한다',()=>fixture(dir=>{
  assert.doesNotThrow(()=>checkLicense(dir));
  writeFileSync(join(dir,'package-lock.json'),JSON.stringify(emptyLock()));
  assert.doesNotThrow(()=>checkLicense(dir));
  assert.ok(!policy.sourceFiles.includes('package-lock.json'));
  assert.ok(!policy.payloadFiles.includes('package-lock.json'));
}));
test('Git은 루트 잠금 파일만 제외하고 프론트엔드 잠금 파일은 포함한다',()=>fixture(dir=>{
  execFileSync('git',['init','-q'],{cwd:dir});
  const git=(...args)=>execFileSync('git',['-c','core.excludesFile='+join(dir,'.git','empty-excludes'),...args],{cwd:dir,encoding:'utf8'});
  writeFileSync(join(dir,'.git','empty-excludes'),'');
  writeFileSync(join(dir,'package-lock.json'),JSON.stringify(emptyLock()));
  const ignored=git('check-ignore','--no-index','package-lock.json','frontend/package-lock.json','frontend/node_modules/example','node_modules/example','.preview/cache').trim().split(/\r?\n/);
  assert.deepEqual(ignored,['package-lock.json','frontend/node_modules/example','node_modules/example','.preview/cache']);
  git('add','frontend/package-lock.json');
  assert.equal(git('ls-files','frontend/package-lock.json','package-lock.json').trim(),'frontend/package-lock.json');
  assert.ok(policy.sourceFiles.includes('frontend/package-lock.json'));
}));
test('잠금 파일의 외부 패키지 및 미승인 메타데이터를 차단한다',()=>fixture(dir=>{
  const path=join(dir,'package-lock.json');
  const variants=[
    lock=>{lock.packages['node_modules/example']={version:'1.0.0',license:'MIT'};},
    lock=>{lock.packages[''].dependencies={example:'1.0.0'};},
    lock=>{lock.packages[''].optionalDependencies={example:'1.0.0'};},
    lock=>{lock.dependencies={example:{version:'1.0.0'}};},
    lock=>{lock.packages[''].hasInstallScript=true;},
    lock=>{lock.version='0.0.0';},
    lock=>{lock.packages[''].license='MIT';},
    lock=>{lock.lockfileVersion=2;}
  ];
  for(const mutate of variants){
    const lock=emptyLock();mutate(lock);writeFileSync(path,JSON.stringify(lock));
    assert.throws(()=>checkLicense(dir),/npm lockfile/);
  }
}));
test('잠금 파일의 심볼릭 링크와 잘못된 프론트엔드 잠금 파일을 차단한다',()=>fixture(dir=>{
  const path=join(dir,'package-lock.json');
  symlinkSync(join(dir,'package.json'),path);
  assert.throws(()=>checkLicense(dir),/symlink/);
  rmSync(path);
  writeFileSync(join(dir,'frontend','package-lock.json'),JSON.stringify(emptyLock()));
  assert.throws(()=>checkLicense(dir));
}));
test('검토하지 않은 모델 파일과 시스템 의존성을 차단한다',()=>fixture(dir=>{
  writeFileSync(join(dir,'web','model.onnx'),'model');
  assert.throws(()=>checkLicense(dir),/source paths/);
  rmSync(join(dir,'web','model.onnx'));
  change(dir,'Makefile',s=>s.replace('+uhttpd','+uhttpd +unknown'));
  assert.throws(()=>checkLicense(dir));
}));
test('라이선스 전문 수정 및 SPDX 헤더 누락을 차단한다',()=>fixture(dir=>{
  change(dir,'LICENSE',s=>s+'changed');
  assert.throws(()=>checkLicense(dir));
  change(dir,'LICENSES/GPL-3.0-or-later.txt',s=>s+'changed');
  assert.throws(()=>checkLicense(dir),/Unexpected GPL/);
  cpSync(join(root,'LICENSE'),join(dir,'LICENSE'));
  cpSync(join(root,'LICENSE'),join(dir,'LICENSES/GPL-3.0-or-later.txt'));
  change(dir,'web/app.js',s=>s.replace('SPDX-License-Identifier','removed'));
  assert.throws(()=>checkLicense(dir),/Missing SPDX header/);
}));
test('테스트 의존성 변경과 심볼릭 링크를 차단한다',()=>fixture(dir=>{
  change(dir,'tests/requirements.txt',s=>s+'unknown==1.0\n');
  assert.throws(()=>checkLicense(dir));
  cpSync(join(root,'tests/requirements.txt'),join(dir,'tests/requirements.txt'));
  rmSync(join(dir,'web/icon.svg'));symlinkSync(join(root,'web/icon.svg'),join(dir,'web/icon.svg'));
  assert.throws(()=>checkLicense(dir),/symlink/);
}));
test('앱 라이선스 화면의 고지와 다운로드 파일이 실제 배포물에 포함된다',()=>{
  assert.match(read('dist/index.html'),/href="legal.html"/);
  assert.ok(read('dist/legal.html').includes(`v${pkg.version}`));
  for(const path of ['LICENSES/GPL-3.0-or-later.txt','THIRD_PARTY_NOTICES.txt','sbom.spdx.json','source.tar.gz']) {
    assert.ok(read('dist/legal.html').includes(`href="${path}"`));
    assert.ok(readFileSync(join(dist,path)).length>0);
  }
  assert.equal(read('dist/LICENSES/GPL-3.0-or-later.txt'),read('LICENSE'));
  assert.equal(read('dist/THIRD_PARTY_NOTICES.txt'),read('THIRD_PARTY_NOTICES.md'));
});
test('SPDX SBOM은 실제 파일 해시와 외부 시스템 의존성을 정확히 표시한다',()=>{
  const doc=JSON.parse(read('dist/sbom.spdx.json'));
  assert.equal(doc.spdxVersion,'SPDX-2.3');assert.equal(doc.dataLicense,'CC0-1.0');
  assert.equal(doc.packages[0].versionInfo,pkg.version);
  assert.equal(doc.name,`${pkg.name}-${pkg.version}`);
  assert.ok(doc.documentNamespace.startsWith(`https://spdx.org/spdxdocs/${pkg.name}-${pkg.version}-`));
  assert.deepEqual(doc.files.map(f=>f.fileName.slice(2)).sort(),[...policy.payloadFiles].sort());
  for(const f of doc.files) for(const checksum of f.checksums) {
    assert.equal(checksum.checksumValue,sha(checksum.algorithm.toLowerCase(),readFileSync(join(dist,f.fileName))));
  }
  assert.equal(doc.packages[0].packageVerificationCode.packageVerificationCodeValue,sha('sha1',doc.files.map(f=>f.checksums[0].checksumValue).sort().join('')));
  assert.equal(doc.packages[1].filesAnalyzed,false);assert.equal(doc.packages[1].versionInfo,undefined);
  assert.ok(doc.relationships.some(r=>r.relationshipType==='DEPENDS_ON'&&r.relatedSpdxElement==='SPDXRef-uhttpd'));
});
test('대응 소스 아카이브는 검토된 모든 파일을 원본 그대로 제공한다',()=>{
  const archive=join(dist,'source.tar.gz');
  const paths=execFileSync('tar',['-tzf',archive],{encoding:'utf8'}).trim().split('\n').sort();
  assert.deepEqual(paths,[...policy.sourceFiles].sort());
  for(const path of paths) assert.deepEqual(execFileSync('tar',['-xOzf',archive,path]),readFileSync(join(root,path)));
});

test('OpenWrt 빌드 경로는 SDK 스탬프 파일과 검토 대상 소스를 분리한다',()=>{
  const make=read('Makefile');
  assert.match(make,/PKG_LICENSE_FILES:=source\/LICENSE source\/LICENSES\/GPL-3\.0-or-later\.txt/);
  assert.match(make,/cd \$\(PKG_BUILD_DIR\)\/source && node scripts\/build\.mjs/);
  assert.match(make,/\$\(PKG_BUILD_DIR\)\/source\/dist\/\./);
  const prepare=make.split('define Build/Prepare')[1].split('endef')[0];
  for(const path of policy.sourceFiles) {
    const top=path.split('/')[0];
    assert.ok(prepare.includes(top==='frontend'?`./${path} `:`./${top} `),`missing staged source: ${path}`);
  }
});

test('프론트엔드 설치 및 생성 캐시는 소스와 배포 파일에서 분리한다',()=>fixture(dir=>{
  mkdirSync(join(dir,'.preview','dist'),{recursive:true});
  writeFileSync(join(dir,'.preview','dist','opencv.js'),'unreviewed binary');
  assert.doesNotThrow(()=>checkLicense(dir));
  assert.ok(!policy.payloadFiles.includes('opencv.js'));assert.ok(!policy.payloadFiles.some(p=>p.startsWith('.preview/')));
  change(dir,'frontend/package.json',s=>JSON.stringify({...JSON.parse(s),dependencies:{example:'1.0.0'}}));
  assert.throws(()=>checkLicense(dir),/frontend dependency/);
}));

test('제거된 런타임 파일이 다시 포함되지 않는다',()=>fixture(dir=>{
 for(const name of ['opencv.js','ai-worker.js','model.onnx']){const path=join(dir,'web',name);writeFileSync(path,'unapproved');assert.throws(()=>checkLicense(dir),/source paths/);rmSync(path);}
}));

test('로컬 프론트엔드 설치 캐시는 제외하되 다른 미검토 소스는 차단한다',()=>fixture(dir=>{
 const cache=join(dir,'frontend/node_modules');mkdirSync(cache);
 writeFileSync(join(cache,'local.js'),'generated');symlinkSync(join(cache,'local.js'),join(cache,'local-link'));
 assert.doesNotThrow(()=>checkLicense(dir));
 const extra=join(dir,'frontend/unreviewed.js');writeFileSync(extra,'unreviewed');
 assert.throws(()=>checkLicense(dir),/source paths/);rmSync(extra);
 rmSync(cache,{recursive:true});symlinkSync(join(dir,'web'),cache);assert.throws(()=>checkLicense(dir),/symlink/);
}));


test('공식 Linux 빌드에서 동일한 입력은 동일한 대응 소스 및 SBOM을 생성한다',{skip:process.platform!=='linux'},()=>fixture(dir=>{
  const output=join(dir,'dist');cpSync(dist,output,{recursive:true});
  const epoch=process.env.SOURCE_DATE_EPOCH;
  process.env.SOURCE_DATE_EPOCH='1767225600';
  try {
    const generate=()=>{
      rmSync(join(output,'sbom.spdx.json'),{force:true});
      writeLicenseArtifacts(dir,output);
      return ['source.tar.gz','sbom.spdx.json'].map(name=>sha('sha256',readFileSync(join(output,name))));
    };
    assert.deepEqual(generate(),generate());
  } finally {
    if(epoch===undefined)delete process.env.SOURCE_DATE_EPOCH;else process.env.SOURCE_DATE_EPOCH=epoch;
  }
}));
