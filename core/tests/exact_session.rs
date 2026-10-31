//! Device-free qualification of the SDK API available to the local preview host.
use aede_audio::{
    dsp::ChannelLayout,
    exact_output::{ExactOutputFormat, ExactSampleRepresentation},
    exact_session::ExactPcmSession,
    format::IntegerPcmFormat,
};
#[test]
fn preview_host_uses_the_shared_exact_session_without_a_float_round_trip() {
    let input = IntegerPcmFormat::new(96000, ChannelLayout::STEREO, 32).unwrap();
    let output = ExactOutputFormat::new(
        96000,
        ChannelLayout::STEREO,
        ExactSampleRepresentation::Signed32Le,
        Some(32),
    )
    .unwrap();
    let mut session = ExactPcmSession::new(input, output).unwrap();
    session.begin_track(23).unwrap();
    let values = [i32::MIN, i32::MAX, 16777217, -16777217];
    let block = session.push_source(&values).unwrap();
    assert_eq!(block.samples, values);
    assert_eq!(block.spans[0].token, 23);
    assert_eq!(
        block.encoded,
        values
            .iter()
            .flat_map(|v| v.to_le_bytes())
            .collect::<Vec<_>>()
    );
    assert!(session.end_track().unwrap().spans[0].complete);
    assert!(session.finish().unwrap().samples.is_empty());
    assert_eq!(session.source_frames(), 2);
    let float = ExactOutputFormat::new(
        96000,
        ChannelLayout::STEREO,
        ExactSampleRepresentation::Float32Le,
        Some(24),
    )
    .unwrap();
    assert!(ExactPcmSession::new(input, float).is_err());
}
