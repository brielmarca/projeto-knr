# Flaivor Liquid Glass
## Research and design
- Apple materials: https://developer.apple.com/design/human-interface-guidelines/materials — distinct floating control layer, accessibility alternatives.
- https://github.com/nordify/css-liquid-glass — MIT demo, live backdrop SVG displacement and rim lighting.
- https://github.com/dpawlikowski/liquid-glass — MIT CSS/SVG approach, duplicated scene; not imported.
- https://github.com/ZeroxyDev/liquid-glass-js — interactive optics, not imported.
- https://v2.tauri.app/reference/config/ — transparent window effects; Apple's native Liquid Glass is macOS-only. Windows 11 Mica and Windows 10/11 Acrylic are separate materials. Acrylic has resize/drag performance caveats.
## Implementation
Original static PNG edge maps and SVG filter definitions; no upstream source copied, dependencies installed, canvas loops, animated turbulence, DOM clones or WebGL. Limit backdrop refraction to navigation and modal surfaces. Lightweight mode disables blur and refraction, saves preference locally; forced colors, increased contrast and reduced transparency override effects. CSS fallback remains for unsupported engines. The maps are local assets under the existing CSP.
## Windows validation
Default Tauri window config remains unchanged. The browser test does not prove WebView2 GPU rendering or desktop-native transparency. On a Windows VM, evaluate Mica Light using transparent:true and windowEffects.effects:[micaLight] in a temporary config (Windows 11 only); expose the backdrop with a safe tinted content layer and test unsupported versions, high contrast, minimized CPU/GPU, resizing and focus. Avoid global Acrylic or new window privileges until measured. Compare GPU/compositor usage and actual frametimes against Lightweight mode. No FPS benefit is claimed.

An opt-in overlay config is provided at src-tauri/tauri.mica-preview.conf.json. On a Windows 11 development machine, run from the repository root:

    npm run desktop:dev -- --config src-tauri/tauri.mica-preview.conf.json

The preview keeps the original window label, dimensions, native decorations, IPC capability and CSP. It uses Vite mode mica-preview to expose a partially translucent content tint, and only in Tauri. This preview is NOT the default installer configuration and has not been run on Windows. Do not distribute it until OS validation.
