# Image Studio

SmartSafeHub 공식 앱을 위한 브라우저 기반 이미지 편집기. 이미지 픽셀 처리는 기기의 Web Worker + WebAssembly 및 Canvas에서 수행하며 공유기는 정적 웹 파일만 제공합니다.

## Features

- PNG, JPEG, WebP, AVIF, BMP, GIF(정지 프레임) 불러오기: 브라우저 디코더 지원 범위 내.
- 리사이즈(비율 유지, 면적 평균 축소 / 바이큐빅 확대 / 빠른 양선형), 드래그/숫자 입력 크롭, 90° 회전, 가로·세로 반전.
- 밝기, 대비, 채도, 흑백, 세피아, 색상 반전, 블러, 선명화, 모자이크.
- 자체 WASM 고급 필터: 가우시안 블러, Sobel 윤곽선, 지역 평균 적응형 이진화.
- 색상 / 수동 탭으로 배경 제거 방식을 선택합니다.
- 배경색 선택, 허용 범위, 가장자리 연결 색상 제거, 페더, 수동 지우개, 단색 배경 채우기.
- 자유 그리기: 12가지 기본 색상 팔레트, 사용자 지정 펜 색상과 1~128px 굵기, 투명 지우개, 획 단위 실행 취소/다시 실행. 기존 이미지 위에서 동작하며 픽셀 편집과 동일하게 객체 레이어를 먼저 합쳐야 합니다.
- 실행 취소/다시 실행, 화면 맞춤 및 100% 보기, 드래그 앤 드롭, 모바일 및 시스템 다크 모드.
- PNG, JPEG, WebP 내보내기. JPEG 및 WebP 품질 설정 및 목표 용량 제한(실제 인코딩 결과 확인). 투명 배경은 PNG/WebP에서 지원.
- 독립 용량 최적화 메뉴에서 정지 PNG/JPEG/WebP 한 장을 직접 최적화하여 다운로드합니다. 현재 편집과 독립적으로 동작합니다.
- 내보내기에서 메타데이터 제거를 선택할 수 있습니다(기본 켜짐, PNG/JPEG/WebP). BMP/TIFF는 자체 인코더가 필수 정보만 생성하며 AVIF는 별도 제거 미지원입니다. 선택을 해제해도 원본 EXIF 등은 복사하지 않습니다.
- 일괄 처리에서 정지 PNG/JPEG/WebP의 원본 형식과 해상도를 유지하는 고품질/무손실 최적화 및 메타데이터만 제거. 브라우저에서 디코딩한 RGBA 결과를 비교하며, EXIF/GPS/XMP/ICC/텍스트 등을 제거합니다. 필수 렌더링 정보는 유지하며 색상·방향 또는 투명도를 보존할 수 없는 파일은 건너뜁니다. 이미 최적화된 파일은 절감이 없을 수 있으며 원본보다 큰 결과는 저장하지 않습니다. 16비트 PNG는 재인코딩하지 않습니다. 고품질 모드는 손실 압축이며 작은 픽셀 변화가 가능합니다. 애니메이션은 지원하지 않습니다.
- 원본 이미지 업로드, 서버 이미지 저장, 추적 코드 없음. 외부 모델 다운로드 없음.

- 레이어, 텍스트, 도형, 워터마크, 이미지 합성, 일괄 변환 및 ZIP, BMP/TIFF 내보내기, 프로젝트 저장 및 복원.
- 작은 사각형 영역의 주변 픽셀 복원 (복잡한 배경 복원은 제한적).

## 키보드 단축키

| 동작 | Windows / Linux | macOS |
| --- | --- | --- |
| 이미지 열기 (현재 메뉴의 파일 선택) | Ctrl+O | Cmd+O |
| 이미지 내보내기 창 | Ctrl+S | Cmd+S |
| 프로젝트 저장 (.sshimg) | Ctrl+Shift+S | Cmd+Shift+S |
| 실행 취소 | Ctrl+Z | Cmd+Z |
| 다시 실행 | Ctrl+Y 또는 Ctrl+Shift+Z | Cmd+Shift+Z |
| 그리기 획 또는 미리보기 취소 | Esc | Esc |

단축키는 버튼과 같은 편집 상태 및 제한을 따릅니다. 텍스트 입력의 실행 취소/다시 실행은 브라우저에 맡기며, 대화상자와 IME 입력 중에는 앱 단축키가 실행되지 않습니다. 용량 최적화/일괄 처리에서는 파일 열기만 연결됩니다. 브라우저 또는 운영체제가 먼저 처리하는 단축키는 앱에서 사용할 수 없을 수 있습니다.

## Local development

Node.js 24, Python 3(로컬 서버 및 E2E 테스트용), WebAssembly 타깃을 지원하는 clang + wasm-ld가 필요합니다. 빌드 시 고정된 frontend/package-lock.json으로 Preact 및 TypeScript/Vite 빌드 도구를 npm ci로 설치합니다. 호스트 npm, tar와 최초 빌드 시 레지스트리 연결이 필요합니다. 실행 시 외부 인터넷 연결은 필요하지 않습니다.

macOS:

