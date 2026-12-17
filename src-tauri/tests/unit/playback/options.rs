use super::*;
#[test]
fn pcm_is_default_and_dop_requires_an_explicit_compatible_device() {
    let default: OutputSettings = serde_json::from_str("{}").unwrap();
    assert!(default.mode == OutputMode::Pcm);
    for json in [
        r#"{"mode":"dop"}"#,
        r#"{"mode":"dop","device_id":"coreaudio:test"}"#,
        r#"{"mode":"dop","device_id":"","dop_compatible":true}"#,
        r#"{"mode":"dop","device_id":" bad ","dop_compatible":true}"#,
    ] {
        let options: OutputSettings = serde_json::from_str(json).unwrap();
        assert!(options.dop_device().is_err());
    }
    let options: OutputSettings = serde_json::from_str(
        r#"{"mode":"dop","device_id":"coreaudio:test","dop_compatible":true}"#,
    )
    .unwrap();
    assert_eq!(options.dop_device().unwrap(), "coreaudio:test");
    assert!(serde_json::from_str::<OutputSettings>(r#"{"mode":"automatic"}"#).is_err());
    assert!(serde_json::from_str::<OutputSettings>(r#"{"fallback":true}"#).is_err());
}
#[test]
fn transport_json_does_not_label_the_dop_carrier_as_pcm_audio() {
    let actual = Transport::Dop {
        source_rate: 2_822_400,
        carrier_rate: 176_400,
        source_channels: 1,
        duration_secs: 1.,
    };
    let value = serde_json::to_value(actual).unwrap();
    assert_eq!(value["mode"], "dop");
    assert_eq!(value["source_rate"], 2_822_400);
    assert_eq!(value["carrier_rate"], 176_400);
    assert_eq!(value["source_channels"], 1);
}

#[test]
fn pcm_transport_reports_the_decoder_and_opened_stream_rates() {
    assert_eq!(
        serde_json::to_value(Transport::Pcm {
            source_rate: 44_100,
            output_rate: 48_000,
        })
        .unwrap(),
        serde_json::json!({"mode":"pcm","source_rate":44_100,"output_rate":48_000})
    );
}

#[test]
fn original_integer_output_requires_an_explicit_typed_native_device_without_dop_confirmation() {
    for id in [
        None,
        Some(""),
        Some("coreaudio:"),
        Some("@dop/coreaudio:usb"),
        Some("wasapi:usb"),
        Some(" coreaudio:usb"),
        Some("coreaudio:usb\n"),
    ] {
        let value = serde_json::json!({"mode":"integer","device_id":id});
        let options: OutputSettings = serde_json::from_value(value).unwrap();
        assert!(options.mode == OutputMode::Integer);
        assert!(options.integer_device().is_err());
    }
    let options: OutputSettings =
        serde_json::from_value(serde_json::json!({"mode":"integer","device_id":"coreaudio:usb"}))
            .unwrap();
    assert!(!options.dop_compatible);
    assert_eq!(options.integer_device().unwrap(), "coreaudio:usb");
    let value = serde_json::to_value(Transport::Integer {
        source_rate: 96000,
        source_bits: 32,
        source_channels: 2,
        duration_secs: None,
    })
    .unwrap();
    assert_eq!(value["mode"], "integer");
    assert_eq!(value["source_bits"], 32);
    assert!(value["duration_secs"].is_null());
    assert!(value.get("carrier_rate").is_none());
}

#[test]
fn original_integer_selection_preserves_but_never_prepares_the_dormant_pcm_profile() {
    let options: OutputSettings = serde_json::from_value(
        serde_json::json!({"mode":"integer","profile_json":"opaque dormant profile"}),
    )
    .unwrap();
    let original = options.profile_json.clone();
    let mut cache = aede_audio::loudness::ProgrammeCache::default();
    assert!(super::super::profiles::prepare(
        std::path::Path::new("missing-unopened-original-source"),
        &options,
        &mut cache,
        || Ok(())
    )
    .unwrap()
    .is_none());
    assert_eq!(options.profile_json, original);
}
