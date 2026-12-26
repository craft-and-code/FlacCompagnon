use super::*;

fn vote(offset: usize, likelihood: f64) -> TranscodeEvidence {
    TranscodeEvidence {
        offset,
        likelihood,
        detected: likelihood > Mp3Params::default().significance,
    }
}

fn passage(side: usize, common: usize) -> Group {
    let p = vote(common, 0.3);
    Group::new([p, p, p, vote(side, 0.45)])
}

#[test]
fn first_flight_mp3_survives_a_competing_aac_signature() {
    // Measured positions from the 48 kHz LAME 320 kbit/s fixture.
    // The highest first peak belongs to Side alone.
    let groups = [144, 528, 528, 528].map(|s| passage(s, 528));
    let search = resolve_groups(&groups).unwrap();
    assert!(!search.primary.detected);
    let result = search.resolve(true);
    assert!(result.detected);
    assert_eq!(result.offset, 528);
}

#[test]
fn two_matching_late_peaks_cannot_override_aac_without_all_twelve_votes() {
    for missing in 0..12 {
        let groups = std::array::from_fn::<_, 4, _>(|i| {
            let mut votes = [vote(528, 0.2); 4];
            votes[3] = vote(if i == 0 { 144 } else { 528 }, 0.3);
            if missing / 3 == i {
                votes[missing % 3] = vote(528, Mp3Params::default().significance);
            }
            Group::new(votes)
        });
        assert!(!resolve_groups(&groups).unwrap().resolve(true).detected);
        assert!(resolve_groups(&groups).unwrap().resolve(false).detected);
    }
}

#[test]
fn different_positions_or_missing_groups_do_not_establish_double_agreement() {
    for peaks in [[144, 90, 90, 90], [144, 85, 90, 100]] {
        let groups = peaks.map(|s| passage(s, 528));
        assert!(!resolve_groups(&groups).unwrap().resolve(true).detected);
    }
    let short = [144, 528, 528].map(|s| passage(s, 528));
    assert!(!resolve_groups(&short).unwrap().resolve(true).detected);
}

#[test]
fn repeated_first_position_is_independent_of_the_aac_finding() {
    let groups = [passage(13, 200), passage(13, 101)];
    assert!(resolve_groups(&groups).unwrap().resolve(true).detected);
    assert!(repeated(vote(7, 0.), vote(7, 0.15)).is_some());
    assert!(repeated(vote(7, 0.), vote(7, 0.01)).is_none());
}
