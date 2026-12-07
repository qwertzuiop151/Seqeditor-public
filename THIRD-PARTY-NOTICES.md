# Third-Party Notices

SeqEditor is released under the MIT License (see `LICENSE`). It embeds and builds
on the third-party open-source components listed below. Each is used under its own
license; the required copyright and permission notices are reproduced here.

All components below are distributed under the **MIT License**, the full text of
which is reproduced once at the end of this file, unless their section states other terms.

One file of SeqEditor's own source tree is not covered by the MIT License of the rest:
the port of NAVIEW (`src/tools/rnafold/naviewLayout.ts`), which carries its own terms (section
"RNA structure drawing: NAVIEW").

## Embedded editor core — TeselaGen Open Source (`tg-oss`)

SeqEditor embeds the **Open Vector Editor (OVE)** as its editor core and uses the
sibling TeselaGen parser/UI/enzyme libraries:

- `@teselagen/ove` (Open Vector Editor)
- `@teselagen/bio-parsers`
- `@teselagen/ui`
- `@teselagen/sequence-utils`

> Copyright (c) 2023 Teselagen Biotechnology, Inc.
> License: MIT — https://github.com/TeselaGen/tg-oss

**Modification note:** SeqEditor maintains a fork of `@teselagen/ove` 0.8.42 in `vendor/ove/`
(every change is marked `SEQEDITOR PATCH` in the source and listed in `vendor/ove/FORK.md`) and
applies small patches to `@teselagen/bio-parsers` and `@teselagen/sequence-utils` at install time
(`patches/`, via `patch-package`). Modifying the software is expressly permitted by the MIT License;
the copyright notice above is retained as required.

## Runtime dependencies

- **React**, **React-DOM** — Copyright (c) Facebook, Inc. and its affiliates
- **Redux**, **React-Redux**, **Redux-Thunk** — Copyright (c) 2015–present Dan Abramov and the Redux contributors
- **Redux-Form** — Copyright (c) 2015 Erik Rasmussen
- **FileSaver.js** — Copyright (c) 2016 Eli Grey
- **Electron** — Copyright (c) Electron contributors / OpenJS Foundation

## Folding energy model and algorithms: ViennaRNA

`src/tools/structure/nnParams.rna.json` and `nnParams.dna.json` hold the nearest-neighbour
free-energy tables (37 °C) of the **ViennaRNA Package 2.7.2** (RNA: Turner 2004; DNA: Mathews 2004),
exported from ViennaRNA's own parameter object. The loop energy functions that read them
(`src/tools/structure/viennaRnaLoopEnergies.ts`) and the calculations of the RNA folding module
(`src/tools/rnafold/`: minimum free energy, partition function with base-pair probabilities, centroid and
maximum expected accuracy structures) are re-implementations in TypeScript that follow ViennaRNA's
energy model (RNAfold defaults, `-d2`, `--noLP`), its loop energy terms and its algorithms (Zuker and
Stiegler 1981; McCaskill 1990); ViennaRNA itself is the reference they are tested against. They are
treated here as derived works of the ViennaRNA Package.

> ViennaRNA Package, Copyright (c) Institute for Theoretical Chemistry, University of Vienna.
> Lorenz R, Bernhart SH, Höner zu Siederdissen C, Tafer H, Flamm C, Stadler PF, Hofacker IL (2011).
> ViennaRNA Package 2.0. Algorithms for Molecular Biology 6:26.

ViennaRNA's licence permits research, educational and commercial use and modification provided the
package and derived works are not redistributed for a fee (other than media costs) and proper credit is
given to the authors and the Institute for Theoretical Chemistry of the University of Vienna; this
section is that credit. SeqEditor is distributed free of charge.

## RNA structure drawing: NAVIEW (not under the MIT License)

`src/tools/rnafold/naviewLayout.ts` is a TypeScript port of **NAVIEW** (`naview.c` as shipped in the
ViennaRNA Package 2.7.2), the program that computes the layout of the structure drawings of RNAplot and of
the RNAfold web server. NAVIEW has its own terms, which differ from the MIT License; that file alone is not
covered by the MIT License of SeqEditor. ViennaRNA's licence names this file as carrying its own copyright.

