fn main() {
    // Package features are exposed to build.rs via CARGO_FEATURE_* env vars, not #[cfg(feature)].
    if std::env::var("CARGO_FEATURE_NAPI").is_ok() {
        napi_build::setup();
    }

    // `dslinter --version` reports the npm package version, which the release script bumps;
    // Cargo.toml's version is not part of the release flow.
    let package_json = "dashboard/package.json";
    println!("cargo:rerun-if-changed={package_json}");
    let version = std::fs::read_to_string(package_json)
        .ok()
        .and_then(|text| {
            let after_key = &text[text.find("\"version\"")? + "\"version\"".len()..];
            let start = after_key.find('"')? + 1;
            let len = after_key[start..].find('"')?;
            Some(after_key[start..start + len].to_string())
        })
        .unwrap_or_else(|| std::env::var("CARGO_PKG_VERSION").unwrap_or_default());
    println!("cargo:rustc-env=DSLINTER_VERSION={version}");
}
