use super::*;

#[test]
fn builds_extm3u_with_tags() {
    let entries = vec![PlaylistEntry {
        path: "/music/a.flac".into(),
        duration_secs: 183.4,
        title: Some("Song".into()),
        artist: Some("Artist".into()),
    }];
    let m3u = build_extended_m3u(&entries);
    assert!(m3u.starts_with("#EXTM3U\n"));
    assert!(m3u.contains("#EXTINF:183,Artist - Song\n"));
    assert!(m3u.contains("/music/a.flac\n"));
}

#[test]
fn falls_back_to_file_stem_without_tags() {
    let entries = vec![PlaylistEntry {
        path: "/music/b.flac".into(),
        duration_secs: 10.0,
        title: None,
        artist: None,
    }];
    let m3u = build_extended_m3u(&entries);
    assert!(m3u.contains("#EXTINF:10,b\n"));
}

#[test]
fn fallback_labels_preserve_unix_backslashes_and_split_windows_paths() {
    let entries = [
        PlaylistEntry {
            path: r"/music/Suite\Take.flac".into(),
            duration_secs: 1.0,
            title: None,
            artist: None,
        },
        PlaylistEntry {
            path: r"\\server\Music\Take.flac".into(),
            duration_secs: 2.0,
            title: None,
            artist: None,
        },
    ];

    let output = build_extended_m3u(&entries);
    assert_eq!(
        output.lines().collect::<Vec<_>>(),
        [
            "#EXTM3U",
            r"#EXTINF:1,Suite\Take",
            &entries[0].path,
            "#EXTINF:2,Take",
            &entries[1].path
        ]
    );
}

#[test]
fn whitespace_only_tags_fall_back_to_the_filename() {
    let entries = [PlaylistEntry {
        path: "/music/Song.flac".into(),
        duration_secs: 4.0,
        title: Some(" \n\t".into()),
        artist: Some(" \r\n ".into()),
    }];
    assert_eq!(
        build_extended_m3u(&entries),
        "#EXTM3U\n#EXTINF:4,Song\n/music/Song.flac\n"
    );
}

#[test]
fn falls_back_to_artist_plus_file_stem_without_a_title() {
    let entries = vec![PlaylistEntry {
        path: "/music/c.flac".into(),
        duration_secs: 5.0,
        title: None,
        artist: Some("Artist".into()),
    }];
    let m3u = build_extended_m3u(&entries);
    assert!(m3u.contains("#EXTINF:5,Artist - c\n"));
}

#[test]
fn preserves_given_order() {
    let entries = vec![
        PlaylistEntry {
            path: "/m/2.flac".into(),
            duration_secs: 1.0,
            title: Some("Two".into()),
            artist: None,
        },
        PlaylistEntry {
            path: "/m/1.flac".into(),
            duration_secs: 1.0,
            title: Some("One".into()),
            artist: None,
        },
    ];
    let m3u = build_extended_m3u(&entries);
    assert!(m3u.find("Two").unwrap() < m3u.find("One").unwrap());
}

#[test]
fn simple_format_is_just_paths() {
    let entries = vec![
        PlaylistEntry {
            path: "/m/1.flac".into(),
            duration_secs: 1.0,
            title: Some("One".into()),
            artist: Some("Artist".into()),
        },
        PlaylistEntry {
            path: "/m/2.flac".into(),
            duration_secs: 2.0,
            title: None,
            artist: None,
        },
    ];
    let m3u = build_simple_m3u(&entries);
    assert_eq!(m3u, "/m/1.flac\n/m/2.flac\n");
    assert!(!m3u.contains("#EXTM3U"));
    assert!(!m3u.contains("#EXTINF"));
}

#[test]
fn build_playlist_dispatches_on_format() {
    let entries = vec![PlaylistEntry {
        path: "/m/1.flac".into(),
        duration_secs: 1.0,
        title: None,
        artist: None,
    }];
    assert_eq!(
        build_playlist(&entries, PlaylistFormat::Simple),
        "/m/1.flac\n"
    );
    assert!(build_playlist(&entries, PlaylistFormat::Extended).starts_with("#EXTM3U"));
}

#[test]
fn multiline_tags_do_not_add_extra_lines_to_the_playlist() {
    let entries = [PlaylistEntry {
        path: "/music/song.flac".into(),
        duration_secs: 42.0,
        title: Some("First line\r\nSecond line".into()),
        artist: Some("First artist\nSecond artist".into()),
    }];
    assert_eq!(
        build_extended_m3u(&entries),
        "#EXTM3U\n#EXTINF:42,First artist Second artist - First line Second line\n/music/song.flac\n"
    );
}
