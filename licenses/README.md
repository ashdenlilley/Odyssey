# Third-party software in Odyssey for Windows x64

The Star Citizen SDK dependencies are `sc-telemetry-client` and `sc-telemetry-proto` 0.2.1 from [sc-5.0.5](https://github.com/cig-oss/starcitizen-sdk/tree/sc-5.0.5). The Windows package includes their `LICENSE-CIG` and `NOTICE` at the top level.

| Component | License and copyright notices |
| --- | --- |
| Rust crates | [Index and full notices](Rust-crates.txt) for the 135 registry packages in the Windows dependency graph |
| Rust standard library 1.101.0 | [Copyright and dependency notices](Rust-library.html) and [runtime licenses](Native-runtime.txt) |
| GNU LLVM build | [MinGW-w64 runtime, winpthreads and LLVM](Native-runtime.txt) |
| Microsoft WebView2 loader 1.0.3800.47 | [Microsoft license](Microsoft.Web.WebView2-LICENSE.txt) and [third-party notices](Microsoft.Web.WebView2-NOTICE.txt) |
| Three.js 0.188.0, meshoptimizer 1.3 and morphdom 2.7.8 | [JavaScript and decoder licenses](JavaScript-and-fonts.txt) |
| Oxanium, Exo 2 and Rajdhani | [Font copyrights and SIL Open Font Licenses](JavaScript-and-fonts.txt) |

The GNU LLVM build uses the x64 `WebView2Loader.dll`. The MSVC build links the static loader. The copies in `webview2-com-sys` 0.39.1 match the corresponding files in [Microsoft.Web.WebView2 1.0.3800.47](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47). The WebView2 Runtime is a separate prerequisite.

The crate inventory uses the locked Windows dependency graph and the license files from those package versions. Four crates use the license at their published source revision instead. These are [tonic-prost](https://github.com/grpc/grpc-rust/blob/d993440cf0f035a86931e6f7dfaae35fbfe2eaa3/LICENSE), [webview2-com and webview2-com-sys](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE), and [webview2-com-macros](https://github.com/wravery/webview2-rs/blob/dffa41a8a46d3f5565eefbff2de57d38d399f158/LICENSE).

The Three.js package includes the [meshoptimizer decoder](https://github.com/zeux/meshoptimizer/blob/v1.3/LICENSE.md). The font licenses come from the Fontsource packages for the embedded Latin subsets.
