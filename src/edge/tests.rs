use super::*;

fn testing() -> (Input, Arc<Lease>) {
    let mut input = Input::default();
    input.sync("D", None, true, Some(true), || {}, &mut |_, _| {});
    let lease = Arc::new(Lease::default());
    lease.0.lock().unwrap().deadline = Some(Instant::now() + Duration::from_secs(30));
    input.receiver = Some(Receiver(lease.clone()));
    input.state.testing = true;
    lease.push(Update::Connected("2-4".into()), &|| {});
    (input, lease)
}
fn frame(lease: &Lease, ids: &[u32]) {
    lease.push(
        Update::Frame(
            Instant::now(),
            ids.iter().map(|&k| (k, 0.25, 0.5)).collect(),
        ),
        &|| {},
    );
}

#[test]
fn preview_needs_a_complete_gesture_then_reuses_the_connection() {
    let (mut input, lease) = testing();
    let mut events = vec![];
    let mut emit = |event: &str, d: Value| events.push((event.to_owned(), d));
    input.drain(Some(5), &mut emit);
    input.select(true, |_| panic!(), &mut emit);
    frame(&lease, &[1, 5]);
    input.drain(Some(5), &mut emit);
    input.select(true, |_| panic!(), &mut emit);
    frame(&lease, &[]);
    input.drain(Some(5), &mut emit);
    input.select(
        true,
        |b| {
            assert_eq!(b.as_deref(), Some("2-4"));
            Ok(())
        },
        &mut emit,
    );
    assert!(input.state.enabled);
    assert_eq!(
        input.state.touches, 0,
        "preview touches must not confirm live input"
    );
    assert!(lease.0.lock().unwrap().deadline.is_none());
    assert_eq!(events.iter().filter(|e| e.0 == "edge_preview").count(), 4);
    assert!(events.iter().all(|e| e.0 != "native_touch"));
    input.sync("D", Some("2-4"), true, Some(false), || {}, &mut |_, _| {});
    let mut actions = Vec::new();
    let mut confirmations = Vec::new();
    let mut emit = |name: &str, d: Value| {
        if name == "native_touch" {
            actions.push(d["type"].as_str().unwrap().to_owned())
        } else if name == "edge" {
            confirmations.push((
                d["signal"].as_bool().unwrap(),
                d["touches"].as_u64().unwrap(),
            ))
        }
    };
    for (target, ids) in [
        (None, vec![4]),
        (None, vec![]),
        (Some(1), vec![1]),
        (Some(2), vec![1]),
        (Some(2), vec![]),
        (Some(2), vec![5]),
        (Some(2), vec![]),
        (Some(2), vec![6]),
    ] {
        frame(&lease, &ids);
        input.drain(target, &mut emit);
    }
    assert_eq!(input.state.touches, 3);
    lease.push(Update::Failed("Cable removed"), &|| {});
    input.drain(None, &mut emit);
    assert_eq!(actions, ["down", "cancel", "down", "up", "down", "cancel"]);
    assert_eq!(confirmations, [(true, 1), (false, 0)]);
    assert!(!input.state.signal && input.state.enabled);
    assert_eq!(input.state.touches, 0);
    assert!(lease.check().is_err());
}

#[test]
fn trial_stops_on_panel_close_park_pin_change_cancel_or_timeout() {
    for test in 0..5 {
        let (mut input, lease) = testing();
        let emit = &mut |_: &str, _: Value| {};
        match test {
            0 => input.sync("D", None, true, Some(false), || {}, emit),
            1 => input.sync("D", None, false, None, || {}, emit),
            2 => input.sync("B", None, true, None, || {}, emit),
            3 => input.select(
                false,
                |bus| {
                    assert!(bus.is_none());
                    Ok(())
                },
                emit,
            ),
            _ => {
                lease.0.lock().unwrap().deadline = Some(Instant::now());
                assert!(!input.receiver.as_ref().unwrap().keep());
            }
        }
        assert_eq!(lease.check(), Err(EXPIRED));
    }
}

#[test]
fn a_stall_or_failed_save_releases_the_screen() {
    let (mut input, lease) = testing();
    for _ in 0..70 {
        frame(&lease, &[1])
    }
    input.drain(Some(1), &mut |_, _| {});
    assert!(input.receiver.is_none() && !input.state.error.is_empty());
    let (mut input, lease) = testing();
    frame(&lease, &[0]);
    frame(&lease, &[]);
    input.drain(Some(1), &mut |_, _| {});
    input.select(true, |_| Err("read only".into()), &mut |_, _| {});
    assert!(lease.check().is_err());
    assert!(!input.state.enabled);
}

#[test]
fn test_cannot_start_without_panel_and_pin() {
    let mut input = Input::default();
    input.test(|| {}, &mut |_, _| {});
    assert!(input.receiver.is_none());
    input.sync("", None, false, Some(true), || {}, &mut |_, _| {});
    input.test(|| {}, &mut |_, _| {});
    assert!(input.receiver.is_none());
}
