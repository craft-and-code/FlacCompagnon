use super::with_ticker;

#[test]
fn failed_analysis_does_not_leave_the_status_ticker_running() {
    let (tx, rx) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let result = std::panic::catch_unwind(|| with_ticker(|| {}, || panic!("analysis failed")));
        tx.send(result.is_err()).unwrap();
    });
    assert!(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap());
    worker.join().unwrap();
}
