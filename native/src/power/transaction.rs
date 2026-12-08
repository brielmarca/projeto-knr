//! Power-plan transaction policy. This module has no production OS or journal adapter.

use super::{AcState, BatteryPresence, PowerInventory, PowerInventoryError, MAX_SCHEMES};
use serde::{Deserialize, Serialize};
use std::num::NonZeroU64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct SchemeId(String);

impl TryFrom<String> for SchemeId {
    type Error = TransactionError;

    fn try_from(id: String) -> Result<Self, Self::Error> {
        if id.len() != 36
            || !id.bytes().enumerate().all(|(index, byte)| match index {
                8 | 13 | 18 | 23 => byte == b'-',
                _ => matches!(byte, b'0'..=b'9' | b'a'..=b'f'),
            })
            || id == "00000000-0000-0000-0000-000000000000"
        {
            return Err(TransactionError::InvalidSchemeId);
        }
        Ok(Self(id))
    }
}

impl SchemeId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Construct only after the user approves this exact transaction and scheme pair.
#[derive(Debug)]
pub struct ApplyConsent {
    pub id: NonZeroU64,
    pub expected_active: SchemeId,
    pub target: SchemeId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Record {
    pub id: NonZeroU64,
    pub prior: SchemeId,
    pub target: SchemeId,
}

/// One machine-local journal slot. Persist using an explicitly versioned envelope.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum JournalState {
    Empty,
    Closed(NonZeroU64),
    /// Apply intent. Its visibility gives no evidence that the setter ran.
    Pending(Record),
    /// The apply setter reported success or an indeterminate result.
    Recoverable(Record),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JournalError {
    Busy,
    Unavailable,
    Invalid,
    Io,
}

pub trait PowerJournal {
    /// Acquire exclusive machine-wide ownership across threads and processes.
    /// A second acquisition must fail with Busy. Release on guard drop.
    fn try_lock(&self) -> Result<Box<dyn LockedJournal + '_>, JournalError>;
}

pub trait LockedJournal {
    /// Fail on a missing, unreadable, corrupt or incompatible journal.
    /// Empty denotes an explicitly provisioned and initialized journal.
    fn load(&mut self) -> Result<JournalState, JournalError>;

    /// Atomically replace the state and acknowledge only after crash-durable
    /// persistence. On error, a later load must see the old or new state,
    /// or fail closed. Hold the lock across OS calls and readback.
    fn store(&mut self, state: &JournalState) -> Result<(), JournalError>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChangeError {
    /// Preconditions failed without attempting a write.
    Rejected,
    /// A write may have happened. Keep the recovery record.
    Indeterminate,
}

pub trait PowerAdapter {
    fn inventory(&mut self) -> Result<PowerInventory, PowerInventoryError>;

