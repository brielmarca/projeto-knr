//! Read-only Service Control Manager inventory. No stop/start/configuration rights.
use serde::Serialize;

pub const CANDIDATE_IDS: [&str; 5] = ["Fax", "MapsBroker", "RetailDemo", "Spooler", "WSearch"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ServiceState {
    Running,
    Stopped,
    Paused,
    Transitioning,
    NotInstalled,
    AccessDenied,
    Unknown,
}

#[derive(Debug, Serialize)]
pub struct ServiceObservation {
    pub id: &'static str,
    pub state: ServiceState,
}

#[cfg(any(windows, test))]
fn state_from_code(code: u32) -> ServiceState {
    match code {
        1 => ServiceState::Stopped,
        4 => ServiceState::Running,
        7 => ServiceState::Paused,
        2 | 3 | 5 | 6 => ServiceState::Transitioning,
        _ => ServiceState::Unknown,
    }
}

#[cfg(not(windows))]
pub fn collect_candidates() -> Option<Vec<ServiceObservation>> {
    None
}

#[cfg(windows)]
pub fn collect_candidates() -> Option<Vec<ServiceObservation>> {
    use std::{
        mem::{size_of, zeroed},
        ptr::null,
    };
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_ACCESS_DENIED, ERROR_SERVICE_DOES_NOT_EXIST},
        System::Services::{
            CloseServiceHandle, OpenSCManagerW, OpenServiceW, QueryServiceStatusEx, SC_HANDLE,
            SC_MANAGER_CONNECT, SC_STATUS_PROCESS_INFO, SERVICE_QUERY_STATUS,
            SERVICE_STATUS_PROCESS,
        },
    };

    struct Handle(SC_HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                CloseServiceHandle(self.0);
            }
        }
    }
    fn error_state(code: u32) -> ServiceState {
        match code {
            ERROR_SERVICE_DOES_NOT_EXIST => ServiceState::NotInstalled,
            ERROR_ACCESS_DENIED => ServiceState::AccessDenied,
            _ => ServiceState::Unknown,
        }
    }

    let raw = unsafe { OpenSCManagerW(null(), null(), SC_MANAGER_CONNECT) };
    if raw.is_null() {
        return None;
    }
    let manager = Handle(raw);
    let result = CANDIDATE_IDS
        .iter()
        .map(|&id| {
            let name: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
            let raw = unsafe { OpenServiceW(manager.0, name.as_ptr(), SERVICE_QUERY_STATUS) };
            let state = if raw.is_null() {
                error_state(unsafe { GetLastError() })
            } else {
                let service = Handle(raw);
                let mut status: SERVICE_STATUS_PROCESS = unsafe { zeroed() };
                let mut needed = 0;
                let ok = unsafe {
                    QueryServiceStatusEx(
                        service.0,
                        SC_STATUS_PROCESS_INFO,
                        (&mut status as *mut SERVICE_STATUS_PROCESS).cast(),
                        size_of::<SERVICE_STATUS_PROCESS>() as u32,
                        &mut needed,
                    )
                };
                if ok != 0 {
                    state_from_code(status.dwCurrentState)
                } else {
                    error_state(unsafe { GetLastError() })
                }
            };
            ServiceObservation { id, state }
        })
        .collect();
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn maps_scm_states_and_unknown() {
        assert_eq!(state_from_code(1), ServiceState::Stopped);
        assert_eq!(state_from_code(4), ServiceState::Running);
        assert_eq!(state_from_code(7), ServiceState::Paused);
        for n in [2, 3, 5, 6] {
            assert_eq!(state_from_code(n), ServiceState::Transitioning);
        }
        for n in [0, 8, u32::MAX] {
            assert_eq!(state_from_code(n), ServiceState::Unknown);
        }
    }
    #[test]
    fn fixed_allowlist_excludes_critical_services() {
        assert_eq!(CANDIDATE_IDS.len(), 5);
        for protected in ["WinDefend", "wuauserv", "vgc", "Dhcp"] {
            assert!(!CANDIDATE_IDS.contains(&protected));
        }
    }
    #[cfg(not(windows))]
    #[test]
    fn unsupported_platform_never_fabricates() {
        assert!(collect_candidates().is_none());
    }
    #[cfg(windows)]
    #[test]
    fn windows_inventory_is_bounded_and_matches_allowlist() {
        if let Some(rows) = collect_candidates() {
            assert_eq!(rows.iter().map(|r| r.id).collect::<Vec<_>>(), CANDIDATE_IDS);
        }
    }
}
