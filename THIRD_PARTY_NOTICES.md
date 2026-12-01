# Third-party notices

All-in-One Media Manager is licensed under GPL-3.0-or-later (see `LICENSE` and `LICENSE-EXCEPTIONS.md`;
versions up to and including v1.0.3 were MIT-licensed). It uses the following components; their licences permit
free use and require the attribution below. A summary of these components and full licence texts
is also shown in the app under *About → Licences*, and attributions appear next to the feature that uses them.

## Summary

* **Application licence:** GPL-3.0-or-later with additional terms under section 7 (see `LICENSE` and `LICENSE-EXCEPTIONS.md`); up to and including v1.0.3: MIT
* **Frontend / npm production packages:** 42 packages (11 direct, 31 transitive), including `mediabunny 1.65.2` (MPL-2.0)
* **Backend / Rust crates:** 500 unique crates (563 crate versions across all target platforms: 27 direct, 536 transitive), including 5 unmodified transitive MPL-2.0 crates
* **Vendored browser libraries (`public/vendor/`):** PDF.js 3.11.174 (Apache-2.0), Tesseract.js 5.1.1 & LSTM language data (Apache-2.0)

## MPL-2.0 Components (Unmodified Source Code Notices)

The following components are licensed under the **Mozilla Public License, Version 2.0 (MPL-2.0)** and are
included in All-in-One Media Manager **unmodified** as part of a Larger Work (MPL-2.0 § 3.3). In accordance
with MPL-2.0 § 3.2, their unmodified Source Code Form is publicly available at the upstream URLs listed below,
and the full MPL-2.0 licence text is reproduced in the *Licence Texts* section at the end of this document.

| Component | Version | Ecosystem | Licence | Copyright / attribution | Unmodified source |
|---|---|---|---|---|---|
| mediabunny | 1.65.2 | npm (direct) | MPL-2.0 | © Vanilagy and contributors | https://github.com/Vanilagy/mediabunny (https://www.npmjs.com/package/mediabunny/v/1.65.2) |
| cssparser | 0.37.0 | Cargo (transitive) | MPL-2.0 | Simon Sapin <simon.sapin@exyr.org> | https://github.com/servo/rust-cssparser (https://crates.io/crates/cssparser/0.37.0) |
| cssparser-macros | 0.7.1 | Cargo (transitive) | MPL-2.0 | Simon Sapin <simon.sapin@exyr.org> | https://github.com/servo/rust-cssparser (https://crates.io/crates/cssparser-macros/0.7.1) |
| dtoa-short | 0.3.5 | Cargo (transitive) | MPL-2.0 | Xidorn Quan <me@upsuper.org> | https://github.com/upsuper/dtoa-short (https://crates.io/crates/dtoa-short/0.3.5) |
| option-ext | 0.2.0 | Cargo (transitive) | MPL-2.0 | Simon Ochsenreither <simon@ochsenreither.de> | https://github.com/soc/option-ext (https://crates.io/crates/option-ext/0.2.0) |
| selectors | 0.38.0 | Cargo (transitive) | MPL-2.0 | The Servo Project Developers | https://github.com/servo/stylo (https://crates.io/crates/selectors/0.38.0) |

## Frontend & NPM Components (Direct Dependencies)

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| @material/material-color-utilities | 0.4.0 | Apache-2.0 | © Google LLC (Material Eng) |
| @material/web | 2.5.0 | Apache-2.0 | © 2018–2023 Google LLC |
| @tauri-apps/api | 2.12.4 | Apache-2.0 OR MIT | © 2019–2025 The Tauri Programme within The Commons Conservancy |
| @tauri-apps/plugin-dialog | 2.8.4 | MIT OR Apache-2.0 | © 2019–2022 The Tauri Programme within The Commons Conservancy |
| @tauri-apps/plugin-opener | 2.7.2 | MIT OR Apache-2.0 | © 2019–2022 The Tauri Programme within The Commons Conservancy |
| @vladmandic/face-api | 1.7.15 | MIT | © Vladimir Mandic (based on face-api.js © Vincent Mühler) |
| material-symbols | 0.48.2 | Apache-2.0 | © Google LLC (icons) / Marella contributors (package) |
| mediabunny | 1.65.2 | MPL-2.0 | © Vanilagy and contributors |
| onnxruntime-web | 1.31.1 | MIT | © Microsoft Corporation (ONNX Runtime contributors) |
| pdf-lib | 1.17.1 | MIT | Copyright (c) 2019 Andrew Dillon |
| utif | 3.1.0 | MIT | © 2017 Photopea (Ivan Kutskir) |

### Transitive npm production packages (31 packages, generated from `package-lock.json`)

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| @pdf-lib/standard-fonts | 1.0.0 | MIT | Copyright (c) 2018 Andrew Dillon |
| @pdf-lib/upng | 1.0.1 | MIT | Copyright (c) 2017 Photopea |
| @lit-labs/ssr-dom-shim | 1.6.0 | BSD-3-Clause | © Google LLC |
| @lit/context | 1.1.6 | BSD-3-Clause | Copyright (c) 2021 Google LLC. All rights reserved |
| @lit/reactive-element | 2.1.2 | BSD-3-Clause | Copyright (c) 2017 Google LLC. All rights reserved |
| @protobufjs/aspromise | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/base64 | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/codegen | 2.0.5 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/eventemitter | 1.1.1 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/fetch | 1.1.1 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/float | 1.0.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/path | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/pool | 1.1.0 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @protobufjs/utf8 | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| @types/dom-mediacapture-transform | 0.1.12 | MIT | Copyright (c) Microsoft Corporation |
| @types/dom-webcodecs | 0.1.13 | MIT | Copyright (c) Microsoft Corporation |
| @types/node | 26.6.6 | MIT | Copyright (c) Microsoft Corporation |
| @types/trusted-types | 2.0.7 | MIT | Copyright (c) Microsoft Corporation |
| flatbuffers | 25.9.23 | Apache-2.0 | © Google Inc. / The FlatBuffers project |
| guid-typescript | 1.0.9 | ISC | © NicolasDeveloper (nicolas) |
| lit | 3.3.3 | BSD-3-Clause | Copyright (c) 2017 Google LLC. All rights reserved |
| lit-element | 4.2.2 | BSD-3-Clause | Copyright (c) 2017 Google LLC. All rights reserved |
| lit-html | 3.3.3 | BSD-3-Clause | Copyright (c) 2017 Google LLC. All rights reserved |
| long | 5.3.2 | Apache-2.0 | © Daniel Wirtz |
| onnxruntime-common | 1.31.1 | MIT | © Microsoft Corporation (ONNX Runtime contributors) |
| pako | 1.0.11 | (MIT AND Zlib) | Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn |
| platform | 1.3.6 | MIT | Copyright 2014-2020 Benjamin Tan; Copyright 2011-2013 John-David Dalton |
| protobufjs | 7.6.6 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved |
| tslib | 1.14.1 | 0BSD | Copyright (c) Microsoft Corporation (nested dependency of pdf-lib) |
| tslib | 2.8.1 | 0BSD | Copyright (c) Microsoft Corporation |
| undici-types | 8.9.0 | MIT | Copyright (c) Matteo Collina and Undici contributors |

## Backend & Rust Components (Direct Dependencies, 27 crates)

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| base64 | 0.22.1 | MIT OR Apache-2.0 | Marshall Pierce <marshall@mpierce.org> |
| blake3 | 1.8.7 | CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception | Jack O'Connor <oconnor663@gmail.com>, Samuel Neves |
| chrono | 0.4.45 | MIT OR Apache-2.0 | Copyright (c) 2014–2026 Kang Seonghoon and contributors |
| filetime | 0.2.29 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com> |
| image | 0.25.10 | MIT OR Apache-2.0 | The image-rs Developers |
| kamadak-exif | 0.6.1 | BSD-2-Clause | KAMADA Ken'ichi <kamada@nanohz.org> |
| keyring | 3.6.3 | MIT OR Apache-2.0 | Walther Chen <walther.chen@gmail.com>, Daniel Brotsky <dev@brotsky.com> |
| little_exif | 0.6.23 | MIT OR Apache-2.0 | Tobias Prisching |
| percent-encoding | 2.3.2 | MIT OR Apache-2.0 | The rust-url developers |
| rayon | 1.12.0 | MIT OR Apache-2.0 | Copyright (c) 2010 The Rust Project Developers |
| regex | 1.13.1 | MIT OR Apache-2.0 | The Rust Project Developers, Andrew Gallant <jamslam@gmail.com> |
| reqwest | 0.12.28 | MIT OR Apache-2.0 | Sean McArthur <sean@seanmonstar.com> |
| rusqlite | 0.43.0 | MIT | The rusqlite developers |
| serde | 1.0.229 | MIT OR Apache-2.0 | Erick Tryzelaar <erick.tryzelaar@gmail.com>, David Tolnay <dtolnay@gmail.com> |
| serde_json | 1.0.154 | MIT OR Apache-2.0 | Erick Tryzelaar, David Tolnay, and serde_json contributors |
| sha2 | 0.10.9 | MIT OR Apache-2.0 | RustCrypto Developers |
| sysinfo | 0.37.2 | MIT | Guillaume Gomez <guillaume1.gomez@gmail.com> |
| tauri | 2.12.5 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-build | 2.7.4 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-plugin-dialog | 2.8.4 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-plugin-opener | 2.7.2 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| thiserror | 2.0.21 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| tokio | 1.54.1 | MIT | Tokio Contributors <team@tokio.rs> |
| trash | 5.2.9 | MIT | Artur Kovacs <kovacs.artur.barnabas@gmail.com> |
| url | 2.5.8 | MIT OR Apache-2.0 | The rust-url developers |
| uuid | 1.29.0 | Apache-2.0 OR MIT | Ashley Mannix<ashleymannix@live.com.au>, Dylan DPC<dylan.dpc@gmail.com>, Hunar Roop Kahlon<hunar.roop@gmail.com> |
| walkdir | 2.5.0 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |

### Additional Crate Notices

