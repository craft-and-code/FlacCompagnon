//! Shared filename comparison for exports to different filesystems.

use std::ffi::{OsStr, OsString};

use icu_normalizer::ComposingNormalizerBorrowed;

/// Key for detecting aliases due to case or equivalent Unicode spellings.
/// Names without a Unicode representation retain their original bytes.
pub fn portable_file_name_key(name: &OsStr) -> OsString {
    let Some(name) = name.to_str() else {
        return name.to_os_string();
    };
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(&name.to_lowercase())
        .into_owned()
        .into()
}
