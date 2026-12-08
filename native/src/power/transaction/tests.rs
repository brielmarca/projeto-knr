use super::*;
use crate::power::PowerStatus;
use std::cell::{Cell, RefCell};
use std::sync::{Mutex, MutexGuard, TryLockError};

const PRIOR: &str = "00000000-0000-0000-0000-000000000001";
const TARGET: &str = "00000000-0000-0000-0000-000000000002";
const OTHER: &str = "00000000-0000-0000-0000-000000000003";
const UNAVAILABLE: PowerInventoryError = PowerInventoryError::UnsupportedPlatform;

fn id(value: u64) -> NonZeroU64 {
    NonZeroU64::new(value).unwrap()
}

fn scheme(value: &str) -> SchemeId {
    value.to_owned().try_into().unwrap()
}

fn consent(value: u64) -> ApplyConsent {
    ApplyConsent {
        id: id(value),
        expected_active: scheme(PRIOR),
        target: scheme(TARGET),
    }
}

fn record() -> Record {
    Record {
        id: id(1),
        prior: scheme(PRIOR),
        target: scheme(TARGET),
    }
}

fn recoverable() -> JournalState {
    JournalState::Recoverable(record())
}

struct Journal {
    slot: Mutex<()>,
    state: RefCell<JournalState>,
    load_error: Cell<Option<JournalError>>,
    store_error: Cell<Option<JournalError>>,
    publish_before_error: Cell<bool>,
    fail_close: Cell<bool>,
}

impl Journal {
    fn new(state: JournalState) -> Self {
        Self {
            slot: Mutex::new(()),
            state: RefCell::new(state),
            load_error: Cell::new(None),
            store_error: Cell::new(None),
            publish_before_error: Cell::new(false),
            fail_close: Cell::new(false),
        }
    }
}

struct Guard<'a> {
    journal: &'a Journal,
    _lock: MutexGuard<'a, ()>,
}

impl PowerJournal for Journal {
    fn try_lock(&self) -> Result<Box<dyn LockedJournal + '_>, JournalError> {
        let guard = self.slot.try_lock().map_err(|error| match error {
            TryLockError::WouldBlock => JournalError::Busy,
            TryLockError::Poisoned(_) => JournalError::Unavailable,
        })?;
        Ok(Box::new(Guard {
            journal: self,
            _lock: guard,
        }))
    }
}

impl LockedJournal for Guard<'_> {
    fn load(&mut self) -> Result<JournalState, JournalError> {
        match self.journal.load_error.get() {
            Some(error) => Err(error),
            None => Ok(self.journal.state.borrow().clone()),
        }
    }

    fn store(&mut self, state: &JournalState) -> Result<(), JournalError> {
        if self.journal.fail_close.get() && matches!(state, JournalState::Closed(_)) {
            return Err(JournalError::Io);
        }
        if let Some(error) = self.journal.store_error.get() {
            if self.journal.publish_before_error.get() {
                self.journal.state.replace(state.clone());
            }
            return Err(error);
        }
        self.journal.state.replace(state.clone());
        Ok(())
    }
}

enum SetBehavior {
    Normal,
    Reject,
    RejectAndFailClose,
    FailBeforeWrite,
    FailAfterWrite,
    Ignore,
}

struct FakeOs<'a> {
    journal: &'a Journal,
    active: &'static str,
    installed: Vec<&'static str>,
    ac: AcState,
    battery: BatteryPresence,
    reads: usize,
    fail_read: Option<usize>,
    sets: usize,
    behavior: SetBehavior,
}

impl<'a> FakeOs<'a> {
    fn new(journal: &'a Journal, active: &'static str) -> Self {
        Self {
            journal,
            active,
            installed: vec![PRIOR, TARGET, OTHER],
            ac: AcState::Online,
            battery: BatteryPresence::Absent,
            reads: 0,
            fail_read: None,
            sets: 0,
            behavior: SetBehavior::Normal,
        }
    }

    fn apply(&mut self) -> Result<(), TransactionError> {
        let journal = self.journal;
        apply(self, Some(journal), Some(consent(1)))
    }