```sh
brew install node@24 llvm lld
export PATH="$(brew --prefix node@24)/bin:$(brew --prefix llvm)/bin:$(brew --prefix lld)/bin:$PATH"
node --version
npm run build
npm run serve
```

macOS에서는 빌드 스크립트가 Homebrew LLVM과 LLD를 자동으로 찾습니다. Apple 기본 clang은 wasm32를 지원하지 않으므로 `brew install llvm lld`를 먼저 실행하세요. 기존 CLANG 설정이 Apple clang을 가리키면 `unset CLANG`으로 초기화하세요. `CLANG=/path/to/clang npm run build`로 컴파일러를 지정할 수 있습니다. Linux에서는 `clang`, `lld`, `node`(24) 설치 후 동일 명령을 사용합니다.

브라우저에서 `http://127.0.0.1:8080/` 접속. 포트 충돌 시 `IMAGE_STUDIO_PORT=8090 npm run serve`로 변경할 수 있습니다. `dist/`는 로컬에서 생성되며 Git에 포함하지 않습니다.

## OpenWrt

- 패키지명: `smartsafehub-app-image-studio`
- 앱 표시 버전: `1.0.13`
- OpenWrt 패키지 버전: `1.0.13` (앱/라이선스/SBOM은 1.0.13, OpenWrt 패키지 revision은 Makefile의 PKG_RELEASE에서만 관리)
- 설치 경로: `/www/image-studio/`
- 접속 경로: `/image-studio/`
- 기존 uHTTPd 재사용, 별도 포트/데몬/CGI/방화벽 변경 없음.
- `PKGARCH:=all`: 브라우저용 WASM만 사용. 실제 APK/IPK 결과와 아키텍처별 Apps 등록 규칙은 SDK/배포 파이프라인에서 검증 필요.

OpenWrt 소스/SDK의 `package/image-studio/`에 이 프로젝트를 복사한 후 호스트 PATH에 Node 24와 LLVM clang + wasm-ld를 준비합니다. 패키지 활성화 및 빌드 예시:

```sh
make menuconfig
# Utilities → SmartSafeHub Image Studio → M
make package/image-studio/compile V=s
```

설치 후 공유기 주소의 `/image-studio/`에서 실행합니다. 실제 SmartSafeHub Apps 목록/공식 승인/설치·복원 메타데이터 연동은 Hub와 pipeline 소스 기준으로 별도 작업해야 합니다. 새 인증 체계는 추가하지 않으므로 기존 uHTTPd 접근 범위 및 LAN 방화벽 정책에 의존합니다. WAN에 공개하지 마세요. 제품에서는 신뢰할 수 있는 HTTPS 인증서 사용을 권장합니다.

## Tests

```sh
npm test
python3 -m venv .venv
. .venv/bin/activate
pip install -r tests/requirements.txt
python -m playwright install chromium
python tests/browser_test.py
```

Linux에서 필요하면 `python -m playwright install --with-deps chromium`을 사용하세요. 기존 Chromium으로 테스트 시 `CHROMIUM_BIN=/path/to/chromium`을 지정할 수 있습니다.

## License

GPL-3.0-or-later (확정). [LICENSE](LICENSE), [라이선스 정책](LICENSE-POLICY.md), [외부 구성 요소 고지](THIRD_PARTY_NOTICES.md). Preact MIT 라이선스 고지를 포함합니다. `npm run license:check`로 검증하며, 빌드 시 앱의 라이선스 화면에 GPL 전문, 고지, SPDX SBOM, 해당 버전의 소스 아카이브를 제공합니다. 호스트의 `tar` 명령이 필요합니다.

공식 지원은 AX3000SM, AX3000SE, Xiaomi AX3000T를 우선 검증하고, GL-MT300N-V2는 제외합니다. A3004T는 실제 여유 저장공간 검증 후 결정합니다. 모델별 설치 제한은 Hub/Apps 배포 정책에서 적용해야 하며 이 저장소의 `PKGARCH:=all`을 바꾸지 않습니다.


## 기존 버전에서 업데이트

이 버전은 AI와 OpenCV 기능 및 런타임을 제거합니다. 이전 브라우저 모델 캐시는 자동 삭제하지 않습니다. 필요하면 브라우저 개발자 도구에서 해당 앱 origin의 `image-studio-ai-model-v1` Cache Storage 항목만 삭제하세요. 공유기 전체 사이트 데이터를 삭제하면 다른 앱과 로그인 상태에 영향을 줄 수 있습니다. 기존 `.sshimg` 프로젝트의 적용된 픽셀과 레이어는 그대로 열 수 있습니다.

용량 최적화와 일괄 처리 메뉴도 파일 선택 전에는 일반 편집 메뉴와 동일한 공통 드래그 앤 드롭 창을 표시합니다. 선택한 뒤에만 중앙에 파일의 미리보기와 파일명, 용량을 표시하며, 목록을 비우면 공통 창으로 돌아갑니다. 상단 이미지 선택 또는 중앙 드래그 앤 드롭으로도 파일을 선택할 수 있으며, 일반 편집 이미지와는 별도로 유지됩니다.
