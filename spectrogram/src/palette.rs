//! Continuous, caller-defined color ramps. Colors encode level, not verdicts.

use crate::Error;

/// An opaque sRGB color, in red/green/blue order.
pub type Color = [u8; 3];

/// One color at a normalized position between the lower and upper dB bounds.
#[derive(Debug, Clone)]
pub struct ColorStop {
    /// Position from zero (quiet) to one (loud).
    pub position: f64,
    /// sRGB color at this position.
    pub color: Color,
}

/// A continuous ramp with any number of ordered stops, including both endpoints.
#[derive(Debug, Clone)]
pub struct Palette {
    /// Ordered control points; at least two, at most 256.
    pub stops: Vec<ColorStop>,
}

impl Palette {
    /// Monochrome Phémios-inspired green, the library default.
    pub fn green() -> Self {
        let colors = [
            [17, 18, 19],
            [27, 32, 27],
            [55, 69, 38],
            [106, 130, 52],
            [216, 243, 106],
            [241, 240, 235],
        ];
        Self {
            stops: colors
                .into_iter()
                .enumerate()
                .map(|(index, color)| ColorStop {
                    position: index as f64 / 5.0,
                    color,
                })
                .collect(),
        }
    }
    /// Monochrome blue.
    pub fn blue() -> Self {
        Self::monochrome([112, 185, 247])
    }
    /// Monochrome amber.
    pub fn amber() -> Self {
        Self::monochrome([246, 196, 105])
    }
    /// Monochrome violet.
    pub fn violet() -> Self {
        Self::monochrome([196, 163, 247])
    }
    /// Make a dark-to-light ramp around an arbitrary accent.
    pub fn monochrome(accent: Color) -> Self {
        let dark = [17, 18, 19];
        let stops = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]
            .into_iter()
            .map(|position| {
                let color = if position == 1.0 {
                    [241, 240, 235]
                } else {
                    let amount = (position / 0.8_f64).powf(1.8);
                    std::array::from_fn(|i| {
                        (f64::from(dark[i]) * (1.0 - amount) + f64::from(accent[i]) * amount)
                            .round() as u8
                    })
                };
                ColorStop { position, color }
            })
            .collect();
        Self { stops }
    }
    /// Two caller-selected hues between the usual dark and light endpoints.
    pub fn two_tone(low: Color, high: Color) -> Self {
        Self::accent_ramp(&[low, high])
    }
    /// Three caller-selected hues between the usual dark and light endpoints.
    pub fn three_tone(low: Color, middle: Color, high: Color) -> Self {
        Self::accent_ramp(&[low, middle, high])
    }
    fn accent_ramp(accents: &[Color]) -> Self {
        let mut stops = vec![ColorStop {
            position: 0.0,
            color: [17, 18, 19],
        }];
        stops.extend(accents.iter().enumerate().map(|(index, &color)| ColorStop {
            position: 0.2 + 0.6 * index as f64 / accents.len().saturating_sub(1).max(1) as f64,
            color,
        }));
        stops.push(ColorStop {
            position: 1.0,
            color: [241, 240, 235],
        });
        Self { stops }
    }
    /// Visual continuity with the old FFmpeg intensity palette; spectral levels stay native.
    pub fn legacy_intensity() -> Self {
        // Measured from FFmpeg's own legend at 1/32 intervals. The generated PNG,
        // command and interpolation tolerance are retained in tests/fixtures/README.md.
        let colors = [
            [0, 1, 0],
            [0, 1, 18],
            [0, 1, 36],
            [0, 1, 56],
            [0, 0, 75],
            [15, 1, 86],
            [36, 1, 95],
            [56, 1, 103],
            [77, 0, 112],
            [96, 1, 121],
            [114, 0, 121],
            [128, 1, 108],
            [141, 0, 94],
            [156, 0, 81],
            [169, 0, 67],
            [182, 1, 54],
            [195, 0, 40],
            [209, 0, 29],
            [222, 0, 15],
            [236, 0, 2],
            [242, 29, 0],
            [245, 66, 0],
            [249, 104, 0],
            [252, 141, 0],
            [254, 175, 0],
            [253, 202, 0],
            [254, 215, 32],
            [254, 228, 69],
            [254, 242, 106],
            [254, 254, 142],
            [254, 255, 178],
            [254, 255, 216],
            [254, 255, 251],
        ];
        Self {
            stops: colors
                .into_iter()
                .enumerate()
                .map(|(index, color)| ColorStop {
                    position: index as f64 / 32.0,
                    color,
                })
                .collect(),
        }
    }
    pub(crate) fn validate(&self) -> Result<(), Error> {
        if !(2..=256).contains(&self.stops.len())
            || self.stops.first().is_none_or(|s| s.position != 0.0)
            || self.stops.last().is_none_or(|s| s.position != 1.0)
            || self.stops.iter().any(|s| !s.position.is_finite())
            || self
                .stops
                .windows(2)
                .any(|s| s[0].position >= s[1].position)
        {
            return Err(Error::Configuration(
                "palette stops must increase from zero to one".into(),
            ));
        }
        Ok(())
    }
    /// The interpolated color at a position from zero (quiet) to one (loud),
    /// for hosts that compose their own image from the measured levels.
    pub fn color(&self, position: f64) -> Color {
        let position = position.clamp(0.0, 1.0);
        for pair in self.stops.windows(2) {
            if position <= pair[1].position {
                let t = (position - pair[0].position) / (pair[1].position - pair[0].position);
                return std::array::from_fn(|i| {
                    (f64::from(pair[0].color[i]) * (1.0 - t) + f64::from(pair[1].color[i]) * t)
                        .round() as u8
                });
            }
        }
        [241, 240, 235]
    }
}

impl Default for Palette {
    fn default() -> Self {
        Self::green()
    }
}

#[cfg(test)]
#[path = "../tests/unit/palette.rs"]
mod tests;
