//! X Lossless Decoder (XLD) logs, read into the same evidence model as EAC logs
//! so `verify` compares current files without knowing which ripper wrote them.
//! XLD's plain "CRC32 hash" covers every sample, zeros included, which is EAC's
//! CRC with null samples; the "(skip zero)" variant is left aside.
use super::*;
use std::collections::BTreeMap;

pub(super) const HEADERS: [&str; 2] = [
    "X Lossless Decoder version ",
    "XLD extraction logfile from ",
];
fn header(line: &str) -> bool {
    line.starts_with(HEADERS[0])
}

/// Statistics that mean data may be wrong. Retries and jitter XLD reports as
/// "maybe fixed" are kept out: they are corrections, not failures.
const FAULTS: [&str; 7] = [
    "read error",
    "skipped (treated as error)",
    "damaged sector count",
    "inconsistency in error sectors",
    "dropped bytes error",
    "duplicated bytes error",
    "file write error",
];

fn value(line: &str) -> Option<&str> {
    line.split_once(':').map(|(_, v)| v.trim())
}
fn crc(line: &str) -> Option<String> {
    value(line)
        .filter(|s| s.len() == 8 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_ascii_uppercase)
}
fn fault(lower: &str) -> bool {
    FAULTS.iter().any(|f| lower.starts_with(f))
        && value(lower)
            .and_then(|v| v.parse::<u64>().ok())
            .is_some_and(|n| n > 0)
}
fn track_number(line: &str) -> Option<u32> {
    let rest = line.strip_prefix("Track ")?;
    rest.bytes()
        .all(|b| b.is_ascii_digit())
        .then(|| rest.parse().ok())
        .flatten()
}
fn toc_row(line: &str) -> Option<TocTrack> {
    let cols: Vec<_> = line.split('|').map(str::trim).collect();
    if cols.len() != 5 {
        return None;
    }
    let row = TocTrack {
        number: cols[0].parse().ok()?,
        start_sector: cols[3].parse().ok()?,
        end_sector: cols[4].parse().ok()?,
    };
    row.frames().map(|_| row)
}
fn finish(track: &mut Option<Track>, session: &mut Session) {
    if let Some(mut t) = track.take() {
        t.copy_ok = t.copy_crc.is_some();
        t.test_copy = match (&t.test_crc, &t.copy_crc) {
            (Some(a), Some(b)) if a == b => Status::Match,
            (Some(_), Some(_)) => Status::Mismatch,
            _ => Status::Unknown,
        };
        session.tracks.push(t);
    }
}

/// Parse decoded text already known to hold an XLD header.
pub(super) fn parse(text: String, encoding: String) -> Result<Option<Log>, String> {
    let mut sessions = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let line = line.trim();
        if !header(line) {
            continue;
        }
        if sessions.len() >= 16 {
            return Err("too many XLD sessions".into());
        }
        let mut s = Session {
            version: line.into(),
            supported_language: false,
            complete: false,
            extraction: Status::Unknown,
            include_null_samples: Some(true),
            range: false,
            settings: vec![],
            tracks: vec![],
            toc: vec![],
            databases: vec![],
            log_checksum: Status::Unknown,
            checksum_value: None,
            warnings: vec![],
        };
        let mut track: Option<Track> = None;
        let mut toc = BTreeMap::<u32, TocTrack>::new();
        let mut conflicting_toc = false;
        let mut all_tracks = false;
        let mut ended = false;
        while let Some(next) = lines.peek() {
            if header(next.trim()) {
                break;
            }
            let Some(raw) = lines.next() else {
                break;
            };
            let l = raw.trim();
            if l.len() > 8192 {
                return Err("XLD line exceeds 8192 bytes".into());
            }
            if l == "-----BEGIN XLD SIGNATURE-----" && s.log_checksum == Status::Unknown {
                s.log_checksum = Status::Unsupported;
                s.warnings.push(
                    "XLD log signature is present but has not been independently validated".into(),
                );
            }
            if ended {
                continue;
            }
            if l == "End of status report" {
                ended = true;
                continue;
            }
            let lower = l.to_lowercase();
            if let Some(row) = toc_row(l) {
                if toc.get(&row.number).is_some_and(|held| held != &row) {
                    conflicting_toc = true;
                }
                toc.insert(row.number, row);
                continue;
            }
            if l == "All Tracks" {
                finish(&mut track, &mut s);
                all_tracks = true;
                continue;
            }
            if let Some(number) = track_number(l) {
                if number == 0 || number > 999 || s.tracks.len() >= 999 {
                    return Err("invalid XLD track count".into());
                }
                finish(&mut track, &mut s);
                s.supported_language = true;
                all_tracks = false;
                track = Some(Track {
                    number,
                    filename: None,
                    test_crc: None,
                    copy_crc: None,
                    test_copy: Status::Unknown,
                    copy_ok: false,
                    frames: None,
                    problems: vec![],
                    accurate_rip: vec![],
                });
                continue;
            }
            // A filename in the aggregate block identifies a single disc image.
            if all_tracks && l.starts_with("Filename") {
                s.range |= value(l).is_some_and(|path| !path.is_empty());
            }
            if track.is_none() && l.contains(':') {
                s.settings.push(l.into());
            }
            if lower.contains("accuraterip") || lower.contains("ctdb") {
                s.databases.push(l.into());
            }
            if l == "No errors occurred" && s.extraction != Status::Error {
                s.extraction = Status::Match;
            }
            let problem = fault(&lower) || l == "Some inconsistencies found";
            if problem {
                s.warnings.push(l.into());
                s.extraction = Status::Error;
            }
            if let Some(t) = &mut track {
                if l.starts_with("Filename") {
                    t.filename = value(l).map(str::to_owned);
                } else if l.starts_with("CRC32 hash (test run)") {
                    t.test_crc = crc(l);
                } else if l.starts_with("CRC32 hash") && !l.starts_with("CRC32 hash (") {
                    t.copy_crc = crc(l);
                }
                if l.starts_with("->") {
                    t.accurate_rip.push(l.into());
                }
                if problem {
                    t.problems.push(l.into());
                }
            }
        }
        finish(&mut track, &mut s);
        let unique: std::collections::BTreeSet<_> = s.tracks.iter().map(|t| t.number).collect();
        s.complete = ended
            && !s.tracks.is_empty()
            && unique.len() == s.tracks.len()
            && s.tracks.iter().all(|t| t.copy_ok);
        if !s.complete {
            s.warnings
                .push("Incomplete or unsupported extraction session".into());
            if s.extraction == Status::Match {
                s.extraction = Status::Unknown;
            }
        }
        if s.tracks.iter().any(|t| t.test_copy == Status::Mismatch) {
            s.extraction = Status::Error;
        }
        if conflicting_toc {
            s.warnings
                .push("Conflicting CD table of contents; independent lookup unavailable".into());
        } else {
            for track in &mut s.tracks {
                track.frames = toc.get(&track.number).and_then(TocTrack::frames);
            }
            s.toc = toc.into_values().collect();
        }
        sessions.push(s);
    }
    Ok(Some(Log {
        version: 1,
        ripper: Ripper::Xld,
        encoding,
        text,
        sessions,
    }))
}

#[cfg(test)]
#[path = "../../tests/unit/xld.rs"]
mod tests;
