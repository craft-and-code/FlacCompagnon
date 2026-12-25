use super::*;
use EstimateBasis::{Consistent, Lower, LowerUnconfirmed, Untested};

/// Drop measured on real encodes (see `ENCODER_DROP_DB`).
const FILTER: f32 = 85.0;

fn file(codec: Option<&str>, bitrate_kbps: u32, edge_hz: f64, drop_db: f32) -> FileAnalysis {
    // Everything but the fields under test comes from the row a real file
    // starts with.
    let mut file = crate::pipeline::list_file(std::path::Path::new("track"));
    file.error = None;
    file.codec = codec.map(str::to_string);
    file.sample_rate = 44_100;
    file.channels = 2;
    file.bitrate_kbps = Some(bitrate_kbps);
    file.cutoff_hz = Some(edge_hz);
    file.band_edge = Some(BandEdge {
        hz: edge_hz,
        drop_db,
    });
    file
}

fn estimated(mut file: FileAnalysis) -> (u32, EstimateBasis) {
    file.refresh_bitrate_estimate();
    let estimate = file.bitrate_estimate.expect("an estimate");
    (estimate.kbps, estimate.basis)
}

/// The corpus encodes themselves are the ground truth: an honest file at each
/// reference bitrate keeps it, for all three codecs.
#[test]
fn an_honest_encode_keeps_its_own_bitrate() {
    for (codec, references) in [
        ("MP3", MP3_REFERENCES),
        ("AAC", AAC_REFERENCES),
        ("Vorbis", VORBIS_REFERENCES),
    ] {
        for &(kbps, hz) in references {
            assert_eq!(
                estimated(file(Some(codec), kbps, hz, FILTER)),
                (kbps, Consistent),
                "{codec} {kbps} at {hz} Hz"
            );
        }
        // Full band, as LAME V0 or AAC at 256 kbps.
        assert_eq!(
            estimated(file(Some(codec), 256, 22_050.0, 0.0)),
            (256, Consistent)
        );
    }
}

/// LAME 3.100 VBR presets: measured edge, and the top of the typical bitrate
/// range LAME documents for the preset.
#[test]
fn a_dense_vbr_track_is_not_called_inflated() {
    for (preset, top_kbps, hz) in [
        ("V1", 250, 19_611.0),
        ("V2", 210, 18_917.0),
        ("V3", 195, 18_217.0),
        ("V4", 185, 17_539.0),
        ("V5", 150, 16_844.0),
        ("V6", 130, 16_839.0),
    ] {
        assert_eq!(
            estimated(file(Some("MP3"), top_kbps, hz, FILTER)),
            (top_kbps, Consistent),
            "{preset}"
        );
    }
}

/// Edges measured on 320 kbps files re-encoded from a lower bitrate.
#[test]
fn a_320_made_from_a_lower_bitrate_shows_the_lower_one() {
    for (source, hz) in [(128, 16_817.0), (192, 18_879.0), (256, 19_563.0)] {
        assert_eq!(
            estimated(file(Some("MP3"), 320, hz, FILTER)),
            (source, Lower)
        );
    }
}

/// A genuine 320 kbps MP3 of a dark recording used to read "~96, inflated".
/// Its treble fades below the content floor at 14 kHz without any filter:
/// 8 dB across the edge.
#[test]
fn a_dark_recording_is_not_called_inflated() {
    assert_eq!(
        estimated(file(Some("MP3"), 320, 13_959.0, 8.0)),
        (320, Consistent)
    );
    assert_eq!(estimated(file(None, 700, 13_959.0, 8.0)), (700, Consistent));
}

/// A genuine 192 kbps AAC from FFmpeg 6.1 used to read "~160, inflated".
#[test]
fn a_genuine_192_kbps_ffmpeg_aac_is_not_called_inflated() {
    assert_eq!(
        estimated(file(Some("AAC"), 192, 19_374.0, 82.0)),
        (192, Consistent)
    );
}

#[test]
fn a_genuine_lossless_file_repeats_its_own_bitrate() {
    for hz in [22_050.0, 20_500.0] {
        // 20.5 kHz: Opus sources, converters and mastering filters.
        assert_eq!(estimated(file(None, 900, hz, 66.0)), (900, Consistent));
    }
    // An edge typical of 320 kbps is as typical of a mastering filter.
    assert_eq!(
        estimated(file(None, 900, 20_284.0, FILTER)),
        (900, Consistent)
    );
}

#[test]
fn a_lossless_file_needs_the_lattice_to_be_marked() {
    let mut flac = file(None, 900, 18_879.0, 68.0);
    assert_eq!(estimated(flac.clone()), (192, LowerUnconfirmed));
    flac.detections.transcoding = true;
    assert_eq!(estimated(flac.clone()), (192, Lower));
    // Traced to a lossy codec that kept the full band: at most 320.
    flac.band_edge = Some(BandEdge {
        hz: 22_050.0,
        drop_db: 0.0,
    });
    assert_eq!(estimated(flac.clone()), (320, Lower));
    // Never above the file's own bitrate, whatever the bound.
    flac.bitrate_kbps = Some(250);
    assert_eq!(estimated(flac), (250, Lower));
}

#[test]
fn files_the_references_do_not_cover_repeat_their_bitrate_as_untested() {
    assert_eq!(
        estimated(file(Some("Opus"), 128, 20_500.0, 66.0)),
        (128, Untested)
    );
    for change in [
        (|f| f.channels = 1) as fn(&mut FileAnalysis),
        |f| f.sample_rate = 32_000,
        // Reports saved before the edge was measured.
        |f| f.band_edge = None,
    ] {
        for codec in [Some("MP3"), None] {
            let mut file = file(codec, 320, 15_500.0, FILTER);
            change(&mut file);
            assert_eq!(estimated(file), (320, Untested), "{codec:?}");
        }
    }
}

#[test]
fn no_estimate_without_a_bitrate_a_spectrum_or_a_readable_file() {
    for change in [
        (|f| f.bitrate_kbps = None) as fn(&mut FileAnalysis),
        |f| f.cutoff_hz = None,
        |f| f.error = Some("decode error".into()),
    ] {
        let mut file = file(Some("MP3"), 320, 16_844.0, FILTER);
        change(&mut file);
        file.refresh_bitrate_estimate();
        assert_eq!(file.bitrate_estimate, None);
    }
}
