use super::*;
use std::sync::Barrier;

#[test]
fn simultaneous_downloads_keep_each_installer_and_preserve_existing_files() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path();
    let name = "FlacCompagnon-App_1.2.3.dmg";
    let existing = folder.join(name);
    std::fs::write(&existing, b"existing download").unwrap();
    let ready = Barrier::new(2);
    let inputs = [b"first download".as_slice(), b"second download".as_slice()];
    let paths = std::thread::scope(|scope| {
        let downloads = inputs.map(|bytes| {
            let ready = &ready;
            scope.spawn(move || {
                let mut partial = NamedTempFile::new_in(folder).unwrap();
                partial.write_all(bytes).unwrap();
                ready.wait();
                save_installer(partial, folder, name).unwrap()
            })
        });
        downloads.map(|download| download.join().unwrap())
    });
    let mut names = paths.each_ref().map(|path| path.file_name().unwrap());
    names.sort_unstable();
    assert_eq!(
        names,
        [
            "FlacCompagnon-App_1.2.3 (2).dmg",
            "FlacCompagnon-App_1.2.3 (3).dmg"
        ]
    );
    for (path, expected) in paths.iter().zip(inputs) {
        assert_eq!(std::fs::read(path).unwrap(), expected);
    }
    assert_eq!(std::fs::read(existing).unwrap(), b"existing download");
    assert_eq!(std::fs::read_dir(folder).unwrap().count(), 3);
}

#[test]
fn the_updater_only_downloads_the_release_the_user_saw() {
    let info = UpdateInfo {
        current: "1.0.0".into(),
        latest: "1.2.0".into(),
        newer: true,
        notes: String::new(),
        published: String::new(),
        page: String::new(),
        asset: Some(ReleaseAsset {
            name: "FlacCompagnon-App_1.2.0.dmg".into(),
            size: 12,
            url: String::new(),
            sha256: None,
        }),
    };
    let error = download_asset(info.clone(), "1.1.0").unwrap_err();
    assert!(error.contains("1.2.0"));
    assert!(error.contains("Check for updates again"));
    assert_eq!(
        download_asset(info, "1.2.0").unwrap().name,
        "FlacCompagnon-App_1.2.0.dmg"
    );
}
