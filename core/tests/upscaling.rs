//! Independent integer fixtures exercise the complete decoder-to-verdict path.
//! The source is quantized before export; no detector helper generates truth.

use std::{f64::consts::TAU, path::Path};

use flaccompagnon_core::{
    analysis::{
        analyzer::AnalysisSummary,
        bitdepth::BitDepthMethod,
        detections::{classify, Detections},
    },
    decode::{decode_and_analyze, decode_and_analyze_flac, DecodeOutcome, FlacMd5Status},
    pipeline::analyze_file_selected,
    transcode::TranscodeEvidence,
    FileAnalysis, ScanOptions,
};
use flacenc::{component::BitRepr, error::Verify};

const RATE: u32 = 44_100;
const FRAMES: usize = 16_384;

struct Noise(u64);

impl Noise {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1);
        (self.0 >> 11) as f64 / ((1u64 << 53) as f64)
    }
}

fn source_16() -> Vec<i32> {
    (0..FRAMES)
        .map(|n| {
            let time = n as f64 / f64::from(RATE);
            let value = 0.53 * (TAU * 997.3 * time).sin()
                + 0.21 * (TAU * 1739.1 * time).sin()
                + 0.09 * (TAU * 137.7 * time).cos();
            (value * 32768.0).round() as i32
        })
        .collect()
}

fn native_24() -> Vec<i32> {
    (0..FRAMES)
        .map(|n| (6_000_000.0 * (TAU * 997.3 * n as f64 / f64::from(RATE)).sin()).round() as i32)
        .collect()
}

fn export_24(shaped: bool) -> Vec<i32> {
    let mut noise = Noise(0x5eeda11);
    let mut previous = 0.0;
    source_16()
        .into_iter()
        .map(|sample| {
            // Two independent uniforms produce TPDF noise. First differencing
            // moves its energy upward without touching the 16-bit source.
            let current = (noise.next() - noise.next()) * if shaped { 6.0 } else { 1.0 };
            let residual = if shaped { current - previous } else { current };
            previous = current;
            (sample << 8) + residual.round() as i32
        })
        .collect()
}

