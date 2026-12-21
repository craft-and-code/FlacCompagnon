//! The pure half of the update check: read GitHub's "latest release" answer,
//! decide whether it is newer than this build, and pick the installer that
//! fits this computer. No network here, so all of it is unit-tested.

use serde::Serialize;
use serde_json::Value;

/// One downloadable installer from a release.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub size: u64,
    #[serde(skip)]
    pub url: String,
    /// Lower-case hex SHA-256 that GitHub computed on upload, when it gives one.
    #[serde(skip)]
    pub sha256: Option<String>,
}

/// What the Check for Updates window shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub newer: bool,
    pub notes: String,
    pub published: String,
    pub page: String,
    /// The installer for this computer, or `None` when the release has none
    /// (then the window links to the release page instead).
    pub asset: Option<ReleaseAsset>,
}

/// The platform labels this project's release workflow puts in installer
/// names (`.github/workflows/release.yml`, "Rename artifacts").
pub fn installer_suffix(os: &str, arch: &str, appimage: bool) -> Option<&'static str> {
    match (os, arch) {
        ("macos", "aarch64") => Some("_macOS-AppleSilicon.dmg"),
        ("windows", "x86_64") => Some("_Windows-x64.exe"),
        ("linux", "x86_64") if appimage => Some("_x86_64.AppImage"),
        ("linux", "x86_64") => Some("_Linux-x86_64.deb"),
        _ => None,
    }
}

/// Parse a `releases/latest` response against the running version.
pub fn parse_release(
    json: &Value,
    current: &str,
    suffix: Option<&str>,
) -> Result<UpdateInfo, String> {
    let tag = json["tag_name"]
        .as_str()
        .ok_or("GitHub's answer has no release version.")?;
    let latest = tag.trim_start_matches('v').to_string();
    let newer = is_newer(&latest, current)?;
    let text = |key: &str| json[key].as_str().unwrap_or("").to_string();
    let asset = suffix.and_then(|suffix| {
        json["assets"].as_array()?.iter().find_map(|asset| {
            let name = asset["name"].as_str()?;
            let url = asset["browser_download_url"].as_str()?;
            (name.starts_with("FlacCompagnon-App_")
                && name.ends_with(suffix)
                && url.starts_with("https://github.com/"))
            .then(|| ReleaseAsset {
                name: name.to_string(),
                size: asset["size"].as_u64().unwrap_or(0),
                url: url.to_string(),
                sha256: asset["digest"]
                    .as_str()
                    .and_then(|d| d.strip_prefix("sha256:"))
                    .filter(|hex| hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
                    .map(str::to_ascii_lowercase),
            })
        })
    });
    Ok(UpdateInfo {
        current: current.to_string(),
        latest,
        newer,
        notes: text("body"),
        published: text("published_at"),
        page: text("html_url"),
        asset,
    })
}

/// Semantic-version comparison: `0.12.10` is newer than `0.12.9`, and a
/// pre-release (`1.0.0-beta`) is older than its release.
pub fn is_newer(latest: &str, current: &str) -> Result<bool, String> {
    let parse = |v: &str| {
        semver::Version::parse(v).map_err(|_| format!("\"{v}\" is not a version number."))
    };
    Ok(parse(latest)? > parse(current)?)
}

/// A file name in the download folder that does not overwrite anything:
/// `name`, then `stem (2).ext`, `stem (3).ext`, …
pub fn free_name(name: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(name) {
        return name.to_string();
    }
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    };
    (2..)
        .map(|n| format!("{stem} ({n}){ext}"))
        .find(|candidate| !taken(candidate))
        .unwrap_or_else(|| name.to_string())
}

#[cfg(test)]
#[path = "../../tests/unit/updates/release.rs"]
mod tests;
