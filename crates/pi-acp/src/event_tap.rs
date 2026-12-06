//! Ownership of one session's pi events receiver.
//!
//! The receiver lives in exactly one place at a time: the [`EventTap`]
//! (nobody reads), the session's idle drain task, or the running turn.
//! The idle drain answers extension dialogs between turns and drops
//! every other event, since nothing streams outside a turn. A turn
//! asks the drain to hand the receiver back ([`EventHub::acquire`]),
//! and returns it when it ends ([`TurnLease`] drop), which wakes the
//! drain again. A respawned runtime gets a new generation, so stale
//! holders discard their receiver instead of returning it.
//!
//! The std mutex guards only plain field access and is never held
//! across an `.await`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde_json::Value;
use tokio::sync::{Notify, mpsc};

use crate::extension_ui::{self, UiKind};
use crate::runtime::PiRuntime;
use crate::sink::SessionSink;

pub type EventRx = mpsc::UnboundedReceiver<Value>;

/// The events receiver while nobody reads it, plus the runtime
/// generation it belongs to.
pub struct EventTap {
    pub rx: Option<EventRx>,
    pub generation: u64,
}

/// One session's event tap and the signals of the drain ↔ turn handoff.
pub struct EventHub {
    tap: Mutex<EventTap>,
    /// A turn owns, or is acquiring, the receiver.
    busy: AtomicBool,
    /// Turn → idle drain: put the receiver back into the tap.
    release: Notify,
    /// Idle drain → turn: the receiver is back in the tap.
    returned: Notify,
    /// Turn end, respawn or shutdown → idle drains: re-check the tap.
    /// Broadcast (`notify_waiters`), so a stale drain cannot swallow
    /// the wake-up of the current one; drains enable it before checking.
    resume: Notify,
    /// Turn end → shutdown: `busy` was cleared.
    idle: Notify,
    /// Shutting down: the idle drain must exit instead of reclaiming.
    closing: AtomicBool,
}

impl EventHub {
    pub fn new(rx: EventRx) -> Arc<Self> {
        Arc::new(EventHub {
            tap: Mutex::new(EventTap {
                rx: Some(rx),
                generation: 0,
            }),
            busy: AtomicBool::new(false),
            release: Notify::new(),
            returned: Notify::new(),
            resume: Notify::new(),
            idle: Notify::new(),
            closing: AtomicBool::new(false),
        })
    }

    pub fn generation(&self) -> u64 {
        self.lock().generation
    }

    /// Claim the stream for a new turn; `None` while a turn is in flight.
    /// The caller then awaits [`TurnLease::acquire`].
    pub fn begin_turn(self: &Arc<Self>) -> Option<TurnLease> {
        if self.busy.swap(true, Ordering::SeqCst) {
            return None;
        }
        Some(TurnLease {
            hub: Arc::clone(self),
            generation: self.generation(),
            rx: None,
        })
    }

    /// Install the events receiver of a respawned runtime. The
    /// generation bump and the install happen under one lock, so a stale
    /// holder can never return its dead receiver over the new one. Stale
    /// drains wake up and exit; the caller starts the new drain.
    pub fn replace_stream(&self, rx: EventRx) {
        {
            let mut tap = self.lock();
            tap.generation += 1;
            tap.rx = Some(rx);
        }
        self.resume.notify_waiters();
    }

    /// Shutdown step 1: the idle drain gives the receiver back and exits,
    /// whether it is reading, or waiting for a turn to end.
    pub fn begin_close(&self) {
        self.closing.store(true, Ordering::SeqCst);
        self.release.notify_one();
        self.resume.notify_waiters();
    }

    /// Shutdown step 2: resolves once no turn is in flight.
    pub async fn wait_idle(&self) {
        loop {
            let idle = self.idle.notified();
            tokio::pin!(idle);
            idle.as_mut().enable();
            if !self.busy.load(Ordering::SeqCst) {
                return;
            }
            idle.await;
        }
    }

    fn lock(&self) -> MutexGuard<'_, EventTap> {
        self.tap.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Return `rx` to the tap unless the runtime was replaced since.
    fn put_back(&self, rx: EventRx, generation: u64) {
        let mut tap = self.lock();
        if tap.generation == generation {
            tap.rx = Some(rx);
        }
    }

    /// The receiver for the idle drain of `generation`.
    fn claim_idle(&self, generation: u64) -> IdleClaim {
        let mut tap = self.lock();
        if tap.generation != generation || self.closing.load(Ordering::SeqCst) {
            return IdleClaim::Stale;
        }
        if self.busy.load(Ordering::SeqCst) {
            return IdleClaim::Busy;
        }
        tap.rx.take().map_or(IdleClaim::Busy, IdleClaim::Got)
    }
}

enum IdleClaim {
    Got(EventRx),
    /// A turn owns the stream (or is about to); wait for `resume`.
    Busy,
    /// The runtime was replaced; this drain is obsolete.
    Stale,
}

/// A turn's claim on the event stream. Dropping it returns the
/// receiver (same generation only), clears the busy flag and wakes the
/// idle drain.
pub struct TurnLease {
    hub: Arc<EventHub>,
    generation: u64,
    rx: Option<EventRx>,
}