> NAVIEW -- A program to make a modified radial drawing of an RNA secondary structure.
> Copyright (c) 1988 Robert E. Bruccoleri
> Copying of this software, in whole or in part, is permitted provided that the copies are not made for
> commercial purposes, appropriate credit for the use of the software is given, this copyright notice
> appears, and notice is given that the copying is by permission of Robert E. Bruccoleri. Any other copying
> requires specific permission.
> See R. Bruccoleri and G. Heinrich, Computer Applications in the Biosciences, 4, 167-173 (1988) for a full
> description.
> In November 1997, Michael Zuker made a number of changes to bring naview up to modern standards.
> Adapted for use as a subroutine in the Vienna RNA Package by Ivo Hofacker, May 1998.

SeqEditor's copy of NAVIEW is made by permission of Robert E. Bruccoleri under these terms. It is distributed
free of charge and not for commercial purposes. Copying SeqEditor, whole or in part, for a commercial purpose
requires leaving that file out together with the code that calls it, or the specific permission of the
copyright holder.

## Restriction enzyme data: REBASE

The restriction enzymes come from `@teselagen/sequence-utils` (MIT, above), whose enzyme list derives from
**REBASE**, the Restriction Enzyme Database (Roberts RJ, Vincze T, Posfai J, Macelis D. REBASE: a
database for DNA restriction and modification: enzymes, genes and genomes. Nucleic Acids Research,
https://rebase.neb.com).

## Runtime dependencies under other permissive licences

- **Apache-2.0**: `@blueprintjs/colors`, `@blueprintjs/core`, `@blueprintjs/datetime`, `@blueprintjs/icons`,
  `@blueprintjs/select` (Copyright Palantir Technologies, Inc.), `@dmsnell/diff-match-patch`,
  `@juggle/resize-observer`, `crc-32`, `fuse.js`, `readdir-glob`. Licence text:
  https://www.apache.org/licenses/LICENSE-2.0
- **ISC**: `@ungap/structured-clone`, `fs.realpath`, `glob`, `graceful-fs`, `inflight`, `inherits`,
  `material-colors`, `minimatch`, `once`, `string-splice`, `wrappy`.
- **BSD-3-Clause**: `hoist-non-react-statics`, `ieee754`, `qs`, `react-transition-group`.
- **0BSD**: `tslib`.
- **jszip**: dual-licensed MIT or GPL-3.0-or-later; used under the **MIT** licence.
- **pako**: MIT and Zlib.
- **bufferpack**: Copyright (c) 2008, Fair Oaks Labs, Inc. All rights reserved. Redistribution and use in
  source and binary forms, with or without modification, are permitted provided that the following
  conditions are met: (1) Redistributions of source code must retain the above copyright notice, this list
  of conditions and the following disclaimer. (2) Redistributions in binary form must reproduce the above
  copyright notice, this list of conditions and the following disclaimer in the documentation and/or other
  materials provided with the distribution. (3) Neither the name of Fair Oaks Labs, Inc. nor the names of
  its contributors may be used to endorse or promote products derived from this software without specific
  prior written permission. THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
  AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
  MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
  OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
  CONSEQUENTIAL DAMAGES ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
  POSSIBILITY OF SUCH DAMAGE.
- `dom4` (Copyright (C) 2013-2015 Andrea Giammarchi) and `validate.io-integer`, `validate.io-nonnegative-integer`,
  `validate.io-nonnegative-integer-array`, `validate.io-number` carry no licence field in their package
  metadata; the LICENSE file each of them ships is the MIT License.

## Development / build tooling

Build- and test-time dependencies (Vite, Vitest, TypeScript, oxlint, electron-builder,
patch-package, etc.) are distributed under permissive licenses (MIT / ISC / BSD /
Apache-2.0). One transitive build tool, `lightningcss`, is licensed under **MPL-2.0**;
it is used only during development/build and is **not** included in the distributed
application bundle.

---

## MIT License

The following is the MIT License text applicable to the third-party components
listed above (copyright held by their respective owners as noted):

```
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
```
