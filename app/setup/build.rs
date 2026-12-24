// The installer this window carries: app/installer.mjs builds it first and names it in
// SNOWMAPPY_PAYLOAD, with its version in SNOWMAPPY_VERSION. Without them (a plain `cargo check`)
// the window carries nothing and says so, and a stand-in page takes the place of its own.
use std::{env, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-env-changed=SNOWMAPPY_PAYLOAD");
    println!("cargo:rerun-if-env-changed=SNOWMAPPY_VERSION");
    let payload = Path::new(&env::var("OUT_DIR").unwrap()).join("payload.exe");
    match env::var("SNOWMAPPY_PAYLOAD") {
        Ok(path) => {
            println!("cargo:rerun-if-changed={path}");
            fs::copy(&path, &payload).unwrap_or_else(|e| panic!("SNOWMAPPY_PAYLOAD {path}: {e}"));
        }
        Err(_) => fs::write(&payload, b"").unwrap(),
    }
    println!("cargo:rustc-env=SNOWMAPPY_VERSION={}", env::var("SNOWMAPPY_VERSION").unwrap_or_else(|_| "0.0.0".into()));
    if !Path::new("dist/setup.html").exists() {
        fs::create_dir_all("dist").unwrap();
        fs::write("dist/setup.html", "Built without its page: run npm run installer in app/").unwrap();
    }
    tauri_build::build()
}
