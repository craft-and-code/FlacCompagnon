//! Measuring, wrapping and shortening text before it is placed.

use flaccompagnon_core::spectrogram::NOTO_SANS;
use icu_normalizer::ComposingNormalizerBorrowed;
use skrifa::instance::{Location, Size};
use skrifa::{FontRef, GlyphId, MetadataProvider};
use std::cell::RefCell;
use std::collections::HashMap;

/// The weights the report uses, all from one variable font.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Weight {
    Regular,
    Semibold,
    Bold,
}

impl Weight {
    pub(super) const ALL: [Self; 3] = [Self::Regular, Self::Semibold, Self::Bold];

    /// Position on the font's `wght` axis.
    pub(super) fn axis(self) -> f32 {
        match self {
            Self::Regular => 400.0,
            Self::Semibold => 620.0,
            Self::Bold => 750.0,
        }
    }
}

/// One glyph: its id, its byte range in the text and its width in em.
pub(super) struct PlacedGlyph {
    pub id: u32,
    pub range: std::ops::Range<usize>,
    pub advance: f32,
}

/// The font at each weight, used for measuring and for drawing alike so a
/// measured width is always the drawn width.
pub(super) struct Fonts([Measured; 3]);

/// A face with the glyph and width of every character looked up so far.
struct Measured {
    font: FontRef<'static>,
    location: Location,
    known: RefCell<HashMap<char, (u32, f32)>>,
}

impl Measured {
    fn glyph(&self, character: char) -> (u32, f32) {
        let mut known = self.known.borrow_mut();
        *known.entry(character).or_insert_with(|| {
            let id = self
                .font
                .charmap()
                .map(character)
                .unwrap_or(GlyphId::NOTDEF);
            // Measured at one em, so a width only needs multiplying by a size.
            let metrics = self.font.glyph_metrics(Size::new(1.0), &self.location);
            (id.to_u32(), metrics.advance_width(id).unwrap_or(0.0))
        })
    }
}

impl Fonts {
    pub(super) fn new() -> Result<Self, String> {
        let font = FontRef::new(NOTO_SANS).map_err(|error| error.to_string())?;
        let face = |weight: Weight| Measured {
            font: font.clone(),
            location: font.axes().location([("wght", weight.axis())]),
            known: RefCell::default(),
        };
        let [regular, semibold, bold] = Weight::ALL;
        Ok(Self([face(regular), face(semibold), face(bold)]))
    }

    fn face(&self, weight: Weight) -> &Measured {
        let [regular, semibold, bold] = &self.0;
        match weight {
            Weight::Regular => regular,
            Weight::Semibold => semibold,
            Weight::Bold => bold,
        }
    }

    pub(super) fn glyphs(&self, weight: Weight, text: &str) -> Vec<PlacedGlyph> {
        let face = self.face(weight);
        text.char_indices()
            .map(|(start, character)| {
                let (id, advance) = face.glyph(character);
                PlacedGlyph {
                    id,
                    range: start..start + character.len_utf8(),
                    advance,
                }
            })
            .collect()
    }

    pub(super) fn width(&self, weight: Weight, size: f32, text: &str) -> f32 {
        let face = self.face(weight);
        text.chars().map(|c| face.glyph(c).1).sum::<f32>() * size
    }

    /// Fit one line, cutting the middle so a file name keeps its extension.
    pub(super) fn shorten(&self, weight: Weight, size: f32, text: &str, max: f32) -> String {
        self.fit(text, |candidate| self.width(weight, size, candidate) <= max)
    }

    /// Break into lines no wider than `max`; a longer word breaks anywhere.
    pub(super) fn wrap(&self, weight: Weight, size: f32, text: &str, max: f32) -> Vec<String> {
        let fits = |line: &str| self.width(weight, size, line) <= max;
        let mut lines = Vec::new();
        let mut line = String::new();
        for word in text.split_whitespace() {
            let joined = if line.is_empty() {
                word.to_string()
            } else {
                format!("{line} {word}")
            };
            if fits(&joined) {
                line = joined;
                continue;
            }
            if !line.is_empty() {
                lines.push(std::mem::take(&mut line));
            }
            for character in word.chars() {
                line.push(character);
                if !fits(&line) && line.chars().count() > 1 {
                    line.pop();
                    lines.push(std::mem::replace(&mut line, character.to_string()));
                }
            }
        }
        if !line.is_empty() {
            lines.push(line);
        }
        lines
    }

    /// Wrap into at most `count` lines, cutting the middle of what is too long.
    pub(super) fn wrap_within(
        &self,
        weight: Weight,
        size: f32,
        text: &str,
        max: f32,
        count: usize,
    ) -> Vec<String> {
        let short = self.fit(text, |candidate| {
            self.wrap(weight, size, candidate, max).len() <= count
        });
        self.wrap(weight, size, &short, max)
    }

    /// The longest version of `text` that `fits`, with its middle cut out.
    fn fit(&self, text: &str, fits: impl Fn(&str) -> bool) -> String {
        let text = clean(text);
        if fits(&text) {
            return text;
        }
        let characters: Vec<char> = text.chars().collect();
        let cut = |keep: usize| -> String {
            // Two thirds from the start; the rest keeps the ending readable.
            let tail = keep / 3;
            let head: String = characters.iter().take(keep - tail).collect();
            let tail: String = characters.iter().skip(characters.len() - tail).collect();
            format!("{}…{}", head.trim_end(), tail.trim_start())
        };
        let (mut low, mut high) = (0, characters.len().saturating_sub(1));
        while low < high {
            let middle = (low + high).div_ceil(2);
            if fits(&cut(middle)) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }
        cut(low)
    }
}

/// One line of drawable text. macOS stores accents apart from their letters;
/// composing them lets the font draw one correct glyph.
pub(super) fn clean(text: &str) -> String {
    let visible: String = text
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|c| {
            !c.is_control() && !matches!(*c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        .take(1024)
        .collect();
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(&visible)
        .into_owned()
}

#[cfg(test)]
#[path = "../../tests/unit/pdf_report/text.rs"]
mod tests;