impl TurnLease {
    /// Take the receiver, asking the idle drain to hand it back first.
    /// The lease adopts the generation of the receiver it takes, so a
    /// lease claimed before a respawn streams (and returns) the new one.
    pub async fn acquire(&mut self) {
        while self.rx.is_none() {
            {
                let mut tap = self.hub.lock();
                self.rx = tap.rx.take();
                self.generation = tap.generation;
            }
            if self.rx.is_none() {
                self.hub.release.notify_one();
                self.hub.returned.notified().await;
            }
        }
    }

    /// The next pi event; `None` once pi's stdout closed (or before
    /// [`TurnLease::acquire`]).
    pub async fn recv(&mut self) -> Option<Value> {
        self.rx.as_mut()?.recv().await
    }
}

impl Drop for TurnLease {
    fn drop(&mut self) {
        if let Some(rx) = self.rx.take() {
            self.hub.put_back(rx, self.generation);
        }
        self.hub.busy.store(false, Ordering::SeqCst);
        self.hub.resume.notify_waiters();
        self.hub.idle.notify_waiters();
    }
}

/// Start the idle drain of the hub's current generation.
pub fn spawn_idle_drain(hub: Arc<EventHub>, runtime: PiRuntime, sink: SessionSink) {
    let generation = hub.generation();
    tokio::spawn(idle_drain(hub, generation, runtime, sink));
}

async fn idle_drain(hub: Arc<EventHub>, generation: u64, runtime: PiRuntime, sink: SessionSink) {
    loop {
        // Enabled before the claim, so a wake-up between the two is kept.
        let resumed = hub.resume.notified();
        tokio::pin!(resumed);
        resumed.as_mut().enable();
        let mut rx = match hub.claim_idle(generation) {
            IdleClaim::Got(rx) => rx,
            IdleClaim::Busy => {
                resumed.await;
                continue;
            }
            IdleClaim::Stale => return,
        };
        let closed = loop {
            tokio::select! {
                biased;
                () = hub.release.notified() => break false,
                event = rx.recv() => match event {
                    Some(event) => answer_idle_event(&event, &runtime, &sink).await,
                    None => break true,
                },
            }
        };
        // A closed receiver goes back too, so a turn sees the end at once.
        hub.put_back(rx, generation);
        hub.returned.notify_one();
        if closed || hub.closing.load(Ordering::SeqCst) {
            return;
        }
    }
}

/// Outside a turn only dialogs matter: they are cancelled and warned.
async fn answer_idle_event(event: &Value, runtime: &PiRuntime, sink: &SessionSink) {
    if let UiKind::Dialog { id, method, title } = extension_ui::classify(event) {
        sink.cancel_dialog(runtime, id.as_ref(), &method, &title)
            .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn one_turn_at_a_time_and_lease_returns_receiver() {
        let (tx, rx) = mpsc::unbounded_channel();
        let hub = EventHub::new(rx);
        let mut lease = hub.begin_turn().expect("idle");
        assert!(hub.begin_turn().is_none(), "busy while leased");
        tx.send(serde_json::json!({"n": 1})).unwrap();
        lease.acquire().await;
        assert_eq!(lease.recv().await.unwrap()["n"], 1);
        drop(lease);
        assert!(hub.lock().rx.is_some(), "receiver returned");
        assert!(hub.begin_turn().is_some(), "free again");
    }

    #[tokio::test]
    async fn stale_generation_discards_receiver() {
        let (_tx, rx) = mpsc::unbounded_channel();
        let hub = EventHub::new(rx);
        let mut lease = hub.begin_turn().expect("idle");
        lease.acquire().await;
        hub.lock().generation = 1;
        drop(lease);
        assert!(hub.lock().rx.is_none(), "stale receiver dropped");
    }

    #[tokio::test]
    async fn stale_lease_cannot_clobber_replaced_stream() {
        let (_old_tx, old_rx) = mpsc::unbounded_channel();
        let hub = EventHub::new(old_rx);
        let mut lease = hub.begin_turn().expect("idle");
        lease.acquire().await;
        let (new_tx, new_rx) = mpsc::unbounded_channel();
        hub.replace_stream(new_rx);
        drop(lease);
        new_tx.send(serde_json::json!({"n": 2})).unwrap();
        let mut next = hub.begin_turn().expect("idle again");
        next.acquire().await;
        assert_eq!(next.recv().await.unwrap()["n"], 2, "new stream kept");
    }

    #[tokio::test]
    async fn lease_claimed_before_respawn_takes_new_stream() {
        let (old_tx, old_rx) = mpsc::unbounded_channel::<Value>();
        drop(old_tx);
        let hub = EventHub::new(old_rx);
        let mut lease = hub.begin_turn().expect("idle");
        hub.lock().rx = None; // the dead receiver was discarded
        let (new_tx, new_rx) = mpsc::unbounded_channel();
        hub.replace_stream(new_rx);
        new_tx.send(serde_json::json!({"n": 3})).unwrap();
        lease.acquire().await;
        assert_eq!(lease.recv().await.unwrap()["n"], 3);
        drop(lease);
        assert!(hub.lock().rx.is_some(), "returned under the new generation");
    }
}
