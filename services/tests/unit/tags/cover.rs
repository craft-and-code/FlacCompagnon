use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use lofty::picture::{MimeType, Picture};
use lofty::tag::Tag;

use super::super::{
    copy_tags, read_tags, read_tags_with_pictures, write_tags, FieldEdit, TagEdits,
};
use super::image::decode_cover;
use super::*;

/// A byte-minimal PNG: real 8-byte signature and an `IHDR` chunk carrying
/// `width`/`height`, nothing else. `PictureInformation::from_png` only
/// reads the signature and the IHDR fields (it returns before touching
/// `IDAT`/`IEND` unless the color type is indexed), so this is enough to
/// exercise the cover-art round trip without a real encoder or a
/// hand-copied binary fixture.
fn tiny_png(width: u32, height: u32) -> Vec<u8> {
    let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    png.extend_from_slice(&13u32.to_be_bytes()); // chunk length
    png.extend_from_slice(b"IHDR");
    png.extend_from_slice(&width.to_be_bytes());
    png.extend_from_slice(&height.to_be_bytes());
    png.push(8); // bit depth
    png.push(2); // color type: truecolor (avoids the indexed/PLTE branch)
    png.push(0); // compression method
    png.push(0); // filter method
    png.push(0); // interlace method
    png.extend_from_slice(&[0, 0, 0, 0]); // CRC (unchecked by lofty here)
    png
}

/// A minimal, silent WAV — same fixture style as the rest of the crate's
/// tests (`hound`-generated, no real audio content needed).
fn synth_wav() -> tempfile::TempPath {
    let file = tempfile::Builder::new().suffix(".wav").tempfile().unwrap();
    let path = file.into_temp_path();
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&path, spec).unwrap();
    for _ in 0..1000 {
        writer.write_sample(0i16).unwrap();
        writer.write_sample(0i16).unwrap();
    }
    writer.finalize().unwrap();
    path
}

fn set_png(picture_type: &str, png: &[u8]) -> CoverEdit {
    CoverEdit::Set {
        mime: "image/png".to_string(),
        data_base64: B64.encode(png),
        picture_type: picture_type.to_string(),
    }
}

#[test]
fn metadata_only_tag_reads_keep_text_without_embedded_artwork() {
    let path = synth_wav();
    write_tags(
        &path,
        &TagEdits {
            artist: FieldEdit::Set("Fixture Artist".into()),
            pictures: vec![set_png("CoverFront", &tiny_png(1, 1))],
            ..Default::default()
        },
    )
    .unwrap();

    let metadata = read_tags_with_pictures(&path, false).unwrap();
    assert_eq!(metadata.artist.as_deref(), Some("Fixture Artist"));
    assert!(metadata.pictures.is_empty());
    assert_eq!(read_tags(&path).unwrap().pictures.len(), 1);
}

#[test]
fn cover_art_round_trip() {
    let path = synth_wav();
    let png = tiny_png(1, 1);
    write_tags(
        &path,
        &TagEdits {
            pictures: vec![set_png("CoverFront", &png)],
            ..Default::default()
        },
    )
    .unwrap();

    let read = read_tags(&path).unwrap();
    let cover = read.pictures.first().expect("cover art should be present");
    assert_eq!(cover.mime, "image/png");
    assert_eq!(cover.width, 1);
    assert_eq!(cover.height, 1);
    assert_eq!(cover.picture_type, "CoverFront");
    assert_eq!(B64.decode(&cover.data_base64).unwrap(), png);

    // Clearing removes it.
    write_tags(
        &path,
        &TagEdits {
            pictures: vec![CoverEdit::Clear {
                picture_type: "CoverFront".into(),
            }],
            ..Default::default()
        },
    )
    .unwrap();
    assert!(read_tags(&path).unwrap().pictures.is_empty());
}

