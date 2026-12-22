//! Short English number formats shared by the tables and the charts.

/// Shown where a measurement does not exist.
pub(super) const MISSING: &str = "–";

/// A decimal with a true minus sign; a rounded zero never keeps its sign.
pub(super) fn number(value: f64, decimals: usize) -> String {
    let text = format!("{value:.decimals$}");
    match text.strip_prefix('-') {
        Some(rest) if rest.chars().any(|c| c.is_ascii_digit() && c != '0') => format!("−{rest}"),
        Some(rest) => rest.to_string(),
        None => text,
    }
}

/// A finite value with its unit, or the missing-value mark.
pub(super) fn measured(value: Option<f64>, decimals: usize, unit: &str) -> String {
    match value.filter(|value| value.is_finite()) {
        Some(value) if unit.is_empty() => number(value, decimals),
        Some(value) => format!("{} {unit}", number(value, decimals)),
        None => MISSING.into(),
    }
}

/// `m:ss`, or `h:mm:ss` from one hour.
pub(super) fn clock(seconds: f64) -> String {
    let total = if seconds.is_finite() {
        seconds.max(0.0).round() as u64
    } else {
        0
    };
    let (hours, minutes, seconds) = (total / 3600, total / 60 % 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

/// Decimal megabytes or gigabytes, as file managers count them.
pub(super) fn size(bytes: u64) -> String {
    let megabytes = bytes as f64 / 1e6;
    if megabytes < 1000.0 {
        format!("{megabytes:.1} MB")
    } else {
        format!("{:.1} GB", megabytes / 1000.0)
    }
}

/// A sample rate or frequency without needless zeros: `44.1 kHz`, `2.8224 MHz`.
pub(super) fn rate(hertz: u32) -> String {
    let hertz = f64::from(hertz);
    if hertz >= 1e6 {
        format!("{} MHz", hertz / 1e6)
    } else {
        format!("{} kHz", hertz / 1e3)
    }
}

/// A step of 1, 2 or 5 times a power of ten giving at most `count` intervals.
pub(super) fn step(range: f64, count: f64) -> f64 {
    let raw = (range / count).max(f64::MIN_POSITIVE);
    let power = 10f64.powf(raw.log10().floor());
    [1.0, 2.0, 5.0]
        .into_iter()
        .map(|factor| factor * power)
        .find(|step| *step >= raw * (1.0 - 1e-9))
        .unwrap_or(10.0 * power)
}

/// A time step that reads naturally as minutes and seconds.
pub(super) fn time_step(duration: f64, count: f64) -> f64 {
    const STEPS: [f64; 14] = [
        1.0, 2.0, 5.0, 10.0, 15.0, 30.0, 60.0, 120.0, 300.0, 600.0, 900.0, 1800.0, 3600.0, 7200.0,
    ];
    let raw = duration / count;
    if raw < 1.0 {
        return step(duration, count).min(1.0);
    }
    STEPS
        .into_iter()
        .find(|step| *step >= raw)
        .unwrap_or_else(|| (raw / 3600.0).ceil() * 3600.0)
}

#[cfg(test)]
#[path = "../../tests/unit/pdf_report/format.rs"]
mod tests;
