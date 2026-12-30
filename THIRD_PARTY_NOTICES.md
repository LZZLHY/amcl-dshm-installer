# Third-party notices

The Apache-2.0 license of haplink covers the project's original work.
Third-party components retain their upstream licenses. The DSHM plugin
declares npm dependencies and does not vendor their installed trees.
Keep their notices when redistributing a bundled runtime.

## Plugin dependencies

| Component | Use | License |
| --- | --- | --- |
| [@webhdc/core](https://github.com/yearsyan/webhdc) | Device transport | Apache-2.0 |
| [PKI.js](https://github.com/PeculiarVentures/PKI.js) and [ASN1.js](https://github.com/PeculiarVentures/ASN1.js) | Certificates, CMS and ASN.1 | BSD-3-Clause |
| [@deepseek-ai/dsh-tools](https://github.com/deepseek-ai/deepseek-harness) | Host-provided peer and testing API | MIT |
| [Ajv](https://github.com/ajv-validator/ajv) | Development only, schema tests | MIT |

The exact dependency graph and package license identifiers are recorded
in [package-lock.json](https://github.com/LZZLHY/haplink/blob/main/package-lock.json).

## Native compatibility helper

The separately distributed Linux ARM64 helper uses the dependencies locked in
[native/Cargo.lock](https://github.com/LZZLHY/haplink/blob/main/native/Cargo.lock).
Its [version 0.3.0 notices](https://github.com/LZZLHY/haplink/releases/download/engine-v0.3.0-arm64/THIRD-PARTY-NOTICES.txt)
are distributed with that release. Regenerate the applicable notices when
changing dependencies or publishing a helper for another target.

## hapsigner-rs 0.2.0

The HAP v3 archive layout, code-signing structures and compatibility checks in lib/hap follow the MIT-licensed hapsigner-rs implementation. The separate compatibility engine uses the upstream crate. Source: https://github.com/harmony-contrib/hapsigner-rs

MIT License

Copyright (c) 2026-present richerfu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
