//! Check for Updates (Tools menu): ask GitHub for the latest release, and on
//! request download its installer for this computer into the Downloads
//! folder, check it against the SHA-256 GitHub published for it, and open it.
//!
//! Like the tag lookup, this reaches the network only on the user's request:
//! the menu item, or the opt-in "check when the app starts" box, which the
//! frontend keeps and which is off until the user ticks it. Nothing installs
//! silently: the app hands the verified installer to the operating system,
//! and the user runs it as they would a download from the release page.

mod release;

use std::io::{self, Write};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::lookup::http::{parse_json_response, user_agent};
pub use release::{ReleaseAsset, UpdateInfo};

/// Where this app's releases are published. The fork ships upstream's builds,
/// so both check the same place.
const RELEASES: &str = "https://api.github.com/repos/craft-and-code/FlacCompagnon/releases/latest";
/// An installer is ~10–90 MB; anything far past that is not one of ours.
const MAX_INSTALLER_BYTES: u64 = 512 * 1024 * 1024;

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(std::time::Duration::from_secs(20))
        // Per read, not for the whole transfer: a large installer on a slow
        // line may take minutes, but a stalled one must still give up.
        .read_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Could not create the HTTP client: {e}"))
}

fn suffix() -> Option<&'static str> {
    release::installer_suffix(
        std::env::consts::OS,
        std::env::consts::ARCH,
        std::env::var_os("APPIMAGE").is_some(),
    )
}

/// Ask GitHub for the latest release and compare it with this build.
pub async fn check() -> Result<UpdateInfo, String> {
    let resp = client()?
        .get(RELEASES)
        .header(reqwest::header::USER_AGENT, user_agent())
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;
    let json = parse_json_response(resp, "GitHub").await?;
    release::parse_release(&json, env!("CARGO_PKG_VERSION"), suffix())
}

fn download_asset(info: UpdateInfo, version: &str) -> Result<ReleaseAsset, String> {
    if info.latest != version {
        return Err(format!(
            "The latest release is now {}. Check for updates again before downloading.",
            info.latest
        ));
    }
    info.asset.ok_or_else(|| {
        "This release has no installer for this computer; use the release page.".into()
    })
}

/// Download the selected release's installer into `folder`, verify it, and
/// return its path. `progress` gets (bytes so far, total bytes).
pub async fn download(
    folder: &Path,
    version: &str,
    progress: impl Fn(u64, u64),
) -> Result<PathBuf, String> {
    let asset = download_asset(check().await?, version)?;
    let expected = asset
        .sha256
        .clone()
        .ok_or("GitHub published no checksum for this installer, so it is not downloaded here; use the release page.")?;
    if asset.size > MAX_INSTALLER_BYTES {
        return Err("The installer is larger than expected; use the release page.".into());
    }
    let existing = folder.join(&asset.name);
    if sha256_of(&existing).is_some_and(|digest| digest == expected) {
        return Ok(existing);
    }
    let mut partial = NamedTempFile::new_in(folder)
        .map_err(|e| format!("Could not write to the Downloads folder: {e}"))?;
    fetch(&asset, partial.as_file_mut(), &expected, &progress).await?;
    save_installer(partial, folder, &asset.name)
        .map_err(|e| format!("Could not save the installer: {e}"))
}

fn save_installer(mut partial: NamedTempFile, folder: &Path, name: &str) -> io::Result<PathBuf> {
    loop {
        let candidate = release::free_name(name, |n| folder.join(n).symlink_metadata().is_ok());
        let destination = folder.join(candidate);
        // Another download can take the name between lookup and publication.
        match partial.persist_noclobber(&destination) {
            Ok(_) => return Ok(destination),
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => {
                partial = error.file
            }
            Err(error) => return Err(error.error),
        }
    }
}

async fn fetch(
    asset: &ReleaseAsset,
    file: &mut std::fs::File,
    expected: &str,
    progress: &impl Fn(u64, u64),
) -> Result<(), String> {
    let mut resp = client()?
        .get(&asset.url)
        .header(reqwest::header::USER_AGENT, user_agent())
        .send()
        .await
        .map_err(|e| format!("Could not download the installer: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "GitHub returned {} for the installer.",
            resp.status()
        ));
    }
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("The download was interrupted: {e}"))?
    {
        received += chunk.len() as u64;
        if received > asset.size.max(1) {
            return Err("The download is larger than the release says.".into());
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| format!("Could not write the installer: {e}"))?;
        progress(received, asset.size);
    }
    file.sync_all().map_err(|e| e.to_string())?;
    if received != asset.size {
        return Err("The download ended early.".into());
    }
    if hex(&hasher.finalize()) != expected {
        return Err(
            "The installer's checksum does not match the release, so it was deleted.".into(),
        );
    }
    Ok(())
}

fn sha256_of(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher).ok()?;
    Some(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Hand a downloaded installer to the operating system: macOS opens the disk
/// image, Windows starts the setup program, Linux shows the file (an
/// AppImage or package is installed the user's own way there).
pub fn open_installer(path: &Path, folder: &Path) -> Result<(), String> {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if path.parent() != Some(folder) || !name.starts_with("FlacCompagnon-App_") || !path.is_file() {
        return Err("That is not a downloaded FlacCompagnon installer.".into());
    }
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = std::process::Command::new(path);
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(folder);
        c
    };
    #[cfg(target_os = "macos")]
    command.arg(path);
    command
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the installer: {e}"))
}

/// Open this project's release page in the browser. Only GitHub pages of
/// this repository are opened, whatever the frontend passes.
pub fn open_release_page(page: &str) -> Result<(), String> {
    if !page.starts_with("https://github.com/craft-and-code/FlacCompagnon/releases") {
        return Err("Not a FlacCompagnon release page.".into());
    }
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(target_os = "linux")]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(page)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the browser: {e}"))
}

#[cfg(test)]
#[path = "../../tests/unit/updates/download.rs"]
mod tests;
