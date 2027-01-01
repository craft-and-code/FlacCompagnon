use super::*;

#[test]
fn long_cd_tracks_fit_the_browser_budget_without_truncating_the_signal() {
    // 6:31.867 at 44.1 kHz crosses the old 2^24 frame limit. Storing
    // the packed bytes needs 65.9 MiB. No input-sized fixture is needed.
    assert!(PackedPcm::new(17_281_320, 2, 16).is_some());
    assert!(PackedPcm::new(17_281_320, 2, 24).is_some());
    assert!(PackedPcm::new((1 << 25) + 1, 2, 16).is_none());
    assert!(PackedPcm::new((128 << 20) / 6 + 1, 2, 24).is_none());
    assert!(PackedPcm::new(u64::MAX, 2, 24).is_none());
    let mut tiny = PackedPcm::new(1, 1, 16).unwrap();
    assert!(tiny.append(&[0, 0, 0, 0]).is_err());
    assert_eq!(tiny.len(), 0);
}

#[test]
fn streaminfo_alone_does_not_allocate_the_whole_search_buffer() {
    for bits in [8, 16, 24] {
        for channels in [1, 2] {
            let frame = channels * (bits as usize / 8);
            let max = (PackedPcm::MAX_BYTES / frame) as u64;
            let mut pcm = PackedPcm::new(max, channels, bits).unwrap();
            assert!(PackedPcm::new(max + 1, channels, bits).is_none());
            assert!(pcm.pages.is_empty());
            pcm.append(&vec![0; frame * 4]).unwrap();
            assert_eq!(pcm.pages.len(), 1);
            assert!(pcm.pages[0].capacity() <= PAGE_FRAMES * frame);
            assert!(pcm.pairs(0..5).is_none());
        }
    }
}

#[test]
fn a_stereo_24_bit_packet_and_search_window_can_straddle_page_boundaries() {
    let count = PAGE_FRAMES * 2 + 3;
    let mut pcm = PackedPcm::new(count as u64, 2, 24).unwrap();
    pcm.append(&vec![0; (PAGE_FRAMES - 1) * 6]).unwrap();
    let mut spanning = vec![0; (PAGE_FRAMES + 4) * 6];
    let (frames, remainder) = spanning.as_chunks_mut::<6>();
    assert!(remainder.is_empty());
    for (index, frame) in frames.iter_mut().enumerate() {
        let n = index as i32 + 1;
        frame[..3].copy_from_slice(&n.to_le_bytes()[..3]);
        frame[3..].copy_from_slice(&(-n).to_le_bytes()[..3]);
    }
    pcm.append(&spanning).unwrap();
    assert_eq!(pcm.len(), count);
    assert_eq!(pcm.pages.len(), 3);
    for range in [
        0..count,
        PAGE_FRAMES - 3..PAGE_FRAMES + 3,
        PAGE_FRAMES..PAGE_FRAMES,
        PAGE_FRAMES..2 * PAGE_FRAMES,
        2 * PAGE_FRAMES - 2..count,
        count..count,
    ] {
        let mut pairs = pcm.pairs(range.clone()).unwrap();
        for index in range {
            let x = (index + 2).saturating_sub(PAGE_FRAMES) as f64 / 8_388_608.0;
            assert_eq!(pairs.next(), Some((x, -x)));
        }
        assert_eq!(pairs.next(), None);
    }
    assert!(pcm.append(&[0; 6]).is_err());
    assert_eq!(pcm.len(), count);
}

#[test]
fn partial_frames_cannot_shift_the_channel_boundaries() {
    let mut pcm = PackedPcm::new(1, 2, 16).unwrap();
    assert!(pcm.append(&[0, 0, 0]).is_err());
    assert_eq!(pcm.len(), 0);
    pcm.append(&[0, 64, 0, 128]).unwrap();
    assert_eq!(pcm.pairs(0..1).unwrap().next(), Some((0.5, -1.0)));
}
