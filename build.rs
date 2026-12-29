//! Embed Explorer's icon and version properties in the Windows executable.
use std::{env, fs, io, path::PathBuf, process::Command};

fn sdk_compiler() -> Option<PathBuf> {
    // A developer shell puts rc.exe on PATH. A plain Cargo shell on a
    // Windows runner may only have the versioned Windows SDK directories.
    if let Some(path) = env::var_os("PATH").and_then(|s| {
        env::split_paths(&s)
            .map(|d| d.join("rc.exe"))
            .find(|p| p.is_file())
    }) {
        return Some(path);
    }
    let sdk = env::var_os("WindowsSdkDir")
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("ProgramFiles(x86)").map(|p| PathBuf::from(p).join("Windows Kits/10"))
        })?;
    let host = match env::consts::ARCH {
        "aarch64" => "arm64",
        "x86" => "x86",
        _ => "x64",
    };
    fs::read_dir(sdk.join("bin"))
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let version = entry
                .file_name()
                .to_str()?
                .split('.')
                .map(str::parse::<u32>)
                .collect::<Result<Vec<_>, _>>()
                .ok()?;
            let path = entry.path().join(host).join("rc.exe");
            path.is_file().then_some((version, path))
        })
        .max()
        .map(|(_, path)| path)
}

fn main() -> io::Result<()> {
    println!("cargo::rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return Ok(());
    }
    println!("cargo::rerun-if-changed=assets/odyssey.ico");
    println!("cargo::rerun-if-env-changed=WINDRES");
    println!("cargo::rerun-if-env-changed=RC");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let version = env!("CARGO_PKG_VERSION");
    let numbers = concat!(
        env!("CARGO_PKG_VERSION_MAJOR"),
        ",",
        env!("CARGO_PKG_VERSION_MINOR"),
        ",",
        env!("CARGO_PKG_VERSION_PATCH"),
        ",0"
    );
    // Keep the resource script ASCII even in a non-ASCII checkout path.
    fs::copy("assets/odyssey.ico", out.join("odyssey.ico"))?;
    fs::write(
        out.join("odyssey.rc"),
        format!(
            r#"
LANGUAGE 9, 1
1 ICON "odyssey.ico"
1 VERSIONINFO
 FILEVERSION {numbers}
 PRODUCTVERSION {numbers}
 FILEFLAGSMASK 0x3f
 FILEFLAGS 0
 FILEOS 0x40004
 FILETYPE 1
 FILESUBTYPE 0
BEGIN
 BLOCK "StringFileInfo"
 BEGIN
  BLOCK "040904B0"
  BEGIN
   VALUE "FileDescription", "Odyssey Flight Displays"
   VALUE "FileVersion", "{version}"
   VALUE "InternalName", "odyssey"
   VALUE "OriginalFilename", "odyssey.exe"
   VALUE "ProductName", "Odyssey"
   VALUE "ProductVersion", "{version}"
  END
 END
 BLOCK "VarFileInfo"
 BEGIN
  VALUE "Translation", 0x409, 1200
 END
END
"#
        ),
    )?;
    let (mut compiler, object) = if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let mut rc = Command::new(
            env::var_os("RC")
                .map(PathBuf::from)
                .or_else(sdk_compiler)
                .unwrap_or_else(|| "rc.exe".into()),
        );
        rc.args(["/nologo", "/fo", "odyssey.res", "odyssey.rc"]);
        (rc, "odyssey.res")
    } else {
        let mut windres = Command::new(
            env::var_os("WINDRES").unwrap_or_else(|| "x86_64-w64-mingw32-windres".into()),
        );
        windres.args(["-O", "coff", "-i", "odyssey.rc", "-o", "odyssey.o"]);
        (windres, "odyssey.o")
    };
    let status = compiler
        .current_dir(&out)
        .status()
        .map_err(|e| io::Error::new(e.kind(), format!("Running {compiler:?}: {e}")))?;
    if !status.success() {
        return Err(io::Error::other(format!(
            "{compiler:?} failed with {status}"
        )));
    }
    println!(
        "cargo::rustc-link-arg-bin=odyssey={}",
        out.join(object).display()
    );
    Ok(())
}