    fn restore(&mut self) -> Result<RestoreOutcome, TransactionError> {
        let journal = self.journal;
        restore(self, Some(journal), id(1))
    }
}

impl PowerAdapter for FakeOs<'_> {
    fn inventory(&mut self) -> Result<PowerInventory, PowerInventoryError> {
        assert!(matches!(self.journal.try_lock(), Err(JournalError::Busy)));
        self.reads += 1;
        if self.fail_read == Some(self.reads) {
            return Err(UNAVAILABLE);
        }
        Ok(PowerInventory {
            active_scheme: self.active.to_owned(),
            installed_schemes: self.installed.iter().map(|id| (*id).to_owned()).collect(),
            status: PowerStatus {
                ac: self.ac,
                battery: self.battery,
                battery_percent: None,
            },
        })
    }

    fn compare_and_set(
        &mut self,
        expected: &SchemeId,
        target: &SchemeId,
    ) -> Result<(), ChangeError> {
        assert!(matches!(self.journal.try_lock(), Err(JournalError::Busy)));
        let state = self.journal.state.borrow();
        let record = match &*state {
            JournalState::Pending(record) if expected.as_str() == PRIOR => record,
            JournalState::Recoverable(record) if expected.as_str() == TARGET => record,
            _ => panic!("setter called without the expected journal state"),
        };
        assert_eq!(
            (record.prior.as_str(), record.target.as_str()),
            (PRIOR, TARGET)
        );
        assert_eq!(self.active, expected.as_str());
        assert!(self.installed.contains(&target.as_str()));
        self.sets += 1;
        let next = if target.as_str() == PRIOR {
            PRIOR
        } else {
            TARGET
        };
        match self.behavior {
            SetBehavior::Normal => self.active = next,
            SetBehavior::Reject => return Err(ChangeError::Rejected),
            SetBehavior::RejectAndFailClose => {
                self.journal.fail_close.set(true);
                return Err(ChangeError::Rejected);
            }
            SetBehavior::FailBeforeWrite => return Err(ChangeError::Indeterminate),
            SetBehavior::FailAfterWrite => {
                self.active = next;
                return Err(ChangeError::Indeterminate);
            }
            SetBehavior::Ignore => {}
        }
        Ok(())
    }
}

#[test]
fn applies_and_restores_with_readback_and_exclusive_durable_record() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    assert_eq!(os.apply(), Ok(()));
    assert_eq!((os.active, os.reads, os.sets), (TARGET, 2, 1));
    assert_eq!(*journal.state.borrow(), recoverable());
    assert_eq!(os.apply(), Err(TransactionError::PendingTransaction));
    assert_eq!(os.restore(), Ok(RestoreOutcome::Restored));
    assert_eq!((os.active, os.reads, os.sets), (PRIOR, 4, 2));
    assert_eq!(*journal.state.borrow(), JournalState::Closed(id(1)));
    assert_eq!(os.restore(), Err(TransactionError::NoMatchingTransaction));
    assert_eq!(os.apply(), Err(TransactionError::DuplicateOrOlderId));
}

#[test]
fn closed_journal_rejects_older_ids_and_accepts_a_newer_id() {
    let journal = Journal::new(JournalState::Closed(id(2)));
    let mut os = FakeOs::new(&journal, PRIOR);
    assert_eq!(os.apply(), Err(TransactionError::DuplicateOrOlderId));
    assert_eq!(apply(&mut os, Some(&journal), Some(consent(3))), Ok(()));
    assert_eq!(
        restore(&mut os, Some(&journal), id(3)),
        Ok(RestoreOutcome::Restored)
    );
    assert_eq!(*journal.state.borrow(), JournalState::Closed(id(3)));
}