* **`uds_windows 1.2.1` (`THIRDPARTYNOTICES`):** Present in `Cargo.lock` as a Windows-conditional dependency of `zbus 5.19.0` (which is itself only enabled on Linux/BSD via `tauri-plugin-opener 2.7.2`, so `uds_windows` is not linked into Windows runtime binaries under the current dependency graph). If `uds_windows` is ever compiled into a Windows runtime binary, its `THIRDPARTYNOTICES` file requires attribution for the following MIT-licensed components: `rust` (Copyright 2016 The Rust Project Developers), `mio` (Copyright (c) 2014 Carl Lerche and other MIO contributors), and `miow` (Copyright (c) 2014 Alex Crichton).
* **`cfg_aliases 0.2.2` (`NOTICES.md`):** Includes macro code derived from `tectonic_cfg_support::target_cfg!` (MIT License, https://github.com/tectonic-typesetting/tectonic).
* **`r-efi 5.3.0` / `6.0.0`:** Dual/tri-licensed under `MIT OR Apache-2.0 OR LGPL-2.1-or-later`; used under MIT / Apache-2.0.

### Transitive Rust Crates (536 crate versions, 500 unique crates total including direct dependencies)

Generated from `cargo metadata` (all target platforms). Source code of all crates.io dependencies is
available at `https://crates.io/crates/<name>/<version>`.

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| adler2 | 2.0.1 | 0BSD OR MIT OR Apache-2.0 | Jonas Schievink <jonasschievink@gmail.com>, oyvindln <oyvindln@users.noreply.github.com> |
| aho-corasick | 1.1.5 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| alloc-no-stdlib | 2.0.4 | BSD-3-Clause | Daniel Reiter Horn <danielrh@dropbox.com> |
| alloc-no-stdlib | 3.0.0 | BSD-3-Clause | Daniel Reiter Horn <danielrh@dropbox.com> |
| alloc-stdlib | 0.2.4 | BSD-3-Clause | Daniel Reiter Horn <danielrh@dropbox.com> |
| alloc-stdlib | 0.3.0 | BSD-3-Clause | Daniel Reiter Horn <danielrh@dropbox.com> |
| android_system_properties | 0.1.6 | MIT OR Apache-2.0 | Nicolas Silva <nical@fastmail.com> |
| anyhow | 1.0.104 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| arrayvec | 0.7.8 | MIT OR Apache-2.0 | bluss |
| async-broadcast | 0.7.2 | MIT OR Apache-2.0 | Stjepan Glavina <stjepang@gmail.com>, Yoshua Wuyts <yoshuawuyts@gmail.com>, Zeeshan Ali Khan <zeeshanak@gnome.org> |
| async-channel | 2.5.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| async-executor | 1.14.1 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, John Nunley <dev@notgull.net> |
| async-io | 2.6.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| async-lock | 3.4.2 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| async-process | 2.5.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| async-recursion | 1.2.0 | MIT OR Apache-2.0 | Robert Usher <266585+dcchut@users.noreply.github.com> |
| async-signal | 0.2.14 | Apache-2.0 OR MIT | John Nunley <dev@notgull.net> |
| async-task | 4.7.1 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| async-trait | 0.1.92 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| atk | 0.18.2 | MIT | The gtk-rs Project Developers |
| atk-sys | 0.18.2 | MIT | The gtk-rs Project Developers |
| atomic-waker | 1.1.2 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, Contributors to futures-rs |
| autocfg | 1.5.1 | Apache-2.0 OR MIT | Josh Stone <cuviper@gmail.com> |
| base64 | 0.21.7 | MIT OR Apache-2.0 | Alice Maz <alice@alicemaz.com>, Marshall Pierce <marshall@mpierce.org> |
| base64 | 0.23.1 | MIT OR Apache-2.0 | Marshall Pierce <marshall@mpierce.org> |
| bit-set | 0.8.0 | Apache-2.0 OR MIT | Alexis Beingessner <a.beingessner@gmail.com> |
| bit-vec | 0.8.0 | Apache-2.0 OR MIT | Alexis Beingessner <a.beingessner@gmail.com> |
| bitflags | 1.3.2 | MIT OR Apache-2.0 | The Rust Project Developers |
| bitflags | 2.13.2 | MIT OR Apache-2.0 | The Rust Project Developers |
| block-buffer | 0.10.4 | MIT OR Apache-2.0 | RustCrypto Developers |
| block2 | 0.6.2 | MIT | Mads Marquart <mads@marquart.dk> |
| blocking | 1.7.0 | Apache-2.0 OR MIT | Contributors |
| brotli | 8.0.4 | BSD-3-Clause AND MIT | Daniel Reiter Horn <danielrh@dropbox.com>, The Brotli Authors |
| brotli | 9.1.1 | BSD-3-Clause AND MIT | Daniel Reiter Horn <danielrh@dropbox.com>, The Brotli Authors |
| brotli-decompressor | 5.0.3 | BSD-3-Clause OR MIT | Daniel Reiter Horn <danielrh@dropbox.com>, The Brotli Authors |
| brotli-decompressor | 6.2.0 | BSD-3-Clause OR MIT | Daniel Reiter Horn <danielrh@dropbox.com>, The Brotli Authors |
| bs58 | 0.5.1 | MIT OR Apache-2.0 | Copyright (c) 2016 The roaring-rs developers |
| bumpalo | 3.20.3 | MIT OR Apache-2.0 | Nick Fitzgerald <fitzgen@gmail.com> |
| bytemuck | 1.25.2 | Zlib OR Apache-2.0 OR MIT | Lokathor <zefria@gmail.com> |
| byteorder | 1.5.0 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| byteorder-lite | 0.1.0 | Unlicense OR MIT | Copyright (c) 2015 Andrew Gallant |
| bytes | 1.12.1 | MIT | Carl Lerche <me@carllerche.com>, Sean McArthur <sean@seanmonstar.com> |
| cairo-rs | 0.18.5 | MIT | The gtk-rs Project Developers |
| cairo-sys-rs | 0.18.2 | MIT | The gtk-rs Project Developers |
| camino | 1.2.6 | MIT OR Apache-2.0 | Without Boats <saoirse@without.boats>, Ashley Williams <ashley666ashley@gmail.com>, Steve Klabnik <steve@steveklabnik.com>, Rain <rain@sunshowers.io> |
| cargo-platform | 0.1.9 | MIT OR Apache-2.0 | Contributors |
| cargo_metadata | 0.19.2 | MIT | Oliver Schneider <git-spam-no-reply9815368754983@oli-obk.de> |
| cargo_toml | 1.0.1 | Apache-2.0 OR MIT | Kornel <kornel@geekhood.net> |
| cc | 1.10.0 | MIT OR Apache-2.0 | Copyright (c) 2014 Alex Crichton |
| cesu8 | 1.1.0 | Apache-2.0 OR MIT | Eric Kidd <git@randomhacks.net> |
| cfb | 0.14.0 | MIT | Matthew D. Steele <mdsteele@alum.mit.edu> |
| cfg-expr | 0.15.8 | MIT OR Apache-2.0 | Embark <opensource@embark-studios.com>, Jake Shadle <jake.shadle@embark-studios.com> |
| cfg-if | 1.0.5 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com> |
| cfg_aliases | 0.2.2 | MIT | Zicklag <zicklag@katharostech.com> |
| chacha20 | 0.10.2 | MIT OR Apache-2.0 | RustCrypto Developers |
| color_quant | 1.1.0 | MIT | nwin <nwin@users.noreply.github.com> |
| combine | 4.6.9 | MIT | Markus Westerlind <marwes91@gmail.com> |
| concurrent-queue | 2.5.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, Taiki Endo <te316e89@gmail.com>, John Nunley <dev@notgull.net> |
| constant_time_eq | 0.4.2 | CC0-1.0 OR MIT-0 OR Apache-2.0 | Cesar Eduardo Barros <cesarb@cesarb.eti.br> |
| cookie | 0.18.2 | MIT OR Apache-2.0 | Sergio Benitez <sb@sergio.bz>, Alex Crichton <alex@alexcrichton.com> |
| core-foundation | 0.10.1 | MIT OR Apache-2.0 | The Servo Project Developers |
| core-foundation | 0.9.4 | MIT OR Apache-2.0 | The Servo Project Developers |
| core-foundation-sys | 0.8.7 | MIT OR Apache-2.0 | The Servo Project Developers |
| core-graphics | 0.25.0 | MIT OR Apache-2.0 | The Servo Project Developers |
| core-graphics-types | 0.2.0 | MIT OR Apache-2.0 | The Servo Project Developers |
| cpufeatures | 0.2.17 | MIT OR Apache-2.0 | RustCrypto Developers |
| cpufeatures | 0.3.1 | MIT OR Apache-2.0 | RustCrypto Developers |
| crc | 3.4.0 | MIT OR Apache-2.0 | Rui Hu <code@mrhooray.com>, Akhil Velagapudi <4@4khil.com> |
| crc-catalog | 2.5.0 | MIT OR Apache-2.0 | Akhil Velagapudi <akhilvelagapudi@gmail.com> |
| crc32fast | 1.5.3 | MIT OR Apache-2.0 | Sam Rijs <srijs@airpost.net>, Alex Crichton <alex@alexcrichton.com> |
| crossbeam-channel | 0.5.17 | MIT OR Apache-2.0 | Copyright (c) 2019 The Crossbeam Project Developers |
| crossbeam-deque | 0.8.8 | MIT OR Apache-2.0 | Copyright (c) 2019 The Crossbeam Project Developers |
| crossbeam-epoch | 0.9.21 | MIT OR Apache-2.0 | Copyright (c) 2019 The Crossbeam Project Developers |
| crossbeam-utils | 0.8.23 | MIT OR Apache-2.0 | Copyright (c) 2019 The Crossbeam Project Developers |
| crunchy | 0.2.4 | MIT | Eira Fransham <jackefransham@gmail.com> |
| crypto-common | 0.1.7 | MIT OR Apache-2.0 | RustCrypto Developers |
| cssparser | 0.37.0 | MPL-2.0 | Simon Sapin <simon.sapin@exyr.org> |
| cssparser-macros | 0.7.1 | MPL-2.0 | Simon Sapin <simon.sapin@exyr.org> |
| ctor | 1.0.13 | Apache-2.0 OR MIT | Matt Mastracci <matthew@mastracci.com> |
| darling | 0.24.1 | MIT | Ted Driggs <ted.driggs@outlook.com> |
| darling_core | 0.24.1 | MIT | Ted Driggs <ted.driggs@outlook.com> |
| darling_macro | 0.24.1 | MIT | Ted Driggs <ted.driggs@outlook.com> |
| dbus | 0.9.12 | Apache-2.0 OR MIT | David Henningsson <diwic@ubuntu.com> |
| defmt | 1.2.0 | MIT OR Apache-2.0 | The Knurling-rs developers |
| defmt-macros | 1.2.0 | MIT OR Apache-2.0 | The Knurling-rs developers |
| defmt-parser | 1.1.0 | MIT OR Apache-2.0 | The Knurling-rs developers |
| deranged | 0.5.9 | MIT OR Apache-2.0 | Jacob Pratt <jacob@jhpratt.dev> |
| derive_more | 2.1.1 | MIT | Jelte Fennema <github-tech@jeltef.nl> |
| derive_more-impl | 2.1.1 | MIT | Jelte Fennema <github-tech@jeltef.nl> |
| digest | 0.10.7 | MIT OR Apache-2.0 | RustCrypto Developers |
| dirs | 7.0.0 | MIT OR Apache-2.0 | Simon Ochsenreither <simon@ochsenreither.de> |
| dirs-sys | 0.5.0 | MIT OR Apache-2.0 | Simon Ochsenreither <simon@ochsenreither.de> |
| dispatch2 | 0.3.1 | Zlib OR Apache-2.0 OR MIT | Mads Marquart <mads@marquart.dk>, Mary <mary@mary.zone> |
| displaydoc | 0.2.7 | MIT OR Apache-2.0 | Jane Lusby <jlusby@yaah.dev> |
| dlopen2 | 0.8.2 | MIT | Szymon Wieloch <szymon.wieloch@gmail.com>, Ahmed Masud <ahmed.masud@saf.ai>, OpenByte <development.openbyte@gmail.com> |
| dlopen2_derive | 0.4.3 | MIT | Szymon Wieloch <szymon.wieloch@gmail.com>, OpenByte <development.openbyte@gmail.com> |
| dom_query | 0.28.0 | MIT | niklak <morgenpurple@gmail.com>, importcjj <importcjj@gmail.com> |
| dpi | 0.1.2 | Apache-2.0 AND MIT | Copyright (c) 2018 Jorge Aparicio; Copyright © 2005-2020 Rich Felker, et al |
| dtoa | 1.0.11 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| dtoa-short | 0.3.5 | MPL-2.0 | Xidorn Quan <me@upsuper.org> |
| dunce | 1.0.5 | CC0-1.0 OR MIT-0 OR Apache-2.0 | Kornel <kornel@geekhood.net> |
| dyn-clone | 1.0.20 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| either | 1.19.0 | MIT OR Apache-2.0 | Copyright (c) 2015 Ulrik Sverdrup (bluss) and contributors |
| embed-resource | 3.0.12 | MIT | наб <nabijaczleweli@nabijaczleweli.xyz>, Cat Plus Plus <piotrlegnica@piotrl.pl>, Liigo <liigo@qq.com>, azyobuzin <azyobuzin@users.sourceforge.jp>, Peter Atashian <retep998@gmail.com>, pravic <ehysta@gmail.com>, Gabriel Majeri <gabriel.majeri6@gmail.com>, SonnyX, Johan Andersson <repi@repi.se>, Jordan Poles <jpdev.noreply@gmail.com>, MSxDOS <melcodos@gmail.com>, Jim McGrath <jimmc2@gmail.com>, roblabla <unfiltered@roblab.la>, Jasper Bekkers <jasper@traverseresearch.nl>, Richard Markiewicz <rmarkiewicz@devolutions.net>, Emerson de Freitas Barcelos <emersonfxbx@gmail.com>, Li Keqing <me@kaze.ai>, Alexis Bourget <alexis.bourget@gmail.com>, Michael Farrell <micolous+git@gmail.com>, Jacob Okamoto <oko@oko.io>, Marijn Suijten <marijn@traverseresearch.nl>, Lucas Nogueira <lucas@tauri.app>, CharlesChen0823 <yongchen0823@gmail.com>, Daniel Schaefer <dhs@frame.work>, Rene Leonhardt, ssrlive, Kan-Ru Chen <kanru@kanru.info>, Tony <legendmastertony@gmail.com>, Berrysoft <Strawberry_Str@hotmail.com>, Marcus Ahlberg <marcus.ahlberg@kvaser.com>, Thomas Eizinger <thomas@eizinger.io> |
| embed_plist | 1.2.2 | MIT OR Apache-2.0 | Nikolai Vazquez <hello@nikolaivazquez.com> |
| endi | 1.1.1 | MIT | Zeeshan Ali Khan <zeenix@gmail.com> |
| enumflags2 | 0.7.12 | MIT OR Apache-2.0 | maik klein <maikklein@googlemail.com>, Maja Kądziołka <maya@compilercrim.es> |
| enumflags2_derive | 0.7.12 | MIT OR Apache-2.0 | maik klein <maikklein@googlemail.com>, Maja Kądziołka <maya@compilercrim.es> |
| equivalent | 1.0.3 | Apache-2.0 OR MIT | Copyright (c) 2016–2023 indexmap contributors |
| erased-serde | 0.4.11 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| errno | 0.3.14 | MIT OR Apache-2.0 | Chris Wong <lambda.fairy@gmail.com>, Dan Gohman <dev@sunfishcode.online> |
| event-listener | 5.4.2 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, John Nunley <dev@notgull.net> |
| event-listener-strategy | 0.5.4 | Apache-2.0 OR MIT | John Nunley <dev@notgull.net> |
| fallible-iterator | 0.3.0 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| fallible-streaming-iterator | 0.1.9 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| fastrand | 2.5.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com> |
| fax | 0.2.7 | MIT | Sebastian K <s3bk@protonmail.com> |
| fdeflate | 0.3.7 | MIT OR Apache-2.0 | The image-rs Developers |
| field-offset | 0.3.6 | MIT OR Apache-2.0 | Diggory Blake <diggsey@googlemail.com> |
| find-msvc-tools | 0.1.15 | MIT OR Apache-2.0 | Copyright (c) 2014 Alex Crichton |
| flate2 | 1.1.10 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com>, Josh Triplett <josh@joshtriplett.org> |
| fnv | 1.0.7 | Apache-2.0 OR MIT | Alex Crichton <alex@alexcrichton.com> |
| foldhash | 0.2.0 | Zlib | Orson Peters <orsonpeters@gmail.com> |
| foreign-types | 0.5.0 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| foreign-types-macros | 0.2.4 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| foreign-types-shared | 0.3.1 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| form_urlencoded | 1.2.2 | MIT OR Apache-2.0 | The rust-url developers |
| futures-channel | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-core | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-executor | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-io | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-lite | 2.6.1 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, Contributors to futures-rs |
| futures-macro | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-sink | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-task | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | Copyright (c) 2016 Alex Crichton; Copyright (c) 2017 The Tokio Authors |
| gdk | 0.18.2 | MIT | The gtk-rs Project Developers |
| gdk-pixbuf | 0.18.5 | MIT | The gtk-rs Project Developers |
| gdk-pixbuf-sys | 0.18.0 | MIT | The gtk-rs Project Developers |
| gdk-sys | 0.18.2 | MIT | The gtk-rs Project Developers |
| gdkwayland-sys | 0.18.2 | MIT | The gtk-rs Project Developers |
| gdkx11 | 0.18.2 | MIT | The gtk-rs Project Developers |
| gdkx11-sys | 0.18.2 | MIT | The gtk-rs Project Developers |
| generic-array | 0.14.7 | MIT | Bartłomiej Kamiński <fizyk20@gmail.com>, Aaron Trent <novacrazy@gmail.com> |
| getrandom | 0.2.17 | MIT OR Apache-2.0 | The Rand Project Developers |
| getrandom | 0.3.4 | MIT OR Apache-2.0 | The Rand Project Developers |
| getrandom | 0.4.3 | MIT OR Apache-2.0 | The Rand Project Developers |
| gif | 0.14.2 | MIT OR Apache-2.0 | The image-rs Developers |
| gio | 0.18.4 | MIT | The gtk-rs Project Developers |
| gio-sys | 0.18.1 | MIT | The gtk-rs Project Developers |
| glib | 0.18.5 | MIT | The gtk-rs Project Developers |
| glib-macros | 0.18.5 | MIT | The gtk-rs Project Developers |
| glib-sys | 0.18.1 | MIT | The gtk-rs Project Developers |
| glob | 0.3.4 | MIT OR Apache-2.0 | The Rust Project Developers |
| gobject-sys | 0.18.0 | MIT | The gtk-rs Project Developers |
| gtk | 0.18.2 | MIT | The gtk-rs Project Developers |
| gtk-sys | 0.18.2 | MIT | The gtk-rs Project Developers |
| gtk3-macros | 0.18.2 | MIT | The gtk-rs Project Developers |
| half | 2.7.1 | MIT OR Apache-2.0 | Kathryn Long <squeeself@gmail.com> |
| hashbrown | 0.12.3 | MIT OR Apache-2.0 | Amanieu d'Antras <amanieu@gmail.com> |
| hashbrown | 0.17.1 | MIT OR Apache-2.0 | Copyright (c) 2016 Amanieu d'Antras |
| hashlink | 0.12.2 | MIT OR Apache-2.0 | Contributors |
| heck | 0.4.1 | MIT OR Apache-2.0 | Without Boats <woboats@gmail.com> |
| heck | 0.5.0 | MIT OR Apache-2.0 | Copyright (c) 2015 The Rust Project Developers |
| hermit-abi | 0.5.3 | MIT OR Apache-2.0 | Contributors |
| hex | 0.4.3 | MIT OR Apache-2.0 | KokaKiwi <kokakiwi@kokakiwi.net> |
| html5ever | 0.39.0 | MIT OR Apache-2.0 | The html5ever Project Developers |
| http | 1.5.0 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com>, Carl Lerche <me@carllerche.com>, Sean McArthur <sean@seanmonstar.com> |
| http-body | 1.1.0 | MIT | Carl Lerche <me@carllerche.com>, Lucio Franco <luciofranco14@gmail.com>, Sean McArthur <sean@seanmonstar.com> |
| http-body-util | 0.1.5 | MIT | Carl Lerche <me@carllerche.com>, Lucio Franco <luciofranco14@gmail.com>, Sean McArthur <sean@seanmonstar.com> |
| httparse | 1.10.1 | MIT OR Apache-2.0 | Sean McArthur <sean@seanmonstar.com> |
| hyper | 1.12.0 | MIT | Sean McArthur <sean@seanmonstar.com> |
| hyper-rustls | 0.27.10 | Apache-2.0 OR ISC OR MIT | Copyright (c) 2016, Joseph Birr-Pixton <jpixton@gmail.com |
| hyper-util | 0.1.21 | MIT | Sean McArthur <sean@seanmonstar.com> |
| iana-time-zone | 0.1.65 | MIT OR Apache-2.0 | Andrew Straw <strawman@astraw.com>, René Kijewski <rene.kijewski@fu-berlin.de>, Ryan Lopopolo <rjl@hyperbo.la> |
| iana-time-zone-haiku | 0.1.2 | MIT OR Apache-2.0 | René Kijewski <crates.io@k6i.de> |
| ico | 0.6.0 | MIT | Matthew D. Steele <mdsteele@alum.mit.edu> |
| icu_collections | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_locale_core | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_normalizer | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_normalizer_data | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_properties | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_properties_data | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| icu_provider | 2.4.0 | Unicode-3.0 | The ICU4X Project Developers |
| ident_case | 1.0.1 | MIT OR Apache-2.0 | Ted Driggs <ted.driggs@outlook.com> |
| idna | 1.1.0 | MIT OR Apache-2.0 | The rust-url developers |
| idna_adapter | 1.2.2 | Apache-2.0 OR MIT | The rust-url developers |
| image-webp | 0.2.4 | MIT OR Apache-2.0 | Contributors |
| indexmap | 1.9.3 | Apache-2.0 OR MIT | Copyright (c) 2016–2017 bluss and Josh Stone (indexmap contributors) |
| indexmap | 2.14.2 | Apache-2.0 OR MIT | Copyright (c) 2016–2017 bluss and Josh Stone (indexmap contributors) |
| infer | 0.22.0 | MIT | Bojan <dbojan@gmail.com> |
| ipnet | 2.12.2 | MIT OR Apache-2.0 | Kris Price <kris@krisprice.nz> |
| is-docker | 0.2.0 | MIT | Sean Larkin <TheLarkInn@users.noreply.github.com> |
| is-wsl | 0.4.0 | MIT | Sean Larkin <TheLarkInn@users.noreply.github.com> |
| itoa | 1.0.18 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| javascriptcore-rs | 1.1.2 | MIT | Copyright (c) 2013-2021, The Gtk-rs Project Developers; Copyright (c) 2021, Tauri Programme within The Commons Conservancy |
| javascriptcore-rs-sys | 1.1.1 | MIT | The Gtk-rs Project Developers |
| jiff | 0.2.38 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| jiff-core | 0.1.1 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| jiff-static | 0.2.38 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| jiff-tzdb | 0.1.9 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| jiff-tzdb-platform | 0.1.3 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| jni | 0.21.1 | MIT OR Apache-2.0 | Josh Chase <josh@prevoty.com> |
| jni-sys | 0.3.1 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com> |
| jni-sys | 0.4.1 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com>, Robert Bragg <robert@sixbynine.org> |
| jni-sys-macros | 0.4.1 | MIT OR Apache-2.0 | Robert Bragg <robert@sixbynine.org> |
| js-sys | 0.3.107 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| json-patch | 4.2.0 | MIT OR Apache-2.0 | Ivan Dubrov <dubrov.ivan@gmail.com> |
| jsonptr | 0.7.1 | MIT OR Apache-2.0 | chance dinkins, André Sá de Mello <codasm@pm.me>, Oliver Wangler <oliver@wngr.de> |
| keyboard-types | 0.8.3 | MIT OR Apache-2.0 | Pyfisch <pyfisch@posteo.org> |
| libappindicator | 0.9.0 | Apache-2.0 OR MIT | Copyright (c) 2017-2021 qDot; Copyright (c) 2021 Tauri Apps Contributors |
| libappindicator-sys | 0.9.0 | Apache-2.0 OR MIT | Contributors |
| libc | 0.2.191 | MIT OR Apache-2.0 | Copyright (c) The Rust Project Developers |
| libdbus-sys | 0.2.7 | Apache-2.0 OR MIT | David Henningsson <diwic@ubuntu.com> |
| libloading | 0.7.4 | ISC | Simonas Kazlauskas <libloading@kazlauskas.me> |
| libredox | 0.1.25 | MIT | 4lDO2 <4lDO2@protonmail.com> |
| libsqlite3-sys | 0.40.0 | MIT | The rusqlite developers |
| linux-raw-sys | 0.12.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Dan Gohman <dev@sunfishcode.online> |
| litemap | 0.8.3 | Unicode-3.0 | The ICU4X Project Developers |
| lock_api | 0.4.14 | MIT OR Apache-2.0 | Amanieu d'Antras <amanieu@gmail.com> |
| log | 0.4.34 | MIT OR Apache-2.0 | The Rust Project Developers |
| lru-slab | 0.1.3 | MIT OR Apache-2.0 OR Zlib | Benjamin Saunders <ben.e.saunders@gmail.com> |
| markup5ever | 0.39.0 | MIT OR Apache-2.0 | The html5ever Project Developers |
| memchr | 2.8.3 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com>, bluss |
| memoffset | 0.9.1 | MIT | Gilad Naaman <gilad.naaman@gmail.com> |
| mime | 0.3.17 | MIT OR Apache-2.0 | Sean McArthur <sean@seanmonstar.com> |
| mime_guess | 2.0.5 | MIT | Austin Bonander <austin.bonander@gmail.com> |
| miniz_oxide | 0.8.9 | MIT OR Zlib OR Apache-2.0 | Frommi <daniil.liferenko@gmail.com>, oyvindln <oyvindln@users.noreply.github.com>, Rich Geldreich richgel99@gmail.com |
| miniz_oxide | 0.9.1 | MIT OR Zlib OR Apache-2.0 | Frommi <daniil.liferenko@gmail.com>, oyvindln <oyvindln@users.noreply.github.com>, Rich Geldreich richgel99@gmail.com |
| mio | 1.2.4 | MIT | Carl Lerche <me@carllerche.com>, Thomas de Zeeuw <thomasdezeeuw@gmail.com>, Tokio Contributors <team@tokio.rs> |
| moxcms | 0.8.1 | BSD-3-Clause OR Apache-2.0 | Radzivon Bartoshyk |
| muda | 0.20.0 | Apache-2.0 OR MIT | Copyright (c) 2022-2022 Tauri Programme within The Commons Conservancy |
| mutate_once | 0.1.2 | BSD-2-Clause | KAMADA Ken'ichi <kamada@nanohz.org> |
| ndk | 0.9.0 | MIT OR Apache-2.0 | The Rust Mobile contributors |
| ndk-context | 0.1.1 | MIT OR Apache-2.0 | The Rust Windowing contributors |
| ndk-sys | 0.6.0+11769913 | MIT OR Apache-2.0 | The Rust Windowing contributors |
| new_debug_unreachable | 1.0.6 | MIT | Matt Brubeck <mbrubeck@limpet.net>, Jonathan Reem <jonathan.reem@gmail.com> |
| ntapi | 0.4.3 | Apache-2.0 OR MIT | MSxDOS <melcodos@gmail.com> |
| num-conv | 0.2.2 | MIT OR Apache-2.0 | Jacob Pratt <jacob@jhpratt.dev> |
| num-traits | 0.2.19 | MIT OR Apache-2.0 | The Rust Project Developers |
| num_enum | 0.7.6 | BSD-3-Clause OR MIT OR Apache-2.0 | Daniel Wagner-Hall <dawagner@gmail.com>, Daniel Henry-Mantilla <daniel.henry.mantilla@gmail.com>, Vincent Esche <regexident@gmail.com> |
| num_enum_derive | 0.7.6 | BSD-3-Clause OR MIT OR Apache-2.0 | Daniel Wagner-Hall <dawagner@gmail.com>, Daniel Henry-Mantilla <daniel.henry.mantilla@gmail.com>, Vincent Esche <regexident@gmail.com> |
| objc2 | 0.6.5 | MIT | Mads Marquart <mads@marquart.dk> |
| objc2-app-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-cloud-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-data | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-foundation | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-graphics | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-image | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-location | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-core-text | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-encode | 4.1.0 | MIT | Mads Marquart <mads@marquart.dk> |
| objc2-exception-helper | 0.1.1 | Zlib OR Apache-2.0 OR MIT | Mads Marquart <mads@marquart.dk> |
| objc2-foundation | 0.3.2 | MIT | Contributors |
| objc2-io-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-io-surface | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-quartz-core | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-ui-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-user-notifications | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| objc2-web-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | Contributors |
| once_cell | 1.21.4 | MIT OR Apache-2.0 | Aleksey Kladov <aleksey.kladov@gmail.com> |
| open | 5.4.5 | MIT | Sebastian Thiel <byronimo@gmail.com> |
| option-ext | 0.2.0 | MPL-2.0 | Simon Ochsenreither <simon@ochsenreither.de> |
| ordered-stream | 0.2.0 | MIT OR Apache-2.0 | Daniel De Graaf <code@danieldg.net>, Zeeshan Ali Khan <zeeshanak@gnome.org> |
| pango | 0.18.3 | MIT | The gtk-rs Project Developers |
| pango-sys | 0.18.0 | MIT | The gtk-rs Project Developers |
| parking | 2.2.1 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, The Rust Project Developers |
| parking_lot | 0.12.5 | MIT OR Apache-2.0 | Amanieu d'Antras <amanieu@gmail.com> |
| parking_lot_core | 0.9.12 | MIT OR Apache-2.0 | Amanieu d'Antras <amanieu@gmail.com> |
| pastey | 0.2.3 | MIT OR Apache-2.0 | Aditya Kumar <git@adityais.dev>, David Tolnay <dtolnay@gmail.com> |
| phf | 0.13.1 | MIT | Steven Fackler <sfackler@gmail.com> |
| phf_codegen | 0.13.1 | MIT | Steven Fackler <sfackler@gmail.com> |
| phf_generator | 0.13.1 | MIT | Steven Fackler <sfackler@gmail.com> |
| phf_macros | 0.13.1 | MIT | Steven Fackler <sfackler@gmail.com> |
| phf_shared | 0.13.1 | MIT | Steven Fackler <sfackler@gmail.com> |
| pin-project-lite | 0.2.17 | Apache-2.0 OR MIT | Contributors |
| piper | 0.2.5 | MIT OR Apache-2.0 | Stjepan Glavina <stjepang@gmail.com>, John Nunley <dev@notgull.net> |
| pkg-config | 0.3.34 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com> |
| plist | 1.10.3 | MIT | Ed Barnard <eabarnard@gmail.com> |
| png | 0.18.1 | MIT OR Apache-2.0 | The image-rs Developers |
| polling | 3.11.0 | Apache-2.0 OR MIT | Stjepan Glavina <stjepang@gmail.com>, John Nunley <dev@notgull.net> |
| portable-atomic | 1.15.0 | Apache-2.0 OR MIT | Contributors |
| portable-atomic-util | 0.2.8 | Apache-2.0 OR MIT | Contributors |
| potential_utf | 0.1.6 | Unicode-3.0 | The ICU4X Project Developers |
| powerfmt | 0.2.1 | MIT OR Apache-2.0 | Jacob Pratt <jacob@jhpratt.dev> |
| precomputed-hash | 0.1.1 | MIT | Emilio Cobos Álvarez <emilio@crisal.io> |
| proc-macro-crate | 1.3.1 | MIT OR Apache-2.0 | Bastian Köcher <git@kchr.de> |
| proc-macro-crate | 2.0.2 | MIT OR Apache-2.0 | Bastian Köcher <git@kchr.de> |
| proc-macro-crate | 3.5.0 | MIT OR Apache-2.0 | Bastian Köcher <git@kchr.de> |
| proc-macro-error | 1.0.4 | MIT OR Apache-2.0 | CreepySkeleton <creepy-skeleton@yandex.ru> |
| proc-macro-error-attr | 1.0.4 | MIT OR Apache-2.0 | CreepySkeleton <creepy-skeleton@yandex.ru> |
| proc-macro2 | 1.0.107 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com>, Alex Crichton <alex@alexcrichton.com> |
| pxfm | 0.1.30 | BSD-3-Clause OR Apache-2.0 | Radzivon Bartoshyk |
| quick-error | 2.0.1 | MIT OR Apache-2.0 | Paul Colomiets <paul@colomiets.name>, Colin Kiegel <kiegel@gmx.de> |
| quick-xml | 0.41.0 | MIT | Copyright (c) 2016 Johann Tuffe |
| quick-xml | 0.42.0 | MIT | Copyright (c) 2016 Johann Tuffe |
| quinn | 0.11.12 | MIT OR Apache-2.0 | Copyright (c) 2018 The quinn Developers |
| quinn-proto | 0.11.19 | MIT OR Apache-2.0 | Copyright (c) 2018 The quinn Developers |
| quinn-udp | 0.5.16 | MIT OR Apache-2.0 | Copyright (c) 2018 The quinn Developers |
| quote | 1.0.47 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| r-efi | 5.3.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | Contributors |
| r-efi | 6.0.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | Contributors |
| rand | 0.10.3 | MIT OR Apache-2.0 | The Rand Project Developers, The Rust Project Developers |
| rand_core | 0.10.1 | MIT OR Apache-2.0 | The Rand Project Developers |
| rand_pcg | 0.10.2 | MIT OR Apache-2.0 | The Rand Project Developers |
| raw-window-handle | 0.6.2 | MIT OR Apache-2.0 OR Zlib | Osspial <osspial@gmail.com> |
| rayon-core | 1.13.0 | MIT OR Apache-2.0 | Copyright (c) 2010 The Rust Project Developers |
| redox_syscall | 0.5.18 | MIT | Jeremy Soller <jackpot51@gmail.com> |
| redox_users | 0.5.3 | MIT | Jose Narvaez <goyox86@gmail.com>, Wesley Hershberger <mggmugginsmc@gmail.com> |
| ref-cast | 1.0.27 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| ref-cast-impl | 1.0.27 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| regex-automata | 0.4.18 | MIT OR Apache-2.0 | The Rust Project Developers, Andrew Gallant <jamslam@gmail.com> |
| regex-syntax | 0.8.11 | MIT OR Apache-2.0 | The Rust Project Developers, Andrew Gallant <jamslam@gmail.com> |
| reqwest | 0.13.5 | MIT OR Apache-2.0 | Sean McArthur <sean@seanmonstar.com> |
| rfd | 0.17.2 | MIT | Poly <marynczak.bartlomiej@gmail.com> |
| ring | 0.17.14 | Apache-2.0 AND ISC | Copyright 2015-2025 Brian Smith |
| rsqlite-vfs | 0.2.0 | MIT | Contributors |
| rustc-hash | 2.1.3 | Apache-2.0 OR MIT | The Rust Project Developers |
| rustc_version | 0.4.1 | MIT OR Apache-2.0 | Copyright (c) 2016 The Rust Project Developers |
| rustix | 1.1.6 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Dan Gohman <dev@sunfishcode.online>, Jakub Konka <kubkon@jakubkonka.com> |
| rustls | 0.23.46 | Apache-2.0 OR ISC OR MIT | Copyright (c) 2016, Joseph Birr-Pixton <jpixton@gmail.com |
| rustls-pki-types | 1.15.1 | MIT OR Apache-2.0 | Copyright (c) 2023 Dirkjan Ochtman <dirkjan@ochtman.nl |
| rustls-webpki | 0.103.16 | ISC | Copyright 2015 Brian Smith |
| rustversion | 1.0.23 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 | David Tolnay <dtolnay@gmail.com> |
| same-file | 1.0.6 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| schemars | 0.8.22 | MIT | Graham Esau <gesau@hotmail.co.uk> |
| schemars | 0.9.0 | MIT | Graham Esau <gesau@hotmail.co.uk> |
| schemars | 1.2.3 | MIT | Graham Esau <gesau@hotmail.co.uk> |
| schemars_derive | 0.8.22 | MIT | Graham Esau <gesau@hotmail.co.uk> |
| scopeguard | 1.2.0 | MIT OR Apache-2.0 | bluss |
| security-framework | 2.11.1 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com>, Kornel <kornel@geekhood.net> |
| security-framework | 3.7.0 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com>, Kornel <kornel@geekhood.net> |
| security-framework-sys | 2.17.0 | MIT OR Apache-2.0 | Steven Fackler <sfackler@gmail.com>, Kornel <kornel@geekhood.net> |
| selectors | 0.38.0 | MPL-2.0 | The Servo Project Developers |
| semver | 1.0.28 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| serde-untagged | 0.1.9 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| serde_core | 1.0.229 | MIT OR Apache-2.0 | Erick Tryzelaar <erick.tryzelaar@gmail.com>, David Tolnay <dtolnay@gmail.com> |
| serde_derive | 1.0.229 | MIT OR Apache-2.0 | Erick Tryzelaar <erick.tryzelaar@gmail.com>, David Tolnay <dtolnay@gmail.com> |
| serde_derive_internals | 0.29.1 | MIT OR Apache-2.0 | Erick Tryzelaar <erick.tryzelaar@gmail.com>, David Tolnay <dtolnay@gmail.com> |
| serde_repr | 0.1.21 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| serde_spanned | 0.6.9 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| serde_spanned | 1.1.2 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| serde_urlencoded | 0.7.1 | MIT OR Apache-2.0 | Anthony Ramine <n.oxyde@gmail.com> |
| serde_with | 3.24.0 | MIT OR Apache-2.0 | Jonas Bushart, Marcin Kaźmierczak |
| serde_with_macros | 3.24.0 | MIT OR Apache-2.0 | Jonas Bushart |
| serialize-to-javascript | 0.1.2 | MIT OR Apache-2.0 | Chip Reed <chip@chip.sh> |
| serialize-to-javascript-impl | 0.1.2 | MIT OR Apache-2.0 | Chip Reed <chip@chip.sh> |
| servo_arc | 0.4.3 | MIT OR Apache-2.0 | The Servo Project Developers |
| shlex | 2.0.1 | MIT OR Apache-2.0 | comex <comexk@gmail.com>, Fenhl <fenhl@fenhl.net>, Adrian Taylor <adetaylor@chromium.org>, Alex Touchet <alextouchet@outlook.com>, Daniel Parks <dp+git@oxidized.org>, Garrett Berg <googberg@gmail.com> |
| signal-hook-registry | 1.4.8 | MIT OR Apache-2.0 | Michal 'vorner' Vaner <vorner@vorner.cz>, Masaki Hara <ackie.h.gmai@gmail.com> |
| simd-adler32 | 0.3.10 | MIT | Marvin Countryman <me@maar.vin> |
| siphasher | 1.0.4 | MIT OR Apache-2.0 | Frank Denis <github@pureftpd.org> |
| slab | 0.4.12 | MIT | Carl Lerche <me@carllerche.com> |
| smallvec | 1.16.4 | MIT OR Apache-2.0 | The Servo Project Developers |
| socket2 | 0.6.5 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com>, Thomas de Zeeuw <thomasdezeeuw@gmail.com> |
| softbuffer | 0.4.8 | MIT OR Apache-2.0 | Copyright 2022 Kirill Chibisov |
| soup3 | 0.5.0 | MIT | Copyright (c) 2013-2017, The Gtk-rs Project Developers |
| soup3-sys | 0.5.0 | MIT | The Gtk-rs Project Developers |
| sqlite-wasm-rs | 0.6.3 | MIT | Spxg <noz@live.com> |
| stable_deref_trait | 1.2.1 | MIT OR Apache-2.0 | Robert Grosse <n210241048576@gmail.com> |
| static_vcruntime | 3.0.0 | MIT OR Apache-2.0 OR Zlib | Copyright (c) 2021 Chris Denton |
| string_cache | 0.9.0 | MIT OR Apache-2.0 | The Servo Project Developers |
| string_cache_codegen | 0.6.1 | MIT OR Apache-2.0 | The Servo Project Developers |
| strsim | 0.11.1 | MIT | Danny Guo <danny@dannyguo.com>, maxbachmann <oss@maxbachmann.de> |
| subtle | 2.6.1 | BSD-3-Clause | Isis Lovecruft <isis@patternsinthevoid.net>, Henry de Valence <hdevalence@hdevalence.ca> |
| swift-rs | 1.0.9 | MIT OR Apache-2.0 | The swift-rs contributors |
| syn | 1.0.109 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| syn | 2.0.119 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| syn | 3.0.9 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| sync_wrapper | 1.0.2 | Apache-2.0 | Actyx AG <developer@actyx.io> |
| synstructure | 0.14.0 | MIT | Nika Layzell <nika@thelayzells.com> |
| system-deps | 6.2.2 | MIT OR Apache-2.0 | Guillaume Desmottes <guillaume.desmottes@collabora.com>, Josh Triplett <josh@joshtriplett.org> |
| tao | 0.37.2 | Apache-2.0 | Tauri Programme within The Commons Conservancy, The winit contributors |
| tao-macros | 0.1.4 | MIT OR Apache-2.0 | Tauri Programme within The Commons Conservancy |
| target-lexicon | 0.12.16 | Apache-2.0 WITH LLVM-exception | Dan Gohman <sunfish@mozilla.com> |
| tauri-codegen | 2.7.4 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-macros | 2.7.4 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-plugin | 2.7.2 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-plugin-fs | 2.7.1 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-runtime | 2.12.2 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-runtime-wry | 2.12.3 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-utils | 2.10.2 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| tauri-winres | 0.3.7 | MIT | Tauri Programme within The Commons Conservancy, Max Resch <resch.max@gmail.com> |
| tempfile | 3.27.0 | MIT OR Apache-2.0 | Steven Allen <steven@stebalien.com>, The Rust Project Developers, Ashley Mannix <ashleymannix@live.com.au>, Jason White <me@jasonwhite.io> |
| tendril | 0.5.1 | MIT OR Apache-2.0 | Keegan McAllister <mcallister.keegan@gmail.com>, Simon Sapin <simon.sapin@exyr.org>, Chris Morgan <me@chrismorgan.info> |
| thiserror | 1.0.69 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| thiserror-impl | 1.0.69 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| thiserror-impl | 2.0.21 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| tiff | 0.11.3 | MIT | The image-rs Developers |
| time | 0.3.55 | MIT OR Apache-2.0 | Jacob Pratt <open-source@jhpratt.dev>, Time contributors |
| time-core | 0.1.9 | MIT OR Apache-2.0 | Jacob Pratt <open-source@jhpratt.dev>, Time contributors |
| time-macros | 0.2.32 | MIT OR Apache-2.0 | Jacob Pratt <open-source@jhpratt.dev>, Time contributors |
| tinystr | 0.8.5 | Unicode-3.0 | The ICU4X Project Developers |
| tinyvec | 1.13.3 | Zlib OR Apache-2.0 OR MIT | Lokathor <zefria@gmail.com> |
| tokio-macros | 2.7.2 | MIT | Tokio Contributors <team@tokio.rs> |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 | Copyright (c) 2017 quininer kel |
| tokio-util | 0.7.20 | MIT | Tokio Contributors <team@tokio.rs> |
| toml | 0.8.2 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com> |
| toml | 1.1.8+spec-1.1.0 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| toml_datetime | 0.6.3 | MIT OR Apache-2.0 | Alex Crichton <alex@alexcrichton.com> |
| toml_datetime | 1.1.2+spec-1.1.0 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| toml_edit | 0.19.15 | MIT OR Apache-2.0 | Andronik Ordian <write@reusable.software>, Ed Page <eopage@gmail.com> |
| toml_edit | 0.20.2 | MIT OR Apache-2.0 | Andronik Ordian <write@reusable.software>, Ed Page <eopage@gmail.com> |
| toml_edit | 0.25.17+spec-1.1.0 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| toml_parser | 1.1.5+spec-1.1.0 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| toml_writer | 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 | Copyright (c) Individual contributors |
| tower | 0.5.3 | MIT | Tower Maintainers <team@tower-rs.com> |
| tower-http | 0.6.11 | MIT | Tower Maintainers <team@tower-rs.com> |
| tower-layer | 0.3.3 | MIT | Tower Maintainers <team@tower-rs.com> |
| tower-service | 0.3.3 | MIT | Tower Maintainers <team@tower-rs.com> |
| tracing | 0.1.44 | MIT | Eliza Weisman <eliza@buoyant.io>, Tokio Contributors <team@tokio.rs> |
| tracing-attributes | 0.1.31 | MIT | Tokio Contributors <team@tokio.rs>, Eliza Weisman <eliza@buoyant.io>, David Barsky <dbarsky@amazon.com> |
| tracing-core | 0.1.36 | MIT | Tokio Contributors <team@tokio.rs> |
| tray-icon | 0.25.1 | MIT OR Apache-2.0 | Copyright (c) 2022-2022 Tauri Programme within The Commons Conservancy |
| try-lock | 0.2.5 | MIT | Sean McArthur <sean@seanmonstar.com> |
| typeid | 1.0.3 | MIT OR Apache-2.0 | David Tolnay <dtolnay@gmail.com> |
| typenum | 1.20.1 | MIT OR Apache-2.0 | Copyright (c) 2014 Paho Lurie-Gregg |
| uds_windows | 1.2.1 | MIT | Azure IoT Edge Devs, Harald Hoyer <harald@redhat.com> |
| unicase | 2.10.0 | MIT OR Apache-2.0 | Sean McArthur <sean@seanmonstar.com> |
| unicode-ident | 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 | David Tolnay <dtolnay@gmail.com> |
| unicode-segmentation | 1.13.3 | MIT OR Apache-2.0 | kwantam <kwantam@gmail.com>, Manish Goregaokar <manishsmail@gmail.com> |
| untrusted | 0.9.0 | ISC | Brian Smith <brian@briansmith.org> |
| urlencoding | 2.1.3 | MIT | Kornel <kornel@geekhood.net>, Bertram Truong <b@bertramtruong.com> |
| urlpattern | 0.6.0 | MIT | the Deno authors, crowlKats <crowlkats@toaxl.com> |
| utf8_iter | 1.1.0 | Apache-2.0 OR MIT | Henri Sivonen <hsivonen@hsivonen.fi> |
| utf_types | 1.0.0 | Apache-2.0 OR MIT | Henri Sivonen <hsivonen@hsivonen.fi> |
| vcpkg | 0.2.15 | MIT OR Apache-2.0 | Jim McGrath <jimmc2@gmail.com> |
| version-compare | 0.2.1 | MIT | Tim Visee <3a4fb3964f@sinenomine.email> |
| version_check | 0.9.5 | MIT OR Apache-2.0 | Sergio Benitez <sb@sergio.bz> |
| vswhom | 0.1.0 | MIT | nabijaczleweli <nabijaczleweli@gmail.com> |
| vswhom-sys | 0.1.3 | MIT | наб <nabijaczleweli@nabijaczleweli.xyz>, forrestsmithfb <forrest.smith@fb.com> |
| want | 0.3.2 | MIT | Sean McArthur <sean@seanmonstar.com> |
| wasi | 0.11.1+wasi-snapshot-preview1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | The Cranelift Project Developers |
| wasip2 | 1.0.4+wasi-0.2.12 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Contributors |
| wasm-bindgen | 0.2.130 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| wasm-bindgen-futures | 0.4.80 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| wasm-bindgen-macro | 0.2.130 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| wasm-bindgen-macro-support | 0.2.130 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| wasm-bindgen-shared | 0.2.130 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| wasm-streams | 0.5.0 | MIT OR Apache-2.0 | Mattias Buelens <mattias@buelens.com> |
| web-sys | 0.3.107 | MIT OR Apache-2.0 | The wasm-bindgen Developers |
| web-time | 1.1.0 | MIT OR Apache-2.0 | Copyright (c) 2023 dAxpeDDa |
| web_atoms | 0.2.6 | MIT OR Apache-2.0 | The html5ever Project Developers |
| webkit2gtk | 2.0.2 | MIT | Copyright (c) 2016 Boucher, Antoni <bouanto@zoho.com; Copyright (c) 2017-2021, The Gtk-rs Project Developers |
| webkit2gtk-sys | 2.0.2 | MIT | Copyright (c) 2016 Boucher, Antoni <bouanto@zoho.com |
| webpki-roots | 1.0.11 | CDLA-Permissive-2.0 | Contributors |
| webview2-com | 0.39.1 | MIT | Contributors |
| webview2-com-macros | 0.8.1 | MIT | Contributors |
| webview2-com-sys | 0.39.1 | MIT | Contributors |
| weezl | 0.1.12 | MIT OR Apache-2.0 | The image-rs Developers |
| winapi | 0.3.9 | MIT OR Apache-2.0 | Peter Atashian <retep998@gmail.com> |
| winapi-i686-pc-windows-gnu | 0.4.0 | MIT OR Apache-2.0 | Peter Atashian <retep998@gmail.com> |
| winapi-util | 0.1.11 | Unlicense OR MIT | Andrew Gallant <jamslam@gmail.com> |
| winapi-x86_64-pc-windows-gnu | 0.4.0 | MIT OR Apache-2.0 | Peter Atashian <retep998@gmail.com> |
| window-vibrancy | 0.8.1 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| windows | 0.61.3 | MIT OR Apache-2.0 | Microsoft |
| windows | 0.62.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-collections | 0.2.0 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-collections | 0.3.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-core | 0.61.2 | MIT OR Apache-2.0 | Microsoft |
| windows-core | 0.62.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-future | 0.2.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-future | 0.3.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-implement | 0.60.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-interface | 0.59.3 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-link | 0.1.3 | MIT OR Apache-2.0 | Microsoft |
| windows-link | 0.2.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-numerics | 0.2.0 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-numerics | 0.3.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-result | 0.3.4 | MIT OR Apache-2.0 | Microsoft |
| windows-result | 0.4.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-strings | 0.4.2 | MIT OR Apache-2.0 | Microsoft |
| windows-strings | 0.5.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-sys | 0.45.0 | MIT OR Apache-2.0 | Microsoft |
| windows-sys | 0.52.0 | MIT OR Apache-2.0 | Microsoft |
| windows-sys | 0.60.2 | MIT OR Apache-2.0 | Microsoft |
| windows-sys | 0.61.2 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-targets | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows-targets | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows-targets | 0.53.5 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-threading | 0.1.0 | MIT OR Apache-2.0 | Microsoft |
| windows-threading | 0.2.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows-version | 0.1.7 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_aarch64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_aarch64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_aarch64_gnullvm | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_aarch64_msvc | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_aarch64_msvc | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_aarch64_msvc | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_i686_gnu | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_i686_gnu | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_i686_gnu | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_i686_gnullvm | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_i686_gnullvm | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_i686_msvc | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_i686_msvc | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_i686_msvc | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_x86_64_gnu | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_gnu | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_gnu | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_x86_64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_gnullvm | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| windows_x86_64_msvc | 0.42.2 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_msvc | 0.52.6 | MIT OR Apache-2.0 | Microsoft |
| windows_x86_64_msvc | 0.53.1 | MIT OR Apache-2.0 | Copyright (c) Microsoft Corporation |
| winnow | 0.5.40 | MIT | Contributors |
| winnow | 1.0.4 | MIT | Contributors |
| winreg | 0.56.0 | MIT | Igor Shaula <gentoo90@gmail.com> |
| wit-bindgen | 0.57.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Alex Crichton <alex@alexcrichton.com> |
| writeable | 0.6.4 | Unicode-3.0 | The ICU4X Project Developers |
| wry | 0.57.1 | Apache-2.0 OR MIT | Tauri Programme within The Commons Conservancy |
| x11 | 2.21.0 | MIT | daggerbot <daggerbot@gmail.com>, Erle Pereira <erle@erlepereira.com>, AltF02 <contact@altf2.dev> |
| x11-dl | 2.21.0 | MIT | daggerbot <daggerbot@gmail.com>, Erle Pereira <erle@erlepereira.com>, AltF02 <contact@altf2.dev> |
| yoke | 0.8.4 | Unicode-3.0 | Manish Goregaokar <manishsmail@gmail.com> |
| yoke-derive | 0.8.4 | Unicode-3.0 | Manish Goregaokar <manishsmail@gmail.com> |
| zbus | 5.19.0 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zbus_macros | 5.19.0 | MIT | Marc-André Lureau <marcandre.lureau@redhat.com>, Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zbus_names | 4.3.5 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zcheapstr | 1.2.0 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zerocopy | 0.8.63 | BSD-2-Clause OR Apache-2.0 OR MIT | Copyright 2019 The Fuchsia Authors; copyright notice, this list of conditions and the following disclaimer |
| zerocopy-derive | 0.8.63 | BSD-2-Clause OR Apache-2.0 OR MIT | Copyright 2019 The Fuchsia Authors; copyright notice, this list of conditions and the following disclaimer |
| zerofrom | 0.1.8 | Unicode-3.0 | The ICU4X Project Developers |
| zerofrom-derive | 0.1.8 | Unicode-3.0 | Manish Goregaokar <manishsmail@gmail.com> |
| zeroize | 1.9.1 | Apache-2.0 OR MIT | The RustCrypto Project Developers |
| zerotrie | 0.2.5 | Unicode-3.0 | The ICU4X Project Developers |
| zerovec | 0.11.9 | Unicode-3.0 | The ICU4X Project Developers |
| zerovec-derive | 0.11.7 | Unicode-3.0 | Manish Goregaokar <manishsmail@gmail.com> |
| zlib-rs | 0.6.8 | Zlib | Contributors |
| zmij | 1.0.23 | MIT | David Tolnay <dtolnay@gmail.com> |
| zune-core | 0.5.3 | MIT OR Apache-2.0 OR Zlib | Copyright (c) zune-image developers |
| zune-jpeg | 0.5.15 | MIT OR Apache-2.0 OR Zlib | caleb <etemesicaleb@gmail.com> |
| zvariant | 5.15.1 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zvariant_derive | 5.15.1 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org> |
| zvariant_utils | 4.2.0 | MIT | Zeeshan Ali Khan <zeeshanak@gnome.org>, turbocooler <turbocooler@cocaine.ninja> |

## Vendored Browser Libraries (`public/vendor/`)

These files are copied in by hand and are not updated by `npm`. Accompanying licence notices are stored
next to the bundles in `public/vendor/*.LICENSE.txt`. Check them on every release:

| File | Component & Version | Licence | Copyright / attribution | Note |
|---|---|---|---|---|
| `pdf.min.js`, `pdf.worker.min.js` | PDF.js 3.11.174 | Apache-2.0 | © 2023 Mozilla Foundation (https://github.com/mozilla/pdf.js) | CVE-2024-4367 is closed by `isEvalSupported: false` in `pdfRedactor.ts`. |
| `tesseract.min.js`, `worker.min.js`, `tesseract-core-lstm.wasm.js`, `tesseract-core-simd-lstm.wasm.js` | Tesseract.js 5.1.1 & tesseract.js-core | Apache-2.0 | © 2019–2024 Jerome Wu, Naptha & Tesseract.js / Tesseract OCR contributors (https://github.com/naptha/tesseract.js) | OCR engine; licence notices in `tesseract.min.js.LICENSE.txt` and `worker.min.js.LICENSE.txt`. |
| `deu.traineddata.gz`, `eng.traineddata.gz` | Tesseract LSTM language data (4.0.0) | Apache-2.0 | © Google LLC / Tesseract-OCR contributors (https://github.com/tesseract-ocr/tessdata_fast) | Only the gzipped files are loaded (`gzip: true`). |

## Android App (Gradle dependencies)

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| MediaPipe Tasks GenAI (`com.google.mediapipe:tasks-genai`) | 0.10.35 | Apache-2.0 | © Google LLC – on-device LLM inference; see the additional permission in `LICENSE-EXCEPTIONS.md` |
| MediaPipe Tasks Core (`com.google.mediapipe:tasks-core`) | 0.10.26.1 | Apache-2.0 | © Google LLC – see the additional permission in `LICENSE-EXCEPTIONS.md` |
| AndroidX (webkit 1.14.0, appcompat 1.7.1, activity-ktx 1.10.1, lifecycle-process 2.10.0), Material Components 1.12.0 | – | Apache-2.0 | © The Android Open Source Project / Google LLC |

## Models & Bundled Assets

| Component | Licence | Copyright / attribution |
|---|---|---|
| U²-Net portable model `models/u2netp.onnx` | Apache-2.0 | Xuebin Qin, Zichen Zhang, Chenyang Huang, Masood Dehghan, Osmar R. Zaiane, Martin Jagersand |
| Real-ESRGAN general-x4v3 model `models/realesr-general-x4v3.onnx` | BSD-3-Clause | © 2021 Xintao Wang (see `models/README.md` for the licence text) |
| Public domain portraits (`public/samples/`) | Public domain | Alexander Gardner (1863), Mathew Brady (1864), Anthony Berger (1864), G. K. Warren (1879), J. W. Hurn (1862) (Wikimedia Commons) |

## Optional Services (only with explicit permission)

* **OpenStreetMap Nominatim** – place names © OpenStreetMap contributors, ODbL 1.0.
* **Wikipedia** – content CC BY-SA 4.0, Wikipedia contributors.
* **ComfyUI, Replicate, fal.ai, OpenAI Images** – generative image/video back-ends you connect yourself; their models and terms apply to what you send there.

**FFmpeg** is *not* bundled. If installed by the user, All-in-One Media Manager calls it as an external program (LGPL/GPL, © FFmpeg developers).

## Licence Texts

The full texts of the primary licences used by the components above are reproduced below.
Canonical SPDX references for additional permissive licences encountered in transitive dependencies:

| SPDX Identifier | Reference URL |
|---|---|
| 0BSD | https://spdx.org/licenses/0BSD.html |
| Apache-2.0 WITH LLVM-exception | https://spdx.org/licenses/LLVM-exception.html |
| BSL-1.0 | https://spdx.org/licenses/BSL-1.0.html |
| CC0-1.0 | https://spdx.org/licenses/CC0-1.0.html |
| CDLA-Permissive-2.0 | https://spdx.org/licenses/CDLA-Permissive-2.0.html |
| MIT-0 | https://spdx.org/licenses/MIT-0.html |
| Unicode-3.0 | https://spdx.org/licenses/Unicode-3.0.html |
| Unlicense | https://spdx.org/licenses/Unlicense.html |
| Zlib | https://spdx.org/licenses/Zlib.html |

### MIT License

```text
MIT License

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

### Apache License, Version 2.0

```text
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```

### BSD 2-Clause License

```text
BSD 2-Clause License

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### BSD 3-Clause License

```text
BSD 3-Clause License

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### ISC License

```text
ISC License

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

### Mozilla Public License, Version 2.0 (MPL-2.0)

```text
Mozilla Public License Version 2.0
==================================

1. Definitions
--------------

1.1. "Contributor"
    means each individual or legal entity that creates, contributes to
    the creation of, or owns Covered Software.

1.2. "Contributor Version"
    means the combination of the Contributions of others (if any) used
    by a Contributor and that particular Contributor's Contribution.

1.3. "Contribution"
    means Covered Software of a particular Contributor.

1.4. "Covered Software"
    means Source Code Form to which the initial Contributor has attached
    the notice in Exhibit A, the Executable Form of such Source Code
    Form, and Modifications of such Source Code Form, in each case
    including portions thereof.

1.5. "Incompatible With Secondary Licenses"
    means

    (a) that the initial Contributor has attached the notice described
        in Exhibit B to the Covered Software; or

    (b) that the Covered Software was made available under the terms of
        version 1.1 or earlier of the License, but not also under the
        terms of a Secondary License.

1.6. "Executable Form"
    means any form of the work other than Source Code Form.

1.7. "Larger Work"
    means a work that combines Covered Software with other material, in
    a separate file or files, that is not Covered Software.

1.8. "License"
    means this document.

1.9. "Licensable"
    means having the right to grant, to the maximum extent possible,
    whether at the time of the initial grant or subsequently, any and
    all of the rights conveyed by this License.

1.10. "Modifications"
    means any of the following:

    (a) any file in Source Code Form that results from an addition to,
        deletion from, or modification of the contents of Covered
        Software; or

    (b) any new file in Source Code Form that contains any Covered
        Software.

1.11. "Patent Claims" of a Contributor
    means any patent claim(s), including without limitation, method,
    process, and apparatus claims, in any patent Licensable by such
    Contributor that would be infringed, but for the grant of the
    License, by the making, using, selling, offering for sale, having
    made, import, or transfer of either its Contributions or its
    Contributor Version.

1.12. "Secondary License"
    means either the GNU General Public License, Version 2.0, the GNU
    Lesser General Public License, Version 2.1, the GNU Affero General
    Public License, Version 3.0, or any later versions of those
    licenses.

1.13. "Source Code Form"
    means the form of the work preferred for making modifications.

1.14. "You" (or "Your")
    means an individual or a legal entity exercising rights under this
    License. For legal entities, "You" includes any entity that
    controls, is controlled by, or is under common control with You. For
    purposes of this definition, "control" means (a) the power, direct
    or indirect, to cause the direction or management of such entity,
    whether by contract or otherwise, or (b) ownership of more than
    fifty percent (50%) of the outstanding shares or beneficial
    ownership of such entity.

2. License Grants and Conditions
--------------------------------

2.1. Grants

Each Contributor hereby grants You a world-wide, royalty-free,
non-exclusive license:

(a) under intellectual property rights (other than patent or trademark)
    Licensable by such Contributor to use, reproduce, make available,
    modify, display, perform, distribute, and otherwise exploit its
    Contributions, either on an unmodified basis, with Modifications, or
    as part of a Larger Work; and

(b) under Patent Claims of such Contributor to make, use, sell, offer
    for sale, have made, import, and otherwise transfer either its
    Contributions or its Contributor Version.

2.2. Effective Date

The licenses granted in Section 2.1 with respect to any Contribution
become effective for each Contribution on the date the Contributor first
distributes such Contribution.

2.3. Limitations on Grant Scope

The licenses granted in this Section 2 are the only rights granted under
this License. No additional rights or licenses will be implied from the
distribution or licensing of Covered Software under this License.
Notwithstanding Section 2.1(b) above, no patent license is granted by a
Contributor:

(a) for any code that a Contributor has removed from Covered Software;
    or

(b) for infringements caused by: (i) Your and any other third party's
    modifications of Covered Software, or (ii) the combination of its
    Contributions with other software (except as part of its Contributor
    Version); or

(c) under Patent Claims infringed by Covered Software in the absence of
    its Contributions.

This License does not grant any rights in the trademarks, service marks,
or logos of any Contributor (except as may be necessary to comply with
the notice requirements in Section 3.4).

2.4. Subsequent Licenses

No Contributor makes additional grants as a result of Your choice to
distribute the Covered Software under a subsequent version of this
License (see Section 10.2) or under the terms of a Secondary License (if
permitted under the terms of Section 3.3).

2.5. Representation

Each Contributor represents that the Contributor believes its
Contributions are its original creation(s) or it has sufficient rights
to grant the rights to its Contributions conveyed by this License.

2.6. Fair Use

This License is not intended to limit any rights You have under
applicable copyright doctrines of fair use, fair dealing, or other
equivalents.

2.7. Conditions

Sections 3.1, 3.2, 3.3, and 3.4 are conditions of the licenses granted
in Section 2.1.

3. Responsibilities
-------------------

3.1. Distribution of Source Form

All distribution of Covered Software in Source Code Form, including any
Modifications that You create or to which You contribute, must be under
the terms of this License. You must inform recipients that the Source
Code Form of the Covered Software is governed by the terms of this
License, and how they can obtain a copy of this License. You may not
attempt to alter or restrict the recipients' rights in the Source Code
Form.

3.2. Distribution of Executable Form

If You distribute Covered Software in Executable Form then:

(a) such Covered Software must also be made available in Source Code
    Form, as described in Section 3.1, and You must inform recipients of
    the Executable Form how they can obtain a copy of such Source Code
    Form by reasonable means in a timely manner, at a charge no more
    than the cost of distribution to the recipient; and

(b) You may distribute such Executable Form under the terms of this
    License, or sublicense it under different terms, provided that the
    license for the Executable Form does not attempt to limit or alter
    the recipients' rights in the Source Code Form under this License.

3.3. Distribution of a Larger Work

You may create and distribute a Larger Work under terms of Your choice,
provided that You also comply with the requirements of this License for
the Covered Software. If the Larger Work is a combination of Covered
Software with a work governed by one or more Secondary Licenses, and the
Covered Software is not Incompatible With Secondary Licenses, this
License permits You to additionally distribute such Covered Software
under the terms of such Secondary License(s), so that the recipient of
the Larger Work may, at their option, further distribute the Covered
Software under the terms of either this License or such Secondary
License(s).

3.4. Notices

You may not remove or alter the substance of any license notices
(including copyright notices, patent notices, disclaimers of warranty,
or limitations of liability) contained within the Source Code Form of
the Covered Software, except that You may alter any license notices to
the extent required to remedy known factual inaccuracies.

3.5. Application of Additional Terms

You may choose to offer, and to charge a fee for, warranty, support,
indemnity or liability obligations to one or more recipients of Covered
Software. However, You may do so only on Your own behalf, and not on
behalf of any Contributor. You must make it absolutely clear that any
such warranty, support, indemnity, or liability obligation is offered by
You alone, and You hereby agree to indemnify every Contributor for any
liability incurred by such Contributor as a result of warranty, support,
indemnity or liability terms You offer. You may include additional
disclaimers of warranty and limitations of liability specific to any
jurisdiction.

4. Inability to Comply Due to Statute or Regulation
---------------------------------------------------

If it is impossible for You to comply with any of the terms of this
License with respect to some or all of the Covered Software due to
statute, judicial order, or regulation then You must: (a) comply with
the terms of this License to the maximum extent possible; and (b)
describe the limitations and the code they affect. Such description must
be placed in a text file included with all distributions of the Covered
Software under this License. Except to the extent prohibited by statute
or regulation, such description must be sufficiently detailed for a
recipient of ordinary skill to be able to understand it.

5. Termination
--------------

5.1. The rights granted under this License will terminate automatically
if You fail to comply with any of its terms. However, if You become
compliant, then the rights granted under this License from a particular
Contributor are reinstated (a) provisionally, unless and until such
Contributor explicitly and finally terminates Your grants, and (b) on an
ongoing basis, if such Contributor fails to notify You of the
non-compliance by some reasonable means prior to 60 days after You have
come back into compliance. Moreover, Your grants from a particular
Contributor are reinstated on an ongoing basis if such Contributor
notifies You of the non-compliance by some reasonable means, this is the
first time You have received notice of non-compliance with this License
from such Contributor, and You become compliant prior to 30 days after
Your receipt of the notice.

5.2. If You initiate litigation against any entity by asserting a patent
infringement claim (excluding declaratory judgment actions,
counter-claims, and cross-claims) alleging that a Contributor Version
directly or indirectly infringes any patent, then the rights granted to
You by any and all Contributors for the Covered Software under Section
2.1 of this License shall terminate.

5.3. In the event of termination under Sections 5.1 or 5.2 above, all
end user license agreements (excluding distributors and resellers) which
have been validly granted by You or Your distributors under this License
prior to termination shall survive termination.

************************************************************************
*                                                                      *
*  6. Disclaimer of Warranty                                           *
*  -------------------------                                           *
*                                                                      *
*  Covered Software is provided under this License on an "as is"       *
*  basis, without warranty of any kind, either expressed, implied, or  *
*  statutory, including, without limitation, warranties that the       *
*  Covered Software is free of defects, merchantable, fit for a        *
*  particular purpose or non-infringing. The entire risk as to the     *
*  quality and performance of the Covered Software is with You.        *
*  Should any Covered Software prove defective in any respect, You     *
*  (not any Contributor) assume the cost of any necessary servicing,   *
*  repair, or correction. This disclaimer of warranty constitutes an   *
*  essential part of this License. No use of any Covered Software is   *
*  authorized under this License except under this disclaimer.         *
*                                                                      *
************************************************************************

************************************************************************
*                                                                      *
*  7. Limitation of Liability                                          *
*  --------------------------                                          *
*                                                                      *
*  Under no circumstances and under no legal theory, whether tort      *
*  (including negligence), contract, or otherwise, shall any           *
*  Contributor, or anyone who distributes Covered Software as          *
*  permitted above, be liable to You for any direct, indirect,         *
*  special, incidental, or consequential damages of any character      *
*  including, without limitation, damages for lost profits, loss of    *
*  goodwill, work stoppage, computer failure or malfunction, or any    *
*  and all other commercial damages or losses, even if such party      *
*  shall have been informed of the possibility of such damages. This   *
*  limitation of liability shall not apply to liability for death or   *
*  personal injury resulting from such party's negligence to the       *
*  extent applicable law prohibits such limitation. Some               *
*  jurisdictions do not allow the exclusion or limitation of           *
*  incidental or consequential damages, so this exclusion and          *
*  limitation may not apply to You.                                    *
*                                                                      *
************************************************************************

8. Litigation
-------------

Any litigation relating to this License may be brought only in the
courts of a jurisdiction where the defendant maintains its principal
place of business and such litigation shall be governed by laws of that
jurisdiction, without reference to its conflict-of-law provisions.
Nothing in this Section shall prevent a party's ability to bring
cross-claims or counter-claims.

9. Miscellaneous
----------------

This License represents the complete agreement concerning the subject
matter hereof. If any provision of this License is held to be
unenforceable, such provision shall be reformed only to the extent
necessary to make it enforceable. Any law or regulation which provides
that the language of a contract shall be construed against the drafter
shall not be used to construe this License against a Contributor.

10. Versions of the License
---------------------------

10.1. New Versions

Mozilla Foundation is the license steward. Except as provided in Section
10.3, no one other than the license steward has the right to modify or
publish new versions of this License. Each version will be given a
distinguishing version number.

10.2. Effect of New Versions

You may distribute the Covered Software under the terms of the version
of the License under which You originally received the Covered Software,
or under the terms of any subsequent version published by the license
steward.

10.3. Modified Versions

If you create software not governed by this License, and you want to
create a new license for such software, you may create and use a
modified version of this License if you rename the license and remove
any references to the name of the license steward (except to note that
such modified license differs from this License).

10.4. Distributing Source Code Form that is Incompatible With Secondary
Licenses

If You choose to distribute Source Code Form that is Incompatible With
Secondary Licenses under the terms of this version of the License, the
notice described in Exhibit B of this License must be attached.

Exhibit A - Source Code Form License Notice
-------------------------------------------

  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at https://mozilla.org/MPL/2.0/.

If it is not possible or desirable to put the notice in a particular
file, then You may include the notice in a location (such as a LICENSE
file in a relevant directory) where a recipient would be likely to look
for such a notice.

You may add additional accurate notices of copyright ownership.

Exhibit B - "Incompatible With Secondary Licenses" Notice
---------------------------------------------------------

  This Source Code Form is "Incompatible With Secondary Licenses", as
  defined by the Mozilla Public License, v. 2.0.
```
