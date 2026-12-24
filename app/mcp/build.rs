// The name, the version and the icon Windows shows for this program.
fn main() -> std::io::Result<()> {
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");
    tauri_winres::WindowsResource::new()
        .set("ProductName", "SnowMapPy")
        .set("FileDescription", "SnowMapPy for AI assistants")
        .set_icon("../src-tauri/icons/icon.ico")
        .compile()
}
