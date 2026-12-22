//! Read-only rip-log evidence (EAC and XLD) and explicit checks of current library audio.
//! Historical extraction declarations never certify the present file or the log's author.
mod parse;
mod verify;
mod xld;
pub use parse::{parse, recognizes};
use serde::{Deserialize, Serialize};
pub use verify::{verify, Candidate, FileCheck};

/// Maximum accepted original log size.
pub const MAX_LOG_BYTES: usize = 1024 * 1024;
/// Independent evidence, with no invented positive result for missing data.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// A complete comparison agrees.
    Match,
    /// A complete comparison disagrees.
    Mismatch,
    /// No reference or result was supplied.
    Unknown,
    /// The observed scope cannot be compared safely.
    Unsupported,
    /// Work failed or the extraction explicitly reported errors.
    Error,
}
/// A track block in the original log; filenames are labels, never paths to open.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Track {
    /// Original EAC track number.
    pub number: u32,
    /// Historical output filename.
    pub filename: Option<String>,
    /// Test-pass CRC, when present.
    pub test_crc: Option<String>,
    /// Copy-pass CRC, when present.
    pub copy_crc: Option<String>,
    /// Agreement of the two historical reads.
    pub test_copy: Status,
    /// Explicit completion of this track's copy pass.
    pub copy_ok: bool,
    /// PCM frames declared by the CD TOC (588 per sector).
    pub frames: Option<u64>,
    /// Read, sync, suspicious-position or abort observations, retained verbatim.
    pub problems: Vec<String>,
    /// Historical AccurateRip declarations, not fresh online checks.
    pub accurate_rip: Vec<String>,
}
/// Exact original CD sector boundaries retained for independent rip-database lookup.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TocTrack {
    /// Original audio track number.
    pub number: u32,
    /// First sector, relative to the start of CD audio.
    pub start_sector: u64,
    /// Inclusive last sector.
    pub end_sector: u64,
}
impl TocTrack {
    /// Source PCM frames described by this complete sector interval.
    pub fn frames(&self) -> Option<u64> {
        self.end_sector
            .checked_sub(self.start_sector)?
            .checked_add(1)?
            .checked_mul(588)
    }
}
/// One extraction session; concatenated sessions remain separate.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Session {
    /// Original ripper version header.
    pub version: String,
    /// Whether the parser recognized the session's track grammar.
    pub supported_language: bool,
    /// Explicit end marker and complete track blocks.
    pub complete: bool,
    /// Explicit overall extraction result, independent of database claims.
    pub extraction: Status,
    /// Whether zero-valued 16-bit samples were included in the recorded PCM CRC.
    pub include_null_samples: Option<bool>,
    /// A whole-image/range extraction cannot be matched to track files.
    pub range: bool,
    /// Logged read/offset/gap settings for inspection.
    pub settings: Vec<String>,
    /// Ordered track blocks.
    pub tracks: Vec<Track>,
    /// Complete original TOC, including tracks not extracted in this session. Legacy reports may omit it.
    #[serde(default)]
    pub toc: Vec<TocTrack>,
    /// Historical AccurateRip and CTDB lines, never online verification.
    pub databases: Vec<String>,
    /// The optional EAC log checksum is present, NOT independently validated.
    pub log_checksum: Status,
    /// Unverified checksum text, if present.
    pub checksum_value: Option<String>,
    /// Session-level faults and parser limitations.
    pub warnings: Vec<String>,
}
/// The program that wrote a log.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ripper {
    /// Exact Audio Copy.
    #[default]
    Eac,
    /// X Lossless Decoder.
    Xld,
}
/// Bounded parsed evidence retaining the complete decoded original text.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Log {
    /// Schema/parser revision for invalidating derived results.
    pub version: u32,
    /// Which ripper's grammar was read. Reports from before XLD support omit it.
    #[serde(default)]
    pub ripper: Ripper,
    /// Detected text representation.
    pub encoding: String,
    /// Original decoded text for manual inspection.
    pub text: String,
    /// Extraction sessions in source order.
    pub sessions: Vec<Session>,
}

#[cfg(test)]
#[path = "../../tests/unit/eac.rs"]
mod tests;
