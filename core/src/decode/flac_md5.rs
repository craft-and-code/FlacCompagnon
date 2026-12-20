//! FLAC MD5 signature status.
//!
//! Every FLAC STREAMINFO block stores an MD5 hash of the *unencoded* audio.
//! FlacCompagnon recomputes it during the single decode pass (see
//! [`crate::decode::decode_and_analyze_flac`]) over the exact original integer
//! samples — interleaved, each as `ceil(bits/8)` little-endian two's-complement
//! bytes, the layout the FLAC reference encoder uses — so a `Match` here is
//! equivalent to a successful `flac -t`.

use serde::{Deserialize, Serialize};

/// Result of inspecting a FLAC file's MD5 signature.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", content = "detail")]
pub enum FlacMd5Status {
    /// STREAMINFO stored an all-zero MD5: the encoder never wrote a signature.
    NoSignature,
    /// Signature present; not verified (verification disabled in options).
    Present,
    /// Signature present and the decoded audio matches it. File is intact.
    Match,
    /// Signature present but the decoded audio does NOT match: corruption or
    /// a non-conforming encoder.
    Mismatch,
    /// The file could not be read/decoded to check.
    Error(String),
}

impl FlacMd5Status {
    /// Short, log-friendly label.
    pub fn label(&self) -> String {
        match self {
            FlacMd5Status::NoSignature => "No MD5 signature".to_string(),
            FlacMd5Status::Present => "MD5 present (unverified)".to_string(),
            FlacMd5Status::Match => "MD5 OK".to_string(),
            FlacMd5Status::Mismatch => "MD5 MISMATCH".to_string(),
            FlacMd5Status::Error(e) => format!("MD5 check error: {e}"),
        }
    }
}

/// Compute the MD5 a FLAC encoder would store for this file's audio, over the
/// same exact integer samples and byte layout the verifier hashes (see the
/// module docs). Goes through the shared validating FLAC decoder, so a file
/// with missing, repeated or truncated frames is refused instead of signed.
///
/// Used to *add* a signature to a file whose encoder left it out; the caller
/// still verifies the written result with [`super::verify_flac_md5`].
pub fn compute_flac_md5(
    path: &std::path::Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<[u8; 16], crate::AnalysisError> {
    use md5::{Digest, Md5};
    let mut hasher = Md5::new();
    let mut bytes = Vec::new();
    let mut sink = |samples: &[i32], info: &super::BasicInfo| {
        let width = info.bits.unwrap_or(16).div_ceil(8) as usize;
        bytes.clear();
        bytes.reserve(samples.len() * width);
        for sample in samples {
            bytes.extend_from_slice(&sample.to_le_bytes()[..width]);
        }
        hasher.update(&bytes);
        Ok(())
    };
    super::flac::visit_flac_integer(path, &mut sink, cancelled)?;
    Ok(hasher.finalize().into())
}
