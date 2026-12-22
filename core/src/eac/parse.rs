//! Conservative English/French EAC track logs, including legacy ANSI and Unicode exports.
//! A log with no EAC header but an XLD one is handed to `xld`.
//! This single bounded line-state machine keeps error precedence, session boundaries
//! and track finalization together; splitting its transitions would hide incomplete evidence.
use super::*;
use std::collections::BTreeMap;

fn text(bytes: &[u8]) -> Result<(String, String), String> {
    if bytes.len() > MAX_LOG_BYTES {
        return Err("EAC log exceeds 1 MiB".into());
    }
    if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        if !bytes.len().is_multiple_of(2) {
            return Err("truncated UTF-16 log".into());
        }
        let little = bytes.starts_with(&[0xff, 0xfe]);
        let units: Vec<_> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|v| {
                if little {
                    u16::from_le_bytes([v[0], v[1]])
                } else {
                    u16::from_be_bytes([v[0], v[1]])
                }
            })
            .collect();
        return String::from_utf16(&units)
            .map(|s| (s, if little { "utf-16le" } else { "utf-16be" }.into()))
            .map_err(|_| "invalid UTF-16 log".into());
    }
    let bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    if bytes.contains(&0) {
        return Err("binary log is not supported".into());
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return Ok((s.into(), "utf-8".into()));
    }
    const CP: [char; 32] = [
        '€', '�', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '�', 'Ž', '�', '�', '‘',
        '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '�', 'ž', 'Ÿ',
    ];
    let decoded: String = bytes
        .iter()
        .map(|&b| {
            if (0x80..=0x9f).contains(&b) {
                CP[usize::from(b - 0x80)]
            } else {
                char::from(b)
            }
        })
        .collect();
    if decoded.contains('�') {
        return Err("unrecognized legacy log encoding".into());
    }
    Ok((decoded, "windows-1252".into()))
}
const HEADERS: [&str; 2] = ["Exact Audio Copy ", "EAC extraction logfile "];
fn header(line: &str) -> bool {
    HEADERS.iter().any(|h| line.starts_with(h))
}

