# Development

## Architecture

OpenWrt/uHTTPd serves static files. Preact/TypeScript renders the interface; `web/app.js` owns editing state, `History` and `LivePreview`. A single module Worker loads the standalone C/WASM engine from the same origin and performs pixel operations. Canvas handles layer compositing and native image codecs; BMP/TIFF, project serialization and ZIP generation are local modules. No external inference, runtime CDN or relay exists. Use trusted HTTPS to prevent network tampering; localhost and ordinary LAN HTTP can run the basic editor where browser APIs are available.

## Build and distribution

Node.js 24, npm, clang/wasm-ld and tar are required. `npm run build` replaces dist, compiles the WASM with no imports, uses `frontend/package-lock.json` with `npm ci --ignore-scripts`, checks actual Preact package metadata, generates the Vite bundle and copies the MIT notice. `npm run license:check` verifies exact source inventory and dependencies. The build verifies the exact distribution inventory, creates source.tar.gz (COPYFILE_DISABLE=1), frontend provenance and SPDX SBOM. The dependency-free root package-lock.json is local and ignored; frontend/package-lock.json must be tracked in Git and updated with frontend/package.json. Build caches live under `.preview/`; never ship them. A local `frontend/node_modules` installation is ignored and never staged; the build always uses the pinned lock in `.preview/frontend`. Vite 8 uses Oxc/Rolldown; Lightning CSS 1.33.0 (MPL-2.0) is allowed only as a reviewed host build dependency. `npm run serve` is a loopback GET/HEAD static server. The OpenWrt Makefile stages only reviewed sources and installs dist into `/www/image-studio/`.

## Pixel operations

Dimensions: 8192 px per side, 12MP total; WASM memory ceiling 256 MiB. The editor keeps up to 20 undo snapshots within a 64 MiB history budget (current, original and transient buffers excluded). Input decoding via browser may allocate before dimensions are validated. Native resize uses area averaging for reduction and Catmull-Rom for enlargement; fast bilinear is optional. Alpha-aware filtering avoids transparent fringes. Local advanced filters use a 5x5 binomial Gaussian, Sobel magnitude and 11x11 adaptive mean threshold; results need not match previous third-party algorithms. The threshold keeps a column-sum scratch buffer of width*4 bytes. Color-key removal uses border flood and RGB distance; eraser edits alpha. Small rectangular object removal uses boundary propagation in the Worker, limited to 25% of image pixels and 1,000,000 pixels; not semantic or generative restoration.

## State, layers, export

LivePreview debounces 120ms, ignores stale results and drains an in-flight request before applying new work. Undo/redo operates on committed snapshots. Object layers remain separate until merged; pixel edits require merging. Export uses the committed composite, not the displayed original or draft. Project files retain original/current images and layers, not undo history or transient previews; CRC-32 detects accidental corruption, not authentication. Batch conversion is sequential and bounded (50 files, 128 MiB output). TIFF supports baseline uncompressed RGB/RGBA. Browser-dependent codecs may be unavailable. See README and QA for actual limits and release verification.

## Validation

Run `npm test` with Node 24 and `python tests/browser_test.py` on the actual new Vite build. Verify package install/update/removal and offline editing on supported routers. Keep older implementations in Git history only; do not include removed runtime files in source or payload. Future additions require inventory, license, security and size review.

Batch optimization strips non-rendering container metadata, compares decoded RGBA (exact mode or RGB MSE <= 10.3 (PSNR about 38 dB), maximum channel error <= 48, with identical alpha), and selects the smallest verified candidate. Indexed PNG uses native CompressionStream when available. Metadata-only never re-encodes; incompatible orientation/color cases are rejected. No new dependencies. The comparison is browser-decoded 8-bit RGBA, not source bit-depth or a perceptual quality guarantee. 16-bit PNG is not re-encoded. Output never exceeds the input byte count.

### 용량 최적화 및 내보내기 메타데이터

독립 최적화 메뉴는 `optimizeFile`을 일괄 처리와 공유하며 단일 파일을 ZIP 없이 다운로드한다. `stripExportMetadata`는 내보내기의 최종 인코딩 결과에만 적용하고 변경 전후 디코딩 픽셀을 비교한다. 원본 메타데이터를 편집 상태에 보존하거나 재삽입하지 않는다. BMP/TIFF는 자체 인코더가 필수 정보만 생성하고 AVIF는 별도 제거를 지원하지 않는다.

그리기 도구는 공통 Canvas 오버레이의 안티앨리어싱된 획을 마스크로 사용하고, `web/drawing.js`에서 영향받은 픽셀만 합성한다. 포인터 해제 시 한 번만 History에 커밋하며, 취소 및 변화 없는 획은 기록하지 않는다. 기존 픽셀 편집과 동일하게 객체 레이어가 있으면 먼저 합쳐야 한다.
