use super::*;
use serde_json::json;

const DIGEST: &str = "de68a1fbcab5272c9b73d5d8ed0cfacfb17de345e5d7ee85ae3a5949d340fdb1";

/// Shaped like GitHub's `releases/latest` answer for v0.12.1 (trimmed).
fn release(tag: &str) -> serde_json::Value {
    json!({
        "tag_name": tag,
        "html_url": "https://github.com/craft-and-code/FlacCompagnon/releases/tag/v0.12.1",
        "published_at": "2026-12-17T06:55:12Z",
        "body": "## What's new",
        "assets": [
            {"name": "FlacCompagnon-CLI_0.12.1_macOS-AppleSilicon.tar.gz", "size": 1,
             "digest": format!("sha256:{DIGEST}"),
             "browser_download_url": "https://github.com/x/cli.tar.gz"},
            {"name": "FlacCompagnon-App_0.12.1_macOS-AppleSilicon.dmg", "size": 9869530,
             "digest": format!("sha256:{}", DIGEST.to_uppercase()),
             "browser_download_url": "https://github.com/craft-and-code/FlacCompagnon/releases/download/v0.12.1/FlacCompagnon-App_0.12.1_macOS-AppleSilicon.dmg"},
            {"name": "FlacCompagnon-App_0.12.1_Windows-x64.exe", "size": 8415680,
             "browser_download_url": "https://github.com/craft-and-code/FlacCompagnon/releases/download/v0.12.1/FlacCompagnon-App_0.12.1_Windows-x64.exe"}
        ]
    })
}

#[test]
fn versions_compare_as_numbers_not_text() {
    assert!(is_newer("0.12.10", "0.12.9").unwrap());
    assert!(is_newer("1.0.0", "0.99.99").unwrap());
    assert!(!is_newer("0.12.1", "0.12.1").unwrap());
    assert!(!is_newer("0.11.9", "0.12.1").unwrap());
    assert!(!is_newer("1.0.0-beta", "1.0.0").unwrap());
    assert!(is_newer("nightly", "0.12.1").is_err());
}

#[test]
fn picks_this_computers_installer_with_its_checksum() {
    let suffix = installer_suffix("macos", "aarch64", false);
    let info = parse_release(&release("v0.13.0"), "0.12.1", suffix).unwrap();
    assert!(info.newer);
    assert_eq!(info.latest, "0.13.0");
    let asset = info.asset.unwrap();
    assert_eq!(
        asset.name,
        "FlacCompagnon-App_0.12.1_macOS-AppleSilicon.dmg"
    );
    assert_eq!(asset.size, 9869530);
    assert_eq!(asset.sha256.as_deref(), Some(DIGEST));
}

#[test]
fn the_same_version_is_not_an_update() {
    let info = parse_release(&release("v0.12.1"), "0.12.1", None).unwrap();
    assert!(!info.newer);
    assert_eq!(info.asset, None);
}

#[test]
fn an_installer_without_a_checksum_has_none_to_trust() {
    let suffix = installer_suffix("windows", "x86_64", false);
    let asset = parse_release(&release("v0.13.0"), "0.12.1", suffix)
        .unwrap()
        .asset
        .unwrap();
    assert_eq!(asset.sha256, None);
}

#[test]
fn computers_without_a_build_get_no_installer() {
    assert_eq!(installer_suffix("macos", "x86_64", false), None);
    assert_eq!(installer_suffix("linux", "aarch64", true), None);
    assert_eq!(
        installer_suffix("linux", "x86_64", true),
        Some("_x86_64.AppImage")
    );
    let info = parse_release(&release("v0.13.0"), "0.12.1", Some("_x86_64.AppImage")).unwrap();
    assert_eq!(info.asset, None);
}

#[test]
fn installers_hosted_elsewhere_are_ignored() {
    let mut json = release("v0.13.0");
    json["assets"][1]["browser_download_url"] = json!("https://example.com/FlacCompagnon.dmg");
    let suffix = installer_suffix("macos", "aarch64", false);
    assert_eq!(parse_release(&json, "0.12.1", suffix).unwrap().asset, None);
}

#[test]
fn a_download_never_overwrites_an_existing_file() {
    let taken = ["a.dmg", "a (2).dmg"];
    assert_eq!(free_name("b.dmg", |n| taken.contains(&n)), "b.dmg");
    assert_eq!(free_name("a.dmg", |n| taken.contains(&n)), "a (3).dmg");
}