/// Recognize a possible EAC or XLD header in a bounded prefix before reading a large unrelated log.
/// This is discovery only; `parse` still validates the complete original encoding and structure.
pub fn recognizes(prefix: &[u8]) -> bool {
    HEADERS.iter().chain(&super::xld::HEADERS).any(|h| {
        let le: Vec<_> = h.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let be: Vec<_> = h.encode_utf16().flat_map(u16::to_be_bytes).collect();
        prefix.windows(h.len()).any(|v| v == h.as_bytes())
            || prefix.windows(le.len()).any(|v| v == le)
            || prefix.windows(be.len()).any(|v| v == be)
    })
}
fn crc(line: &str) -> Option<String> {
    line.split_whitespace()
        .last()
        .filter(|s| s.len() == 8 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .map(str::to_ascii_uppercase)
}
fn new_track(number: u32, frames: Option<u64>) -> Track {
    Track {
        number,
        filename: None,
        test_crc: None,
        copy_crc: None,
        test_copy: Status::Unknown,
        copy_ok: false,
        frames,
        problems: vec![],
        accurate_rip: vec![],
    }
}
fn finish(track: &mut Option<Track>, session: &mut Session) {
    if let Some(mut t) = track.take() {
        t.test_copy = match (&t.test_crc, &t.copy_crc) {
            (Some(a), Some(b)) if a == b => Status::Match,
            (Some(_), Some(_)) => Status::Mismatch,
            _ => Status::Unknown,
        };
        session.tracks.push(t);
    }
}
/// Parse a recognized EAC or XLD log; unrelated logs are `Ok(None)`, malformed text is an error.
/// No checksum, database or extraction claim is upgraded into authenticated evidence.
pub fn parse(bytes: &[u8]) -> Result<Option<Log>, String> {
    let (text, encoding) = text(bytes)?;
    if !text.lines().any(|l| header(l.trim())) {
        if text
            .lines()
            .any(|l| l.trim().starts_with(super::xld::HEADERS[0]))
        {
            return super::xld::parse(text, encoding);
        }
        return Ok(None);
    }
    let modern = text
        .lines()
        .any(|l| l.trim().starts_with("Exact Audio Copy "));
    let header = |line: &str| {
        if modern {
            line.starts_with("Exact Audio Copy ")
        } else {
            header(line)
        }
    };
    let mut sessions = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        let line = line.trim();
        if !header(line) {
            continue;
        }
        if sessions.len() >= 16 {
            return Err("too many EAC sessions".into());
        }
        let mut s = Session {
            version: line.into(),
            supported_language: false,
            complete: false,
            extraction: Status::Unknown,
            include_null_samples: None,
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
        let mut ended = false;
        while let Some(next) = lines.peek() {
            if header(next.trim()) {
                break;
            }
            let Some(raw) = lines.next() else {
                break;
            };
            let l = raw.trim();
            let lower = l.to_lowercase();
            if l.len() > 8192 {
                return Err("EAC line exceeds 8192 bytes".into());
            }
            if l.contains('|') {
                let cols: Vec<_> = l.split('|').map(str::trim).collect();
                if cols.len() == 5 {
                    if let (Ok(n), Ok(start), Ok(end)) = (
                        cols[0].parse::<u32>(),
                        cols[3].parse::<u64>(),
                        cols[4].parse::<u64>(),
                    ) {
                        if end
                            .checked_sub(start)
                            .and_then(|v| v.checked_add(1))
                            .and_then(|v| v.checked_mul(588))
                            .is_some()
                        {
                            let row = TocTrack {
                                number: n,
                                start_sector: start,
                                end_sector: end,
                            };
                            if toc.get(&n).is_some_and(|held| held != &row) {
                                conflicting_toc = true;
                            }
                            toc.insert(n, row);
                        }
                    }
                }
            }
            let number = l
                .strip_prefix("Track ")
                .or_else(|| l.strip_prefix("Piste "))
                .and_then(|n| n.trim().parse::<u32>().ok());
            if let Some(number) = number {
                if number == 0 || number > 999 || s.tracks.len() >= 999 {
                    return Err("invalid EAC track count".into());
                }
                finish(&mut track, &mut s);
                s.supported_language = true;
                track = Some(new_track(
                    number,
                    toc.get(&number).and_then(TocTrack::frames),
                ));
                continue;
            }
            if lower.starts_with("selected range") || lower.starts_with("gamme sélectionnée") {
                s.range = true;
                finish(&mut track, &mut s);
                track = Some(new_track(0, None));
                s.supported_language = true;
            }
            if lower.starts_with("null samples used in crc calculations")
                || lower.starts_with("echantillons nuls utilisés")
                || lower.starts_with("échantillons nuls utilisés")
            {
                s.include_null_samples =
                    l.rsplit(':')
                        .next()
                        .and_then(|v| match v.trim().to_lowercase().as_str() {
                            "yes" | "oui" => Some(true),
                            "no" | "non" => Some(false),
                            _ => None,
                        });
            }
            if l.contains(':') && track.is_none() && !l.contains('|') {
                s.settings.push(l.into());
            }
            if lower.contains("accuraterip") || lower.contains("ctdb") || lower.contains("cuedb") {
                s.databases.push(l.into());
            }
            if l == "End of status report"
                || lower == "fin du rapport d'état"
                || lower == "fin du rapport"
            {
                ended = true;
            }
            if (l == "No errors occurred"
                || lower == "aucune erreur n'est survenue"
                || lower == "aucune erreur survenue")
                && s.extraction != Status::Error
            {
                s.extraction = Status::Match;
            }
            let problem = [
                "read error",
                "sync error",
                "timing problem",
                "suspicious position",
                "copy aborted",
                "there were errors",
                "erreur de lecture",
                "erreur de synchronisation",
                "position suspecte",
                "copie annulée",
                "des erreurs se sont produites",
            ]
            .iter()
            .any(|v| lower.contains(v));
            if problem {
                s.warnings.push(l.into());
                s.extraction = Status::Error;
            }
            if lower.contains("log checksum")
                || lower.contains("checksum du log")
                || lower.contains("somme de contrôle du journal")
            {
                s.checksum_value = l
                    .split_whitespace()
                    .find(|v| v.len() == 64 && v.bytes().all(|b| b.is_ascii_hexdigit()))
                    .map(str::to_owned);
                s.log_checksum = Status::Unsupported;
                s.warnings.push(
                    "EAC log checksum is present but has not been independently validated".into(),
                );
            }
            if let Some(t) = &mut track {
                if let Some(name) = l
                    .strip_prefix("Filename ")
                    .or_else(|| l.strip_prefix("Nom fichier "))
                    .or_else(|| l.strip_prefix("Nom du fichier "))
                {
                    t.filename = Some(name.trim().into());
                }
                if l.starts_with("Test CRC ") || l.starts_with("CRC test ") {
                    t.test_crc = crc(l);
                }
                if l.starts_with("Copy CRC ") || l.starts_with("CRC copie ") {
                    t.copy_crc = crc(l);
                }
                if l == "Copy OK" || l == "Copie OK" {
                    t.copy_ok = true;
                }
                if lower.contains("accurately ripped")
                    || lower.contains("cannot be verified")
                    || lower.contains("not present in accuraterip")
                    || lower.contains("extrait avec exactitude")
                {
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
            && s.tracks.iter().all(|t| t.copy_ok && t.copy_crc.is_some());
        if !s.complete {
            s.warnings
                .push("Incomplete or unsupported extraction session".into());
        }
        if !s.complete && s.extraction == Status::Match {
            s.extraction = Status::Unknown;
        }
        if s.tracks.iter().any(|t| t.test_copy == Status::Mismatch) {
            s.extraction = Status::Error;
        }
        if conflicting_toc {
            s.warnings
                .push("Conflicting CD table of contents; independent lookup unavailable".into());
        } else {
            s.toc = toc.into_values().collect();
        }
        sessions.push(s);
    }
    Ok(Some(Log {
        version: 1,
        ripper: Ripper::Eac,
        encoding,
        text,
        sessions,
    }))
}
