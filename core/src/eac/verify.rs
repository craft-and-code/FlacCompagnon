//! Exact CD PCM comparison and file fingerprints, never a path resolved from log text.
use super::*;
use std::path::{Path, PathBuf};

/// A current file explicitly admitted by the host, independent of playback exclusions.
#[derive(Clone, Debug)]
pub struct Candidate {
    /// An opaque host identity, returned unchanged.
    pub id: String,
    /// Host-admitted local audio, never a filename taken from a log.
    pub path: PathBuf,
    /// A virtual image child must not certify the entire physical image as one track.
    pub virtual_track: bool,
    /// Earlier explicit file observation, retained as a baseline, not a rip certificate.
    pub baseline: Option<crate::hash::FileDigest>,
}
/// One completed or non-comparable current-file observation.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FileCheck {
    /// Session index in the parsed log.
    pub session: usize,
    /// Original log track number.
    pub track: u32,
    /// Exact host identity when matching was unambiguous.
    pub id: Option<String>,
    /// Comparison of original CD PCM against the logged copy CRC.
    pub audio_crc: Status,
    /// Computed original-PCM CRC, when comparable.
    pub actual_crc: Option<String>,
    /// Current whole-file bytes, including tags; absent after an interrupted check.
    pub file_digest: Option<crate::hash::FileDigest>,
    /// Comparison against an earlier MD5/SHA-256 baseline; unknown on the first observation.
    pub baseline: Status,
    /// Original file baseline retained across later observations, including mismatches.
    pub reference_digest: Option<crate::hash::FileDigest>,
    /// Finalized FLAC STREAMINFO MD5 status, distinct from EAC and whole-file hashes.
    pub flac_md5: Option<String>,
    /// Explicit reason when not comparable or failed.
    pub reason: Option<String>,
}
fn stem(name: &str) -> String {
    let base = name.rsplit(['\\', '/']).next().unwrap_or(name);
    Path::new(base)
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or(base)
        .to_lowercase()
}
struct CdCrc {
    hash: crc32fast::Hasher,
    include_null: bool,
}
impl CdCrc {
    fn new(include_null: bool) -> Self {
        Self {
            hash: crc32fast::Hasher::new(),
            include_null,
        }
    }
    fn push(&mut self, sample: i32) -> Result<(), crate::AnalysisError> {
        let sample = i16::try_from(sample)
            .map_err(|_| crate::AnalysisError::Decode("non-CD PCM sample".into()))?;
        if self.include_null || sample != 0 {
            self.hash.update(&sample.to_le_bytes());
        }
        Ok(())
    }
    fn finish(self) -> String {
        format!("{:08X}", self.hash.finalize())
    }
}
type AudioResult = Result<(String, u64, Option<String>), (Status, String)>;
fn failure(error: crate::AnalysisError) -> (Status, String) {
    let status = if matches!(error, crate::AnalysisError::Unsupported(_)) {
        Status::Unsupported
    } else {
        Status::Error
    };
    (status, error.to_string())
}
fn integer_failure(error: aede_audio::integer::Error) -> (Status, String) {
    let status = if matches!(
        error,
        aede_audio::integer::Error::UnsupportedIntegerSource(_)
    ) {
        Status::Unsupported
    } else {
        Status::Error
    };
    (status, error.to_string())
}
fn audio(path: &Path, include_null: bool, cancelled: &dyn Fn() -> bool) -> AudioResult {
    let mut crc = CdCrc::new(include_null);
    if crate::decode::detect_container(path) == Some("FLAC") {
        let (_, frames, md5) = crate::decode::flac::visit_flac_integer(
            path,
            &mut |samples, info| {
                if info.sample_rate != 44100 || info.channels != 2 || info.bits != Some(16) {
                    return Err(crate::AnalysisError::Unsupported(
                        "CRC comparison requires original CD PCM".into(),
                    ));
                }
                for &sample in samples {
                    crc.push(sample)?;
                }
                Ok(())
            },
            cancelled,
        )
        .map_err(failure)?;
        return Ok((
            crc.finish(),
            frames,
            Some(match md5 {
                crate::FlacMd5Status::Match => "Verified".into(),
                other => format!("{other:?}"),
            }),
        ));
    }
    if crate::decode::detect_container(path) == Some("WAV") {
        let mut source =
            aede_audio::integer::IntegerFileDecoder::open(path).map_err(integer_failure)?;
        let format = source.format();
        if format.sample_rate() != 44100 || format.channels() != 2 || format.bits_per_sample() != 16
        {
            return Err((
                Status::Unsupported,
                "CRC comparison requires original lossless 44.1 kHz / 16-bit stereo PCM".into(),
            ));
        }
        let mut buffer = vec![0; 8192];
        let mut frames = 0_u64;
        loop {
            if cancelled() {
                return Err((Status::Unknown, "cancelled".into()));
            }
            let count = source.read_frames(&mut buffer).map_err(integer_failure)?;
            if count == 0 {
                break;
            }
            frames += count as u64;
            for &sample in &buffer[..count * 2] {
                crc.push(sample).map_err(failure)?;
            }
        }
        return Ok((crc.finish(), frames, None));
    }
    let info = crate::decode::probe_info(path).map_err(failure)?;
    if !crate::decode::probe::lossless_cd_source(path).map_err(failure)?
        || info.sample_rate != 44100
        || info.channels != 2
        || info.bits != Some(16)
    {
        return Err((
            Status::Unsupported,
            "CRC comparison requires original lossless 44.1 kHz / 16-bit stereo PCM".into(),
        ));
    }
    let (_, frames) = crate::decode::visit_pcm(
        path,
        &mut |samples| {
            for &sample in samples {
                let integer = sample * 32768.0;
                if !integer.is_finite() || integer.fract() != 0.0 {
                    return Err(crate::AnalysisError::Decode("non-CD PCM sample".into()));
                }
                crc.push(integer as i32)?;
            }
            Ok(())
        },
        cancelled,
    )
    .map_err(failure)?;
    Ok((crc.finish(), frames, None))
}
/// Check every logged track against unique admitted filenames (extension-independent).
/// Ambiguities, unknown CRC settings, ranges and virtual tracks never silently select a file.
/// Cancellation aborts the operation; callers must not publish an incomplete report as current.
pub fn verify(
    log: &Log,
    candidates: &[Candidate],
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Vec<FileCheck>, String> {
    let total = log.sessions.iter().map(|s| s.tracks.len()).sum();
    let mut result = Vec::new();
    progress(0, total);
    for (session, s) in log.sessions.iter().enumerate() {
        for t in &s.tracks {
            if cancelled() {
                return Err("cancelled".into());
            }
            let mut check = FileCheck {
                session,
                track: t.number,
                id: None,
                audio_crc: Status::Unsupported,
                actual_crc: None,
                file_digest: None,
                baseline: Status::Unknown,
                reference_digest: None,
                flac_md5: None,
                reason: None,
            };
            let mut matches: Vec<_> = candidates
                .iter()
                .filter(|c| {
                    t.filename
                        .as_ref()
                        .is_some_and(|n| stem(n) == stem(&c.path.to_string_lossy()))
                })
                .collect();
            if matches.len() > 1 {
                let parent = t
                    .filename
                    .as_ref()
                    .and_then(|name| name.rsplit(['\\', '/']).nth(1));
                if let Some(parent) = parent {
                    matches.retain(|c| {
                        c.path
                            .parent()
                            .and_then(|p| p.file_name())
                            .and_then(|p| p.to_str())
                            .is_some_and(|p| p.eq_ignore_ascii_case(parent))
                    });
                }
            }
            if matches.len() != 1 {
                check.reason = Some(
                    "Missing or ambiguous current file; no path from the log was opened".into(),
                );
            } else {
                let c = matches[0];
                check.id = Some(c.id.clone());
                let before = std::fs::symlink_metadata(&c.path).map_err(|e| e.to_string())?;
                let digest = crate::hash::file_digest_cancellable(&c.path, cancelled)
                    .map_err(|e| e.to_string())?;
                if let Some(old) = &c.baseline {
                    check.baseline = if old.md5 == digest.md5 && old.sha256 == digest.sha256 {
                        Status::Match
                    } else {
                        Status::Mismatch
                    };
                }
                check.reference_digest = Some(c.baseline.clone().unwrap_or_else(|| digest.clone()));
                check.file_digest = Some(digest);
                if c.virtual_track
                    || s.range
                    || s.include_null_samples.is_none()
                    || t.copy_crc.is_none()
                    || !s.complete
                {
                    check.reason =
                        Some("Incomplete log, image selection or unknown EAC CRC settings".into());
                } else {
                    match audio(&c.path, s.include_null_samples == Some(true), cancelled) {
                        Ok((actual, frames, flac_md5)) => {
                            check.flac_md5 = flac_md5;
                            check.audio_crc = if t.copy_crc.as_ref() == Some(&actual)
                                && t.frames.is_none_or(|n| n == frames)
                            {
                                Status::Match
                            } else {
                                Status::Mismatch
                            };
                            check.actual_crc = Some(actual);
                        }
                        Err((status, reason)) => {
                            check.audio_crc = status;
                            check.reason = Some(reason);
                        }
                    }
                }
                let after = std::fs::symlink_metadata(&c.path).map_err(|e| e.to_string())?;
                if !crate::hash::same_source(&before, &after) {
                    return Err("source changed during verification".into());
                }
            }
            result.push(check);
            progress(result.len(), total);
        }
    }
    if cancelled() {
        return Err("cancelled".into());
    }
    Ok(result)
}