fn write_wav(path: &Path, bits: u16, channels: u16, samples: &[i32]) {
    let spec = hound::WavSpec {
        channels,
        sample_rate: RATE,
        bits_per_sample: bits,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("create fixture");
    for &sample in samples {
        writer.write_sample(sample).expect("write fixture sample");
    }
    writer.finalize().expect("finish fixture");
}

fn write_flac(path: &Path, samples: &[i32]) {
    let mut config = flacenc::config::Encoder::default();
    config.multithread = false;
    config.block_size = 4096;
    let config = config.into_verified().expect("valid encoder config");
    let source = flacenc::source::MemSource::from_samples(samples, 1, 24, RATE as usize);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .expect("encode independent fixture");
    let mut bytes = flacenc::bitsink::ByteSink::new();
    stream.write(&mut bytes).expect("serialize fixture");
    std::fs::write(path, bytes.as_slice()).expect("save fixture");
}

fn finish(decoded: DecodeOutcome) -> AnalysisSummary {
    assert_eq!(decoded.sample_rate, RATE);
    decoded
        .analyzer
        .finish(decoded.sample_rate, decoded.declared_bits)
}

fn wav_summary(bits: u16, channels: u16, samples: &[i32]) -> AnalysisSummary {
    let directory = tempfile::tempdir().expect("fixture directory");
    let path = directory.path().join("fixture.wav");
    write_wav(&path, bits, channels, samples);
    let decoded = decode_and_analyze(&path).expect("decode fixture");
    assert_eq!(decoded.declared_bits, Some(u32::from(bits)));
    assert_eq!(decoded.channels, usize::from(channels));
    finish(decoded)
}

fn verdict(summary: &AnalysisSummary, declared: u32) -> Detections {
    // Upscaling is independent of codec detection; avoid running an expensive
    // unrelated codec search and supply its completed negative result.
    classify(
        summary,
        RATE,
        Some(declared),
        summary.real_bit_depth,
        Ok(TranscodeEvidence {
            likelihood: 0.0,
            offset: 0,
            contrast: 0.0,
            detected: false,
        }),
    )
}

fn assert_depth(summary: &AnalysisSummary, depth: u32, stored: u32, method: BitDepthMethod) {
    assert_eq!(summary.real_bit_depth, Some(depth));
    let evidence = summary.bit_depth_evidence.expect("integer evidence");
    assert_eq!(evidence.stored_bits, stored);
    assert_eq!(evidence.method, method);
}

#[test]
fn wav_padding_and_export_dither_retain_the_known_16_bit_source() {
    let padded: Vec<_> = source_16().into_iter().map(|sample| sample << 8).collect();
    for (samples, stored, method) in [
        (padded, 16, BitDepthMethod::Stored),
        (export_24(false), 24, BitDepthMethod::NarrowGrid),
        (export_24(true), 24, BitDepthMethod::NarrowGrid),
    ] {
        let summary = wav_summary(24, 1, &samples);
        assert_depth(&summary, 16, stored, method);
        let detection = verdict(&summary, 24);
        assert!(detection.upscaling, "{}", detection.detail);
        assert_eq!(detection.summary, "Flagged");
    }
}

#[test]
fn shibata_grid_and_occupied_bits_agree_in_wav_and_flac() {
    let noise = include_bytes!("fixtures/upscaling/shibata.i8");
    let samples: Vec<_> = source_16()
        .into_iter()
        .cycle()
        .zip(noise)
        .map(|(sample, &residual)| (sample << 8) + i32::from(residual as i8))
        .collect();
    let directory = tempfile::tempdir().expect("fixture directory");
    let path = directory.path().join("shibata.flac");
    write_flac(&path, &samples);
    let (decoded, _) = decode_and_analyze_flac(&path, false).expect("decode FLAC fixture");
    for summary in [wav_summary(24, 1, &samples), finish(decoded)] {
        assert_depth(&summary, 16, 24, BitDepthMethod::NarrowGrid);
        assert!(verdict(&summary, 24).upscaling);
    }
}

#[test]
fn shaped_export_residual_larger_than_eight_lsb_does_not_hide_upscaling() {
    let samples = export_24(true);
    let residual_max = samples
        .iter()
        .map(|v| ((v + 128).rem_euclid(256) - 128).abs())
        .max();
    assert!(residual_max.is_some_and(|max| (9..=12).contains(&max)));
    assert_depth(
        &wav_summary(24, 1, &samples),
        16,
        24,
        BitDepthMethod::NarrowGrid,
    );
}

#[test]
fn independent_flac_encoding_matches_both_decoder_paths() {
    let directory = tempfile::tempdir().expect("fixture directory");
    let path = directory.path().join("export.flac");
    for samples in [
        source_16().into_iter().map(|v| v << 8).collect::<Vec<_>>(),
        export_24(false),
        export_24(true),
    ] {
        write_flac(&path, &samples);
        let generic = finish(decode_and_analyze(&path).expect("generic FLAC decode"));
        let (decoded, md5) = decode_and_analyze_flac(&path, true).expect("fused FLAC decode");
        assert_eq!(md5, FlacMd5Status::Match);
        let fused = finish(decoded);
        assert_eq!(generic.real_bit_depth, Some(16));
        assert_eq!(fused.real_bit_depth, generic.real_bit_depth);
        assert_eq!(fused.bit_depth_evidence, generic.bit_depth_evidence);
        assert!(verdict(&fused, 24).upscaling);
    }
}

#[test]
fn directly_generated_native_24_bit_sine_and_noise_are_not_upscaled() {
    let mut random = Noise(0xfeed100);
    let sine = native_24();
    let noise: Vec<_> = (0..FRAMES)
        .map(|_| ((random.next() - 0.5) * 12_000_000.0).round() as i32)
        .collect();
    let noisy_sine: Vec<_> = sine
        .iter()
        .map(|v| v + ((random.next() - 0.5) * 100.0).round() as i32)
        .collect();
    for samples in [sine, noise, noisy_sine] {
        let summary = wav_summary(24, 1, &samples);
        assert_depth(&summary, 24, 24, BitDepthMethod::Stored);
        let detection = verdict(&summary, 24);
        assert!(!detection.upscaling, "{}", detection.detail);
        assert_eq!(detection.summary, "Clean");
    }
}

#[test]
fn one_low_depth_channel_does_not_override_a_native_channel() {
    let samples: Vec<_> = export_24(true)
        .into_iter()
        .zip(native_24())
        .flat_map(|(left, right)| [left, right])
        .collect();
    let summary = wav_summary(24, 2, &samples);
    assert_depth(&summary, 24, 24, BitDepthMethod::Stored);
    assert!(!verdict(&summary, 24).upscaling);
}

#[test]
fn native_tail_vetoes_an_apparently_upscaled_file() {
    let mut samples = export_24(true);
    samples.extend(native_24().into_iter().take(64));
    let summary = wav_summary(24, 1, &samples);
    assert_depth(&summary, 24, 24, BitDepthMethod::Stored);
    assert!(!verdict(&summary, 24).upscaling);
}

#[test]
fn digital_silence_has_its_own_verdict_without_a_depth_or_quality_claim() {
    use flaccompagnon_core::{analyze_file, report, FolderReport};
    let directory = tempfile::tempdir().expect("fixture directory");
    let mut files = Vec::new();
    for extension in ["wav", "flac"] {
        let path = directory.path().join(format!("silent.{extension}"));
        let silence = vec![0; FRAMES];
        if extension == "wav" {
            write_wav(&path, 24, 2, &silence);
        } else {
            write_flac(&path, &silence);
        }
        let file = analyze_file(&path, &ScanOptions::default());
        assert!(file.error.is_none(), "{:?}", file.error);
        assert_eq!(file.declared_bits, Some(24));
        assert_eq!(file.real_bit_depth, None);
        assert_eq!(file.bit_depth_evidence, None);
        assert_eq!(file.badge, None);
        assert!(!file.detections.upscaling);
        assert_eq!(file.detections.summary, "Digital silence");
        files.push(file);
    }
    let folder = FolderReport {
        root: String::new(),
        files,
        has_flac: true,
    };
    let json = report::build_json(&folder).expect("save silence");
    let loaded = report::parse_json(&json).expect("load silence");
    assert!(loaded
        .files
        .iter()
        .all(|f| f.detections.summary == "Digital silence"));
    assert_eq!(
        report::build_csv(&loaded)
            .matches("Digital silence")
            .count(),
        2
    );
}

#[test]
fn one_nonzero_sample_at_the_end_of_one_channel_rules_out_silence() {
    let mut samples = vec![0; FRAMES * 2 - 1];
    samples.push(1);
    let summary = wav_summary(24, 2, &samples);
    assert_depth(&summary, 24, 24, BitDepthMethod::Stored);
    assert_eq!(verdict(&summary, 24).summary, "Clean");
    let one_bit = wav_summary(24, 2, &[0, -(1 << 23), 0, 0]);
    assert_depth(&one_bit, 1, 1, BitDepthMethod::Stored);
    assert!(verdict(&one_bit, 24).upscaling);
}

#[test]
fn saved_precision_evidence_round_trips_and_older_reports_still_load() {
    let directory = tempfile::tempdir().expect("fixture directory");
    let path = directory.path().join("export.wav");
    write_wav(&path, 24, 1, &export_24(true));
    let selection = flaccompagnon_core::AnalysisSelection::from_names(["bit-depth"]).unwrap();
    let report = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(report.error.is_none(), "{:?}", report.error);
    assert_eq!(report.real_bit_depth, Some(16));
    assert_eq!(
        report.bit_depth_evidence.expect("evidence").method,
        BitDepthMethod::NarrowGrid
    );
    let mut json = serde_json::to_value(&report).expect("serialize current report");
    let current: FileAnalysis = serde_json::from_value(json.clone()).expect("load current report");
    assert_eq!(current.bit_depth_evidence, report.bit_depth_evidence);
    json.as_object_mut()
        .expect("report object")
        .remove("bit_depth_evidence");
    let old: FileAnalysis = serde_json::from_value(json).expect("load old report without evidence");
    assert_eq!(old.bit_depth_evidence, None);
    assert_eq!(old.real_bit_depth, report.real_bit_depth);
}