/// A back image must remain independently selectable after a front image
/// is written, and replacing or clearing one role must preserve the other.
#[test]
fn pictures_of_other_roles_survive_set_and_clear() {
    let path = synth_wav();
    let front = tiny_png(1, 1);
    let back = tiny_png(2, 2);
    write_tags(
        &path,
        &TagEdits {
            pictures: vec![set_png("CoverFront", &front), set_png("CoverBack", &back)],
            ..Default::default()
        },
    )
    .unwrap();
    let pictures = read_tags(&path).unwrap().pictures;
    assert_eq!(pictures.len(), 2);
    assert!(pictures
        .iter()
        .any(|p| p.picture_type == "CoverFront" && p.width == 1));
    assert!(pictures
        .iter()
        .any(|p| p.picture_type == "CoverBack" && p.width == 2));

    write_tags(
        &path,
        &TagEdits {
            pictures: vec![set_png("CoverBack", &tiny_png(3, 3))],
            ..Default::default()
        },
    )
    .unwrap();
    let pictures = read_tags(&path).unwrap().pictures;
    assert_eq!(pictures.len(), 2);
    assert!(pictures
        .iter()
        .any(|p| p.picture_type == "CoverFront" && p.width == 1));
    assert!(pictures
        .iter()
        .any(|p| p.picture_type == "CoverBack" && p.width == 3));

    write_tags(
        &path,
        &TagEdits {
            pictures: vec![CoverEdit::Clear {
                picture_type: "CoverBack".into(),
            }],
            ..Default::default()
        },
    )
    .unwrap();
    let pictures = read_tags(&path).unwrap().pictures;
    assert_eq!(pictures.len(), 1);
    assert_eq!(pictures[0].picture_type, "CoverFront");
}

#[test]
fn copying_tags_keeps_every_picture_role() {
    let source = synth_wav();
    let destination = synth_wav();
    write_tags(
        &source,
        &TagEdits {
            pictures: vec![
                set_png("CoverFront", &tiny_png(1, 1)),
                set_png("CoverBack", &tiny_png(2, 2)),
                set_png("CoverBack", &tiny_png(3, 3)),
            ],
            ..Default::default()
        },
    )
    .unwrap();

    copy_tags(&source, &destination).unwrap();
    let pictures = read_tags(&destination).unwrap().pictures;
    assert_eq!(pictures.len(), 3);
    assert!(pictures.iter().any(|p| p.picture_type == "CoverFront"));
    assert_eq!(
        pictures
            .iter()
            .filter(|p| p.picture_type == "CoverBack")
            .count(),
        2
    );
}

#[test]
fn write_cover_file_round_trips_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("cover.png");
    let png = tiny_png(2, 2);
    write_cover_file(&dest, &B64.encode(&png)).unwrap();
    assert_eq!(std::fs::read(&dest).unwrap(), png);
}

/// An unrecognized role string (never offered by the frontend, but
/// defensively handled) falls back to `Other` instead of failing the
/// write — see `parse_picture_type`'s doc comment.
#[test]
fn unrecognized_picture_type_falls_back_to_other() {
    let path = synth_wav();
    let png = tiny_png(1, 1);
    write_tags(
        &path,
        &TagEdits {
            pictures: vec![set_png("SomethingLoftyDoesntKnow", &png)],
            ..Default::default()
        },
    )
    .unwrap();

    let cover = read_tags(&path)
        .unwrap()
        .pictures
        .into_iter()
        .next()
        .expect("cover art should be present");
    assert_eq!(cover.picture_type, "Other");
}

#[test]
fn a_cover_larger_than_the_limit_is_rejected_before_encoding() {
    assert!(cover_from_bytes(vec![0; MAX_COVER_BYTES + 1], "oversized").is_err());
}

#[test]
fn a_cover_above_twelve_mib_remains_previewable_within_the_flac_block_budget() {
    let mut bytes = tiny_png(4000, 4000);
    bytes.resize(16_510_678, 0);
    let mut tag = Tag::new(lofty::tag::TagType::VorbisComments);
    tag.push_picture(
        Picture::unchecked(bytes.clone())
            .mime_type(MimeType::Png)
            .build(),
    );
    let (pictures, warnings) = extract_all(&tag, "large embedded picture");
    assert!(warnings.is_empty());
    let picture = pictures
        .first()
        .expect("a legal-size FLAC picture remains available");
    assert_eq!(picture.size_bytes, bytes.len());
    assert_eq!((picture.width, picture.height), (4000, 4000));
    assert_eq!(B64.decode(&picture.data_base64).unwrap(), bytes);
}

#[test]
fn an_image_with_excessive_pixel_dimensions_is_rejected() {
    assert!(cover_from_bytes(tiny_png(100_000, 100_000), "huge dimensions").is_err());
}