#[test]
fn rejects_missing_consent_noop_missing_journal_and_lock_contention() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    assert_eq!(
        apply(&mut os, Some(&journal), None),
        Err(TransactionError::ConsentRequired)
    );
    let mut noop = consent(1);
    noop.target = noop.expected_active.clone();
    assert_eq!(
        apply(&mut os, Some(&journal), Some(noop)),
        Err(TransactionError::NoChange)
    );
    assert_eq!(
        apply(&mut os, None, Some(consent(1))),
        Err(TransactionError::MissingJournal)
    );
    assert_eq!(
        restore(&mut os, None, id(1)),
        Err(TransactionError::MissingJournal)
    );
    let _guard = journal.try_lock().unwrap();
    assert_eq!(
        os.apply(),
        Err(TransactionError::Journal(JournalError::Busy))
    );
    assert_eq!(
        os.restore(),
        Err(TransactionError::Journal(JournalError::Busy))
    );
    assert_eq!((os.reads, os.sets), (0, 0));
}

#[test]
fn rejects_stale_or_ineligible_inventory_before_any_write() {
    for restoring in [false, true] {
        for (active, installed, ac, battery, error) in [
            (
                OTHER,
                vec![PRIOR, TARGET, OTHER],
                AcState::Online,
                BatteryPresence::Absent,
                TransactionError::ActiveStateChanged,
            ),
            (
                PRIOR,
                vec![PRIOR],
                AcState::Online,
                BatteryPresence::Absent,
                TransactionError::SchemeNotInstalled,
            ),
            (
                TARGET,
                vec![TARGET],
                AcState::Online,
                BatteryPresence::Absent,
                TransactionError::SchemeNotInstalled,
            ),
            (
                PRIOR,
                vec![PRIOR, TARGET],
                AcState::Offline,
                BatteryPresence::Absent,
                TransactionError::UnsafePowerStatus,
            ),
            (
                PRIOR,
                vec![PRIOR, TARGET],
                AcState::Unknown,
                BatteryPresence::Absent,
                TransactionError::UnsafePowerStatus,
            ),
            (
                PRIOR,
                vec![PRIOR, TARGET],
                AcState::Online,
                BatteryPresence::Present,
                TransactionError::UnsafePowerStatus,
            ),
            (
                PRIOR,
                vec![PRIOR, TARGET],
                AcState::Online,
                BatteryPresence::Unknown,
                TransactionError::UnsafePowerStatus,
            ),
            (
                "invalid",
                vec![PRIOR, TARGET],
                AcState::Online,
                BatteryPresence::Absent,
                TransactionError::InvalidSchemeId,
            ),
            (
                PRIOR,
                vec![PRIOR; MAX_SCHEMES as usize + 1],
                AcState::Online,
                BatteryPresence::Absent,
                TransactionError::Inventory(PowerInventoryError::TooManySchemes),
            ),
        ] {
            let state = if restoring {
                recoverable()
            } else {
                JournalState::Empty
            };
            let journal = Journal::new(state.clone());
            let active = if restoring && active == PRIOR {
                TARGET
            } else {
                active
            };
            let mut os = FakeOs::new(&journal, active);
            os.installed = installed;
            os.ac = ac;
            os.battery = battery;
            let result = if restoring {
                os.restore().map(|_| ())
            } else {
                os.apply()
            };
            assert_eq!(result, Err(error));
            assert_eq!(os.sets, 0);
            assert_eq!(*journal.state.borrow(), state);
        }
    }
}

#[test]
fn rejects_journal_load_inventory_and_initial_persistence_failures() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    for error in [
        JournalError::Unavailable,
        JournalError::Invalid,
        JournalError::Io,
    ] {
        journal.load_error.set(Some(error));
        assert_eq!(os.apply(), Err(TransactionError::Journal(error)));
        assert_eq!(os.restore(), Err(TransactionError::Journal(error)));
    }
    assert_eq!(os.reads, 0);
    journal.load_error.set(None);
    os.fail_read = Some(1);
    assert_eq!(os.apply(), Err(TransactionError::Inventory(UNAVAILABLE)));
    journal.store_error.set(Some(JournalError::Io));
    assert_eq!(os.apply(), Err(TransactionError::Journal(JournalError::Io)));
    assert_eq!(*journal.state.borrow(), JournalState::Empty);
    assert_eq!(os.sets, 0);
}

