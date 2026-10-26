use super::*;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use symphonia::core::{
    errors::{Error as SymError, Result as SymResult},
    formats::{Cue, Packet, SeekMode, SeekTo, SeekedTo, Track},
    meta::Metadata,
};

struct RetireAfterRead {
    inner: Box<dyn FormatReader>,
    retired: Arc<AtomicBool>,
}
impl FormatReader for RetireAfterRead {
    fn try_new(_: MediaSourceStream, _: &FormatOptions) -> SymResult<Self> {
        Err(SymError::Unsupported(
            "test wrapper installed after probing",
        ))
    }
    fn cues(&self) -> &[Cue] {
        self.inner.cues()
    }
    fn metadata(&mut self) -> Metadata<'_> {
        self.inner.metadata()
    }
    fn seek(&mut self, mode: SeekMode, to: SeekTo) -> SymResult<SeekedTo> {
        self.inner.seek(mode, to)
    }
    fn tracks(&self) -> &[Track] {
        self.inner.tracks()
    }
    fn default_track(&self) -> Option<&Track> {
        self.inner.default_track()
    }
    fn next_packet(&mut self) -> SymResult<Packet> {
        let packet = self.inner.next_packet()?;
        self.retired.store(true, Ordering::SeqCst);
        Ok(packet)
    }
    fn into_inner(self: Box<Self>) -> MediaSourceStream {
        self.inner.into_inner()
    }
}

#[test]
fn cancellation_during_opus_packet_read_never_publishes_retired_pcm() {
    for name in ["opus-mono.opus", "opus-stereo.opus"] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/native-opus")
            .join(name);
        let mut source = probe(&path, true).unwrap();
        let retired = Arc::new(AtomicBool::new(false));
        source.format = Box::new(RetireAfterRead {
            inner: source.format,
            retired: retired.clone(),
        });
        let mut published = 0;
        let result = source.visit_decoded(&|| retired.load(Ordering::SeqCst), &mut |chunk| {
            published += chunk.frames();
            Ok(())
        });
        assert!(result.unwrap_err().to_string().contains("cancelled"));
        assert_eq!(
            published, 0,
            "{name}: no publication after retirement during read"
        );
    }
}