#[test]
fn oversized_base64_cover_edits_do_not_allocate_decoded_bytes() {
    let encoded = "A".repeat(MAX_COVER_BYTES.div_ceil(3) * 4 + 4);
    assert!(decode_cover(&encoded, "oversized edit").is_err());
}

#[test]
fn an_unrecognized_image_is_rejected_without_panicking() {
    for bytes in [vec![], vec![0xff], b"not an image".to_vec()] {
        assert!(cover_from_bytes(bytes, "malformed").is_err());
    }
}

#[cfg(unix)]
#[test]
fn exporting_a_cover_cannot_overwrite_audio_through_a_symlink() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.flac");
    let cover = dir.path().join("cover.png");
    std::fs::write(&audio, b"audio data").unwrap();
    std::os::unix::fs::symlink(&audio, &cover).unwrap();
    assert!(write_cover_file(&cover, &B64.encode(tiny_png(1, 1))).is_err());
    assert_eq!(std::fs::read(audio).unwrap(), b"audio data");
}

#[test]
fn oversized_embedded_cover_dimensions_are_rejected_before_base64_encoding() {
    let mut tag = Tag::new(lofty::tag::TagType::VorbisComments);
    tag.push_picture(
        Picture::unchecked(tiny_png(100_000, 100_000))
            .mime_type(MimeType::Png)
            .build(),
    );
    let (pictures, warnings) = extract_all(&tag, "embedded cover");
    assert!(pictures.is_empty());
    assert_eq!(warnings.len(), 1);
}

fn unpreviewable_cover_fixture() -> (tempfile::TempPath, Vec<u8>) {
    use lofty::{
        config::WriteOptions,
        file::TaggedFileExt,
        tag::{ItemKey, TagExt},
    };
    let path = synth_wav();
    let tagged = lofty::read_from_path(&path).unwrap();
    let mut tag = Tag::new(tagged.primary_tag_type());
    tag.insert_text(ItemKey::TrackTitle, "Original title".into());
    // Keep the tag readable within Lofty's own allocation budget; its image
    // dimensions still exceed our independent 64-megapixel preview budget.
    let picture = tiny_png(100_000, 100_000);
    tag.push_picture(
        Picture::unchecked(picture.clone())
            .mime_type(MimeType::Png)
            .build(),
    );
    tag.save_to_path(&path, WriteOptions::default()).unwrap();
    (path, picture)
}

#[test]
fn oversized_cover_dimensions_do_not_hide_text_tags_or_change_artwork_on_text_edit() {
    use lofty::{file::TaggedFileExt, tag::ItemKey};
    let (path, picture) = unpreviewable_cover_fixture();
    let read = read_tags(&path).expect("a blocked artwork preview must not hide text tags");
    assert_eq!(read.title.as_deref(), Some("Original title"));
    assert!(read.pictures.is_empty());
    assert!(!read.picture_warnings.is_empty());
    write_tags(
        &path,
        &TagEdits {
            title: super::super::FieldEdit::Set("Edited title".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let reread = lofty::read_from_path(&path).unwrap();
    let tag = reread.primary_tag().unwrap();
    assert_eq!(tag.get_string(ItemKey::TrackTitle), Some("Edited title"));
    assert_eq!(tag.pictures()[0].data(), picture);
    let samples = hound::WavReader::open(&path)
        .unwrap()
        .into_samples::<i16>()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert_eq!(samples, vec![0; 2000]);
}

#[test]
fn copying_tags_cannot_silently_drop_an_unpreviewable_picture() {
    let (source, _) = unpreviewable_cover_fixture();
    let destination = synth_wav();
    let before = std::fs::read(&destination).unwrap();
    assert!(copy_tags(&source, &destination).is_err());
    assert_eq!(std::fs::read(destination).unwrap(), before);
}

#[test]
fn exporting_a_cover_to_an_audio_path_cannot_destroy_the_audio() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.flac");
    std::fs::write(&audio, b"original audio").unwrap();
    assert!(write_cover_file(&audio, &B64.encode(tiny_png(1, 1))).is_err());
    assert_eq!(std::fs::read(audio).unwrap(), b"original audio");
}

#[cfg(unix)]
#[test]
fn named_pipe_cover_is_rejected_without_waiting_for_a_writer() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cover.png");
    assert!(std::process::Command::new("mkfifo")
        .arg(&path)
        .status()
        .unwrap()
        .success());
    assert!(read_cover_file(&path).is_err());
}
