//! Read-only Windows power scheme and system power status inventory.

pub mod transaction;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcState {
    Offline,
    Online,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BatteryPresence {
    Absent,
    Present,
    Unknown,
}

#[derive(Debug, PartialEq, Eq)]
pub struct PowerStatus {
    pub ac: AcState,
    pub battery: BatteryPresence,
    pub battery_percent: Option<u8>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct PowerInventory {
    pub active_scheme: String,
    pub installed_schemes: Vec<String>,
    pub status: PowerStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerInventoryError {
    UnsupportedPlatform,
    WindowsApi { operation: &'static str, code: u32 },
    MissingActiveScheme,
    InvalidSchemeSize { bytes: u32 },
    NilSchemeId,
    TooManySchemes,
}

const MAX_SCHEMES: u32 = 128;

#[cfg(any(windows, test))]
fn format_guid(
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
) -> Result<String, PowerInventoryError> {
    if data1 == 0 && data2 == 0 && data3 == 0 && data4 == [0; 8] {
        return Err(PowerInventoryError::NilSchemeId);
    }
    let [a, b, c, d, e, f, g, h] = data4;
    Ok(format!("{data1:08x}-{data2:04x}-{data3:04x}-{a:02x}{b:02x}-{c:02x}{d:02x}{e:02x}{f:02x}{g:02x}{h:02x}"))
}

#[cfg(any(windows, test))]
fn map_status(ac: u8, battery_flag: u8, percent: u8) -> PowerStatus {
    const NO_BATTERY: u8 = 128;
    // Windows defines four level/charging bits and a separate no-battery value.
    const BATTERY_FLAGS: u8 = 0b1111;

    let ac = match ac {
        0 => AcState::Offline,
        1 => AcState::Online,
        _ => AcState::Unknown,
    };
    let battery = match battery_flag {
        NO_BATTERY => BatteryPresence::Absent,
        flags if flags & !BATTERY_FLAGS == 0 => BatteryPresence::Present,
        _ => BatteryPresence::Unknown,
    };
    PowerStatus {
        ac,
        battery,
        battery_percent: (battery == BatteryPresence::Present && percent <= 100).then_some(percent),
    }
}

#[cfg(any(windows, test))]
fn enumerate_schemes(
    mut read_scheme: impl FnMut(u32) -> Result<Option<String>, PowerInventoryError>,
) -> Result<Vec<String>, PowerInventoryError> {
    let mut schemes = Vec::new();
    // Probe once beyond the capacity to distinguish a full list from truncation.
    for index in 0..MAX_SCHEMES {
        match read_scheme(index)? {
            Some(scheme) => schemes.push(scheme),
            None => return Ok(schemes),
        }
    }
    match read_scheme(MAX_SCHEMES)? {
        None => Ok(schemes),
        Some(_) => Err(PowerInventoryError::TooManySchemes),
    }
}

#[cfg(not(windows))]
pub fn collect_power_inventory() -> Result<PowerInventory, PowerInventoryError> {
    Err(PowerInventoryError::UnsupportedPlatform)
}

#[cfg(windows)]
pub use windows::collect_power_inventory;

#[cfg(windows)]
mod windows {
    use super::*;
    use std::ptr::{null, null_mut};
    use windows_sys::{
        core::GUID,
        Win32::{
            Foundation::{GetLastError, LocalFree, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS},
            System::Power::{
                GetSystemPowerStatus, PowerEnumerate, PowerGetActiveScheme, ACCESS_SCHEME,
                SYSTEM_POWER_STATUS,
            },
        },
    };

    pub fn collect_power_inventory() -> Result<PowerInventory, PowerInventoryError> {
        let active_scheme = read_active_scheme()?;
        let installed_schemes = enumerate_schemes(read_installed_scheme)?;
        let mut status = SYSTEM_POWER_STATUS::default();
        // SAFETY: status is writable storage for one SYSTEM_POWER_STATUS.
        if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
            return Err(PowerInventoryError::WindowsApi {
                operation: "GetSystemPowerStatus",
                code: unsafe { GetLastError() },
            });
        }
        Ok(PowerInventory {
            active_scheme,
            installed_schemes,
            status: map_status(
                status.ACLineStatus,
                status.BatteryFlag,
                status.BatteryLifePercent,
            ),
        })
    }

    fn guid_string(guid: GUID) -> Result<String, PowerInventoryError> {
        format_guid(guid.data1, guid.data2, guid.data3, guid.data4)
    }

    fn read_active_scheme() -> Result<String, PowerInventoryError> {
        let mut raw = null_mut();
        // SAFETY: the optional root key is null and raw is a writable out pointer.
        let code = unsafe { PowerGetActiveScheme(null_mut(), &mut raw) };
        if code != ERROR_SUCCESS {
            return Err(PowerInventoryError::WindowsApi {
                operation: "PowerGetActiveScheme",
                code,
            });
        }
        if raw.is_null() {
            return Err(PowerInventoryError::MissingActiveScheme);
        }
        // SAFETY: on success Windows returns one allocated GUID. Copy it before
        // releasing the allocation with its documented deallocator.
        let guid = unsafe { raw.read() };
        if !unsafe { LocalFree(raw.cast()) }.is_null() {
            return Err(PowerInventoryError::WindowsApi {
                operation: "LocalFree",
                code: unsafe { GetLastError() },
            });
        }
        guid_string(guid)
    }

    fn read_installed_scheme(index: u32) -> Result<Option<String>, PowerInventoryError> {
        let mut guid = GUID::from_u128(0);
        let mut size = size_of::<GUID>() as u32;
        // SAFETY: ACCESS_SCHEME takes null filter pointers. The output buffer is
        // aligned and sized for a GUID, and size is reset to capacity for each call.
        let code = unsafe {
            PowerEnumerate(
                null_mut(),
                null(),
                null(),
                ACCESS_SCHEME,
                index,
                (&mut guid as *mut GUID).cast(),
                &mut size,
            )
        };
        match code {
            ERROR_NO_MORE_ITEMS => Ok(None),
            ERROR_SUCCESS if size == size_of::<GUID>() as u32 => guid_string(guid).map(Some),
            ERROR_SUCCESS => Err(PowerInventoryError::InvalidSchemeSize { bytes: size }),
            code => Err(PowerInventoryError::WindowsApi {
                operation: "PowerEnumerate",
                code,
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_guid_fields_in_canonical_order() {
        assert_eq!(
            format_guid(
                0x0012_abcd,
                0x0345,
                0x0678,
                [0, 0x90, 1, 2, 3, 4, 0xef, 0xff]
            ),
            Ok("0012abcd-0345-0678-0090-01020304efff".to_owned())
        );
    }

    #[test]
    fn rejects_nil_scheme_guid() {
        assert_eq!(
            format_guid(0, 0, 0, [0; 8]),
            Err(PowerInventoryError::NilSchemeId)
        );
    }

    #[test]
    fn maps_ac_and_battery_independently() {
        assert_eq!(
            map_status(0, 2, 0),
            PowerStatus {
                ac: AcState::Offline,
                battery: BatteryPresence::Present,
                battery_percent: Some(0),
            }
        );
        assert_eq!(
            map_status(1, 128, 50),
            PowerStatus {
                ac: AcState::Online,
                battery: BatteryPresence::Absent,
                battery_percent: None,
            }
        );
        assert_eq!(map_status(255, 255, 255).battery, BatteryPresence::Unknown);
        assert_eq!(map_status(255, 255, 255).ac, AcState::Unknown);
        assert_eq!(map_status(2, 16, 101).battery, BatteryPresence::Unknown);
        assert_eq!(map_status(2, 16, 101).battery_percent, None);
        assert_eq!(map_status(1, 8, 100).battery_percent, Some(100));
    }

    #[test]
    fn accepts_exact_limit_and_rejects_overflow() {
        let full = enumerate_schemes(|index| Ok((index < MAX_SCHEMES).then(String::new)));
        assert_eq!(full.unwrap().len(), MAX_SCHEMES as usize);

        let mut calls = 0;
        let excess = enumerate_schemes(|_| {
            calls += 1;
            Ok(Some(String::new()))
        });
        assert_eq!(excess, Err(PowerInventoryError::TooManySchemes));
        assert_eq!(calls, MAX_SCHEMES + 1);
    }

    #[test]
    fn stops_on_end_or_unexpected_error() {
        let mut calls = 0;
        assert_eq!(
            enumerate_schemes(|_| {
                calls += 1;
                Ok(None)
            }),
            Ok(Vec::new())
        );
        assert_eq!(calls, 1);
        let error = PowerInventoryError::WindowsApi {
            operation: "PowerEnumerate",
            code: 5,
        };
        assert_eq!(
            enumerate_schemes(|index| if index == 0 {
                Ok(Some(String::new()))
            } else {
                Err(error)
            }),
            Err(error)
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn inventory_is_unavailable_on_unsupported_platforms() {
        assert_eq!(
            collect_power_inventory(),
            Err(PowerInventoryError::UnsupportedPlatform)
        );
    }
}
