# Third-party notices

- Image Studio: GPL-3.0-or-later, see LICENSE and LICENSES/GPL-3.0-or-later.txt.
- Preact 11.3.0: MIT, https://github.com/preactjs/preact ; complete package LICENSE is provided as LICENSES/preact.txt in the built distribution. The exact npm archive integrity and dependency lock are recorded in frontend-provenance.json and frontend-lock.json.
- TypeScript 7.0.2 (Apache-2.0) and Vite 8.4.1 (MIT): build tools, not shipped as standalone runtimes. Their dependency versions/licenses/integrities are recorded in the frontend lockfile.
- Lightning CSS 1.33.0 (MPL-2.0), https://github.com/parcel-bundler/lightningcss : Vite host build dependency, including platform-specific native packages; not bundled in the browser or APK. License: https://www.mozilla.org/MPL/2.0/.
- Rolldown 1.3.4 (MIT) and Oxc tooling: host build dependencies recorded in the lockfile.
- LLVM/Clang and LLD: host build tools; not shipped.
- uHTTPd (ISC): separate OpenWrt system package; not bundled in Image Studio.
- Playwright and Pillow: test tools, not bundled.

See the generated SPDX SBOM for the exact installed files. No AI model or external image-processing runtime is included.