#[test]
fn visible_pending_after_failed_store_cannot_authorize_reverse_write() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    journal.publish_before_error.set(true);
    journal.store_error.set(Some(JournalError::Io));
    assert_eq!(os.apply(), Err(TransactionError::Journal(JournalError::Io)));
    assert!(matches!(&*journal.state.borrow(), JournalState::Pending(_)));
    assert_eq!(os.sets, 0);

    journal.store_error.set(None);
    os.active = TARGET;
    assert_eq!(os.restore(), Err(TransactionError::RecoveryRequired));
    assert!(matches!(&*journal.state.borrow(), JournalState::Pending(_)));
    assert_eq!((os.active, os.sets), (TARGET, 0));

    os.active = PRIOR;
    assert_eq!(os.restore(), Ok(RestoreOutcome::PriorAlreadyActive));
    assert_eq!(*journal.state.borrow(), JournalState::Closed(id(1)));
    assert_eq!(os.sets, 0);
}

#[test]
fn prior_active_closes_without_target_or_write_eligible_power() {
    for (installed, ac, battery) in [
        (vec![PRIOR], AcState::Online, BatteryPresence::Absent),
        (
            vec![PRIOR, TARGET],
            AcState::Offline,
            BatteryPresence::Present,
        ),
        (vec![PRIOR], AcState::Unknown, BatteryPresence::Unknown),
    ] {
        let journal = Journal::new(recoverable());
        let mut os = FakeOs::new(&journal, PRIOR);
        os.installed = installed;
        os.ac = ac;
        os.battery = battery;
        assert_eq!(os.restore(), Ok(RestoreOutcome::PriorAlreadyActive));
        assert_eq!(*journal.state.borrow(), JournalState::Closed(id(1)));
        assert_eq!(os.sets, 0);
    }
}

#[test]
fn restore_requires_fresh_durability_acknowledgement_before_setter() {
    let journal = Journal::new(recoverable());
    let mut os = FakeOs::new(&journal, TARGET);
    journal.publish_before_error.set(true);
    journal.store_error.set(Some(JournalError::Io));
    assert_eq!(
        os.restore(),
        Err(TransactionError::Journal(JournalError::Io))
    );
    assert_eq!(*journal.state.borrow(), recoverable());
    assert_eq!((os.active, os.sets), (TARGET, 0));

    journal.store_error.set(None);
    assert_eq!(os.restore(), Ok(RestoreOutcome::Restored));
    assert_eq!((os.active, os.sets), (PRIOR, 1));
}

#[test]
fn rejected_apply_consumes_id_only_if_close_succeeds() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    os.behavior = SetBehavior::Reject;
    assert_eq!(
        os.apply(),
        Err(TransactionError::Change(ChangeError::Rejected))
    );
    assert_eq!(os.active, PRIOR);
    assert_eq!(*journal.state.borrow(), JournalState::Closed(id(1)));
}

#[test]
fn failed_close_after_rejected_apply_leaves_recovery_record() {
    let journal = Journal::new(JournalState::Empty);
    let mut os = FakeOs::new(&journal, PRIOR);
    os.behavior = SetBehavior::RejectAndFailClose;
    assert_eq!(os.apply(), Err(TransactionError::Journal(JournalError::Io)));
    assert_eq!(*journal.state.borrow(), JournalState::Pending(record()));
    assert_eq!(os.active, PRIOR);
    journal.fail_close.set(false);
    assert_eq!(os.restore(), Ok(RestoreOutcome::PriorAlreadyActive));
    assert_eq!(os.sets, 1);
}