    /// Immediately before setting, enforce active == expected, both GUIDs
    /// installed, and known AC online with no battery. Return Rejected only
    /// if no write was attempted. A real adapter needs isolated Windows validation.
    fn compare_and_set(
        &mut self,
        expected: &SchemeId,
        target: &SchemeId,
    ) -> Result<(), ChangeError>;
}

#[derive(Debug, PartialEq, Eq)]
pub enum TransactionError {
    ConsentRequired,
    MissingJournal,
    Journal(JournalError),
    PendingTransaction,
    RecoveryRequired,
    DuplicateOrOlderId,
    NoMatchingTransaction,
    InvalidRecord,
    InvalidSchemeId,
    NoChange,
    Inventory(PowerInventoryError),
    UnsafePowerStatus,
    SchemeNotInstalled,
    ActiveStateChanged,
    Change(ChangeError),
    ReadbackMismatch,
}

impl std::fmt::Display for TransactionError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{self:?}")
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum RestoreOutcome {
    Restored,
    PriorAlreadyActive,
}

/// Apply at most one change. A verified apply leaves the record open for restore.
pub fn apply(
    os: &mut impl PowerAdapter,
    journal: Option<&dyn PowerJournal>,
    consent: Option<ApplyConsent>,
) -> Result<(), TransactionError> {
    let consent = consent.ok_or(TransactionError::ConsentRequired)?;
    if consent.expected_active == consent.target {
        return Err(TransactionError::NoChange);
    }
    let mut journal = lock(journal)?;
    match journal.load().map_err(TransactionError::Journal)? {
        JournalState::Pending(_) | JournalState::Recoverable(_) => {
            return Err(TransactionError::PendingTransaction);
        }
        JournalState::Closed(id) if id >= consent.id => {
            return Err(TransactionError::DuplicateOrOlderId);
        }
        _ => {}
    }

    let record = Record {
        id: consent.id,
        prior: consent.expected_active,
        target: consent.target,
    };
    let inventory = os.inventory().map_err(TransactionError::Inventory)?;
    let current = active_scheme(&inventory)?;
    check_write_eligibility(&inventory, &current, &record)?;
    if current != record.prior {
        return Err(TransactionError::ActiveStateChanged);
    }
    journal
        .store(&JournalState::Pending(record.clone()))
        .map_err(TransactionError::Journal)?;

    let change = os.compare_and_set(&record.prior, &record.target);
    if change == Err(ChangeError::Rejected) {
        close(&mut *journal, record.id)?;
        return Err(TransactionError::Change(ChangeError::Rejected));
    }

    let target = record.target.clone();
    journal
        .store(&JournalState::Recoverable(record))
        .map_err(TransactionError::Journal)?;
    change.map_err(TransactionError::Change)?;
    verify_active(os, &target)
}

/// Restore a matching open transaction on explicit request. Consume the ID
/// only after observing the prior plan, including after an interrupted restore.
pub fn restore(
    os: &mut impl PowerAdapter,
    journal: Option<&dyn PowerJournal>,
    id: NonZeroU64,
) -> Result<RestoreOutcome, TransactionError> {
    let mut journal = lock(journal)?;
    let (record, recoverable) = match journal.load().map_err(TransactionError::Journal)? {
        JournalState::Pending(record) if record.id == id => (record, false),
        JournalState::Recoverable(record) if record.id == id => (record, true),
        _ => return Err(TransactionError::NoMatchingTransaction),
    };
    if record.prior == record.target {
        return Err(TransactionError::InvalidRecord);
    }
    let inventory = os.inventory().map_err(TransactionError::Inventory)?;
    let current = active_scheme(&inventory)?;
    if current == record.prior {
        close(&mut *journal, id)?;
        return Ok(RestoreOutcome::PriorAlreadyActive);
    }
    if current != record.target {
        return Err(TransactionError::ActiveStateChanged);
    }
    if !recoverable {
        return Err(TransactionError::RecoveryRequired);
    }
    check_write_eligibility(&inventory, &current, &record)?;
    journal
        .store(&JournalState::Recoverable(record.clone()))
        .map_err(TransactionError::Journal)?;
    os.compare_and_set(&record.target, &record.prior)
        .map_err(TransactionError::Change)?;
    verify_active(os, &record.prior)?;
    close(&mut *journal, id)?;
    Ok(RestoreOutcome::Restored)
}

fn lock(
    journal: Option<&dyn PowerJournal>,
) -> Result<Box<dyn LockedJournal + '_>, TransactionError> {
    journal
        .ok_or(TransactionError::MissingJournal)?
        .try_lock()
        .map_err(TransactionError::Journal)
}

fn close(journal: &mut dyn LockedJournal, id: NonZeroU64) -> Result<(), TransactionError> {
    journal
        .store(&JournalState::Closed(id))
        .map_err(TransactionError::Journal)
}

fn active_scheme(inventory: &PowerInventory) -> Result<SchemeId, TransactionError> {
    if inventory.installed_schemes.len() > MAX_SCHEMES as usize {
        return Err(TransactionError::Inventory(
            PowerInventoryError::TooManySchemes,
        ));
    }
    SchemeId::try_from(inventory.active_scheme.clone())
}

fn check_write_eligibility(
    inventory: &PowerInventory,
    active: &SchemeId,
    record: &Record,
) -> Result<(), TransactionError> {
    if inventory.status.ac != AcState::Online
        || inventory.status.battery != BatteryPresence::Absent
        || inventory.status.battery_percent.is_some()
    {
        return Err(TransactionError::UnsafePowerStatus);
    }
    for scheme in [active, &record.prior, &record.target] {
        if !inventory
            .installed_schemes
            .iter()
            .any(|id| id == scheme.as_str())
        {
            return Err(TransactionError::SchemeNotInstalled);
        }
    }
    Ok(())
}

fn verify_active(os: &mut impl PowerAdapter, expected: &SchemeId) -> Result<(), TransactionError> {
    let inventory = os.inventory().map_err(TransactionError::Inventory)?;
    if inventory.active_scheme != expected.as_str() {
        return Err(TransactionError::ReadbackMismatch);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
