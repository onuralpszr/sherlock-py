ONNX Runtime Web 1.30.0 (pyke ort-rs web build), MIT License, (c) Microsoft Corporation and pyke.io.
Downloaded unchanged from https://cdn.pyke.io/0/pyke:ort-rs/web@1.30.0/ so the slides run offline.
`vendor/yolo/pkg/snippets/*/_loader.js` points here instead of the CDN.

Only the files these builds load are kept: ort.wasm.min.js (CPU) with ort-wasm-simd-threaded.{mjs,wasm}, and
ort.webgpu.min.js with ort-wasm-simd-threaded.asyncify.{mjs,wasm}.
