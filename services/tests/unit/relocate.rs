use super::*;

fn paths(list: &[&str]) -> Vec<PathBuf> {
    list.iter().map(PathBuf::from).collect()
}

#[test]
fn a_moved_library_is_found_by_file_name() {
    let missing = vec!["/old/Album/01 Intro.flac".to_string()];
    let found = paths(&["/new/Album/01 Intro.flac", "/new/Album/02 Next.flac"]);
    assert_eq!(
        match_moved_files(&missing, &found),
        vec![Relocation {
            from: "/old/Album/01 Intro.flac".into(),
            to: "/new/Album/01 Intro.flac".into(),
        }]
    );
}

/// The case the whole suffix score exists for: a discography where the
/// file name alone is ambiguous. Picking by name only would be a coin
/// toss, and a wrong pick here silently repoints a row at another album's
/// track.
#[test]
fn the_album_folder_breaks_a_tie_between_identical_names() {
    let missing = vec!["/old/Reise Reise/01 Intro.flac".to_string()];
    let found = paths(&[
        "/new/Mutter/01 Intro.flac",
        "/new/Reise Reise/01 Intro.flac",
        "/new/Sehnsucht/01 Intro.flac",
    ]);
    let got = match_moved_files(&missing, &found);
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].to, "/new/Reise Reise/01 Intro.flac");
}

/// A listing assembled from several folders: pointing at one of them must
/// fix that folder's files and leave the others untouched, rather than
/// refusing because it cannot fix everything.
#[test]
fn a_partial_match_relocates_what_it_can() {
    let missing = vec![
        "/old/a/one.flac".to_string(),
        "/elsewhere/two.flac".to_string(),
    ];
    let found = paths(&["/new/a/one.flac"]);
    let got = match_moved_files(&missing, &found);
    assert_eq!(got.len(), 1, "{got:?}");
    assert_eq!(got[0].from, "/old/a/one.flac");
}

#[test]
fn case_differences_do_not_change_the_ranking() {
    let missing = vec!["/old/Reise Reise/01 Intro.flac".to_string()];
    let found = paths(&[
        "/new/MUTTER/01 Intro.flac",
        "/new/reise reise/01 Intro.flac",
    ]);
    let got = match_moved_files(&missing, &found);
    assert_eq!(got[0].to, "/new/reise reise/01 Intro.flac");
}

#[test]
fn a_file_already_at_its_recorded_path_is_not_a_move() {
    let missing = vec!["/same/one.flac".to_string()];
    assert!(match_moved_files(&missing, &paths(&["/same/one.flac"])).is_empty());
}

#[test]
fn nothing_to_match_is_not_an_error() {
    assert!(match_moved_files(&[], &paths(&["/new/one.flac"])).is_empty());
    assert!(match_moved_files(&["/old/one.flac".to_string()], &[]).is_empty());
}

#[test]
fn shared_suffix_counts_from_the_end() {
    assert_eq!(
        shared_suffix(
            &path_parts(Path::new("/a/b/c.flac")),
            &path_parts(Path::new("/x/b/c.flac"))
        ),
        2
    );
    assert_eq!(
        shared_suffix(
            &path_parts(Path::new("/a/b/c.flac")),
            &path_parts(Path::new("/x/y/c.flac"))
        ),
        1
    );
    assert_eq!(
        shared_suffix(
            &path_parts(Path::new("/a/b/c.flac")),
            &path_parts(Path::new("/x/y/z.flac"))
        ),
        0
    );
}

#[test]
fn equally_plausible_tracks_are_left_missing() {
    let missing = vec!["/old/Album/Intro.flac".into()];
    assert!(match_moved_files(
        &missing,
        &paths(&["/new/A/Intro.flac", "/new/B/Intro.flac"])
    )
    .is_empty());
}

#[test]
fn two_missing_tracks_never_claim_the_same_destination() {
    let missing = vec![
        "/old/Album A/Intro.flac".into(),
        "/old/Album B/Intro.flac".into(),
        "/old/Album B/Other.flac".into(),
    ];
    let got = match_moved_files(
        &missing,
        &paths(&["/new/Album C/Intro.flac", "/new/Album B/Other.flac"]),
    );
    assert_eq!(
        got,
        vec![Relocation {
            from: "/old/Album B/Other.flac".into(),
            to: "/new/Album B/Other.flac".into(),
        }]
    );
}

#[test]
fn a_windows_report_can_be_relocated_on_another_platform() {
    let missing = vec!["C:\\Music\\Album\\TRACK.FLAC".into()];
    let got = match_moved_files(
        &missing,
        &paths(&["/new/Other/track.flac", "/new/Album/track.flac"]),
    );
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].to, "/new/Album/track.flac");
}

#[cfg(unix)]
#[test]
fn a_posix_backslash_in_a_file_name_cannot_match_an_unrelated_basename() {
    let source = r"/old/Album/Duet\Live.flac";
    let moved = r"/new/Album/Duet\Live.flac";
    let decoy = "/new/Album/Duet/Live.flac";
    let missing = vec![source.into()];

    assert!(match_moved_files(&missing, &paths(&[decoy])).is_empty());
    assert_eq!(
        match_moved_files(&missing, &paths(&[decoy, moved])),
        vec![Relocation {
            from: source.into(),
            to: moved.into(),
        }]
    );
}
