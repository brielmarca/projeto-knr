# Competitive Boost
Service candidates are opt-in: Fax, MapsBroker, RetailDemo, Spooler and WSearch. Microsoft Windows IoT guidance: https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/optimize/services . This is not blanket guidance for consumer Windows.
## Native acceptance criteria
- Use Windows SCM APIs for inventory and status, no arbitrary shell or registry changes.
- Verify authorization, service dependencies, actual running status and feature use; skip unknown and already stopped services.
- Explicit consent per service; persist original startup mode and running state before temporary stop; verify results and provide rollback. No forced termination, automatic elevation or permanent disable by default.
- Exclude antivirus, updates, audio, network, drivers, Bluetooth, input, anti-cheat and gaming-platform services.
- Optional bundled wallpaper: back up prior wallpaper settings and verify restore; skip unsupported multi-monitor, slideshow or managed configurations.
- Windows VM testing required. Measure background CPU, RAM and frametime before and after; never invent FPS gains.
## Current status
Frontend preview, static wallpaper download and safety policy only. Native apply disabled.

Native read-only inventory now queries the five fixed service names through Windows SCM, using query-status rights only. Browser and unsupported/error states remain unverified. No service mutation or dependency check has been enabled.