#[test]
fn uncertain_apply_recovers_after_read_or_write_failure_or_mismatch() {
    for (behavior, fail_read, expected_error, expected_restore) in [
        (
            SetBehavior::FailBeforeWrite,
            None,
            TransactionError::Change(ChangeError::Indeterminate),
            RestoreOutcome::PriorAlreadyActive,
        ),
        (
            SetBehavior::FailAfterWrite,
            None,
            TransactionError::Change(ChangeError::Indeterminate),
            RestoreOutcome::Restored,
        ),
        (
            SetBehavior::Ignore,
            None,
            TransactionError::ReadbackMismatch,
            RestoreOutcome::PriorAlreadyActive,
        ),
        (
            SetBehavior::Normal,
            Some(2),
            TransactionError::Inventory(UNAVAILABLE),
            RestoreOutcome::Restored,
        ),
    ] {
        let journal = Journal::new(JournalState::Empty);
        let mut os = FakeOs::new(&journal, PRIOR);
        os.behavior = behavior;
        os.fail_read = fail_read;
        assert_eq!(os.apply(), Err(expected_error));
        assert_eq!(*journal.state.borrow(), recoverable());
        os.behavior = SetBehavior::Normal;
        assert_eq!(os.restore(), Ok(expected_restore));
        assert_eq!(os.active, PRIOR);
        assert_eq!(*journal.state.borrow(), JournalState::Closed(id(1)));
    }
}

#[test]
fn interrupted_restore_keeps_prior_state_record_and_can_retry() {
    for (behavior, fail_read, expected_error, expected_retry) in [
        (
            SetBehavior::Reject,
            None,
            TransactionError::Change(ChangeError::Rejected),
            RestoreOutcome::Restored,
        ),
        (
            SetBehavior::FailBeforeWrite,
            None,
            TransactionError::Change(ChangeError::Indeterminate),
            RestoreOutcome::Restored,
        ),
        (
            SetBehavior::FailAfterWrite,
            None,
            TransactionError::Change(ChangeError::Indeterminate),
            RestoreOutcome::PriorAlreadyActive,
        ),
        (
            SetBehavior::Ignore,
            None,
            TransactionError::ReadbackMismatch,
            RestoreOutcome::Restored,
        ),
        (
            SetBehavior::Normal,
            Some(1),
            TransactionError::Inventory(UNAVAILABLE),
            RestoreOutcome::Restored,
        ),
        (
            SetBehavior::Normal,
            Some(2),
            TransactionError::Inventory(UNAVAILABLE),
            RestoreOutcome::PriorAlreadyActive,
        ),
    ] {
        let journal = Journal::new(recoverable());
        let mut os = FakeOs::new(&journal, TARGET);
        os.behavior = behavior;
        os.fail_read = fail_read;
        assert_eq!(os.restore(), Err(expected_error));
        assert_eq!(*journal.state.borrow(), recoverable());
        os.behavior = SetBehavior::Normal;
        assert_eq!(os.restore(), Ok(expected_retry));
        assert_eq!(os.active, PRIOR);
    }
}

#[test]
fn failed_restore_completion_retries_without_writing_again() {
    let journal = Journal::new(recoverable());
    let mut os = FakeOs::new(&journal, TARGET);
    journal.fail_close.set(true);
    assert_eq!(
        os.restore(),
        Err(TransactionError::Journal(JournalError::Io))
    );
    assert_eq!(*journal.state.borrow(), recoverable());
    assert_eq!(
        os.restore(),
        Err(TransactionError::Journal(JournalError::Io))
    );
    journal.fail_close.set(false);
    assert_eq!(os.restore(), Ok(RestoreOutcome::PriorAlreadyActive));
    assert_eq!(os.sets, 1);
}

#[test]
fn checks_restore_id_and_validates_serialized_records() {
    let original = recoverable();
    let encoded = serde_json::to_string(&original).unwrap();
    assert_eq!(
        serde_json::from_str::<JournalState>(&encoded).unwrap(),
        original
    );
    for malformed in ["INVALID", "00000000-0000-0000-0000-000000000000"] {
        assert!(serde_json::from_str::<JournalState>(&encoded.replace(TARGET, malformed)).is_err());
    }
    let journal = Journal::new(original);
    let mut os = FakeOs::new(&journal, TARGET);
    assert_eq!(
        restore(&mut os, Some(&journal), id(2)),
        Err(TransactionError::NoMatchingTransaction)
    );
    journal.state.replace(JournalState::Pending(Record {
        id: id(1),
        prior: scheme(PRIOR),
        target: scheme(PRIOR),
    }));
    assert_eq!(os.restore(), Err(TransactionError::InvalidRecord));
    assert_eq!(os.reads, 0);
}
