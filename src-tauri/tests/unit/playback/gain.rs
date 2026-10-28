use super::*;
#[test]
fn retained_gain_can_restore_the_ui_without_resetting_volume_or_mute() {
    let gain = PreviewGain::default();
    gain.set_volume(0.25);
    gain.set_muted(true);
    let restored = gain.snapshot();
    assert_eq!(restored.volume, 0.25);
    assert!(restored.muted);
    gain.set_muted(false);
    assert_eq!(gain.snapshot().volume, 0.25);
    assert!(!gain.snapshot().muted);
    gain.set_volume(f32::NAN);
    assert_eq!(gain.snapshot().volume, 0.25);
    gain.set_volume(-1.);
    assert_eq!(gain.snapshot().volume, 0.);
    gain.set_volume(2.);
    assert_eq!(gain.snapshot().volume, 1.);
}
