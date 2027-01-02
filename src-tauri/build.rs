fn main() {
    let target = std::env::var("TARGET").expect("TARGET");
    let desktop_apple = target.contains("apple-darwin");
    let windows = target.contains("windows");
    let linux = target.contains("linux");

    if desktop_apple || linux || windows {
        let bin_dir = if desktop_apple {
            if target.starts_with("x86_64-") {
                "darwin-amd64"
            } else {
                "darwin-arm64"
            }
        } else if linux {
            "linux-amd64"
        } else {
            "windows-amd64"
        };
        let bin_path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("bin")
            .join(bin_dir);
        let ts = if windows {
            bin_path.join("tailscale.exe")
        } else {
            bin_path.join("tailscale")
        };
        let tsd = if windows {
            bin_path.join("tailscaled.exe")
        } else {
            bin_path.join("tailscaled")
        };
        if !ts.exists() || !tsd.exists() {
            panic!(
                "missing {} — run `cd net && ./build-tailscale.sh {bin_dir}` first",
                bin_path.display()
            );
        }
        println!("cargo:rerun-if-changed={}", ts.display());
        println!("cargo:rerun-if-changed={}", tsd.display());
        if windows {
            let wintun = bin_path.join("wintun.dll");
            if !wintun.exists() {
                panic!(
                    "missing {} — run `cd net && ./build-tailscale.sh windows-amd64` (fetches Wintun)",
                    wintun.display()
                );
            }
            println!("cargo:rerun-if-changed={}", wintun.display());
        }
    }

    if target.contains("apple") {
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
        println!("cargo:rustc-link-lib=framework=Security");
        println!("cargo:rustc-link-lib=framework=IOKit");
        println!("cargo:rustc-link-lib=framework=SystemConfiguration");
    }

    if desktop_apple {
        println!("cargo:rustc-link-lib=framework=CoreLocation");
        let loc = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/location.m");
        println!("cargo:rerun-if-changed={}", loc.display());
        let mut build = cc::Build::new();
        build
            .file(&loc)
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_location");

        println!("cargo:rustc-link-lib=framework=LocalAuthentication");
        let auth = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/owner_auth.m");
        println!("cargo:rerun-if-changed={}", auth.display());
        cc::Build::new()
            .file(&auth)
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_owner_auth");

        println!("cargo:rustc-link-lib=framework=CoreServices");
        let default_browser = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/default_browser.m");
        println!("cargo:rerun-if-changed={}", default_browser.display());
        cc::Build::new()
            .file(&default_browser)
            .flag("-fobjc-arc")
            .flag("-Wno-deprecated-declarations")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_default_browser");

        let layering = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/layering.m");
        println!("cargo:rerun-if-changed={}", layering.display());
        cc::Build::new()
            .file(&layering)
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_layering");
        let media_access = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/media_access.m");
        println!("cargo:rerun-if-changed={}", media_access.display());
        cc::Build::new()
            .file(&media_access)
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_media_access");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        let views = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/views.m");
        println!("cargo:rerun-if-changed={}", views.display());
        cc::Build::new()
            .file(&views)
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=11.0")
            .compile("thaali_views");
        println!("cargo:rustc-link-lib=framework=Cocoa");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
    }

    tauri_build::build()
}
