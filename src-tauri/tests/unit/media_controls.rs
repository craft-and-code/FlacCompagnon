use super::*;

#[test]
fn media_transport_commands_have_explicit_frontend_payloads() {
    for (event, payload) in [
        (MediaControlEvent::Play, "play"),
        (MediaControlEvent::Pause, "pause"),
        (MediaControlEvent::Toggle, "toggle"),
        (MediaControlEvent::Next, "next"),
        (MediaControlEvent::Previous, "previous"),
        (MediaControlEvent::Stop, "stop"),
    ] {
        assert_eq!(
            serde_json::to_string(&action(event).unwrap()).unwrap(),
            format!("\"{payload}\"")
        );
    }
}

#[test]
fn unsupported_os_commands_cannot_reach_playback() {
    assert_eq!(action(MediaControlEvent::Raise), None);
    assert_eq!(action(MediaControlEvent::Quit), None);
}
