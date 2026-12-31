//! Terminal-width-aware feedback, with plain log lines for redirected output.

use flaccompagnon_core::parallel::ANALYSIS;
use indicatif::{ProgressBar, ProgressStyle};
use std::io::IsTerminal;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

const LOADING_TEMPLATE: &str = "  {spinner:2.cyan} {elapsed_precise} {wide_msg}";
const ANALYSIS_TEMPLATE: &str =
    "  [{pos}/{len}] {percent}% {wide_bar:.cyan/blue} {elapsed_precise}\n  {spinner:2.cyan} {wide_msg}";

struct Loading(ProgressBar);

impl Drop for Loading {
    fn drop(&mut self) {
        // Clear and stop the animation before results are printed, also on unwind.
        self.0.finish_and_clear();
    }
}

fn interactive() -> bool {
    std::io::stderr().is_terminal() && std::env::var("TERM").map_or(true, |term| term != "dumb")
}

fn style(template: &str) -> ProgressStyle {
    ProgressStyle::with_template(template)
        .unwrap_or_else(|_| ProgressStyle::default_spinner())
        .tick_strings(&["◐", "◓", "◑", "◒", "●"])
        .progress_chars("━╸─")
}

fn with_feedback<T>(bar: ProgressBar, message: String, operation: impl FnOnce() -> T) -> T {
    bar.set_message(message);
    let loading = Loading(bar);
    loading.0.enable_steady_tick(Duration::from_millis(100));
    operation()
}

pub(crate) fn with_loading<T>(message: &str, operation: impl FnOnce() -> T) -> T {
    eprintln!("  ▸ {message}");
    if !interactive() {
        return operation();
    }
    let bar = ProgressBar::new_spinner().with_style(style(LOADING_TEMPLATE));
    with_feedback(bar, message.to_string(), operation)
}

/// Keep one terminal bar per batch. A log line identifies each job as it
/// starts, while the bar counts completed files regardless of finish order.
pub(crate) fn analyze<T: Send + Sync>(
    paths: &[PathBuf],
    reuse: impl Fn(&Path) -> Option<T> + Sync,
    analyze: impl Fn(&Path) -> T + Sync,
) -> Vec<T> {
    let bar = interactive().then(|| {
        let bar = ProgressBar::new(paths.len() as u64).with_style(style(ANALYSIS_TEMPLATE));
        bar.set_message("Processing files");
        bar.enable_steady_tick(Duration::from_millis(100));
        Loading(bar)
    });
    let started = Mutex::new(0);
    ANALYSIS.map_completed(
        paths,
        || false,
        |path| {
            let saved = reuse(path);
            let action = if saved.is_some() {
                "Reusing"
            } else {
                "Analyzing"
            };
            {
                let mut count = started.lock().unwrap_or_else(|e| e.into_inner());
                *count += 1;
                let line = format!(
                    "  ▸ [{}/{}] {action} {}",
                    *count,
                    paths.len(),
                    path.display()
                );
                if let Some(Loading(bar)) = &bar {
                    bar.println(line);
                    if paths.len() == 1 {
                        bar.set_message(format!("{action} {}", filename(path)));
                    }
                } else {
                    eprintln!("{line}");
                }
            }
            Some(saved.unwrap_or_else(|| analyze(path)))
        },
        |done, path| {
            if let Some(Loading(bar)) = &bar {
                bar.set_message(format!("Completed {}", filename(path)));
                bar.set_position(done as u64);
            }
        },
    )
}

fn filename(path: &Path) -> std::borrow::Cow<'_, str> {
    path.file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
}

#[cfg(test)]
#[path = "../tests/unit/progress.rs"]
mod tests;
