# Evil DM's Tiny Hut — Owlbear Rodeo Extension

Multi-dice D&D presets, per-group damage-type breakdowns, D&D Beyond PDF character sheet roller, and transparent full-screen 3D battlemap dice built natively for **Owlbear Rodeo 2.x**.

## Highlights
* **Multi-Dice Presets with Damage Types:** Combine multiple die types and damage tags in a single attack (e.g., `1d8 Slashing + 2d8 Radiant + 4`). Includes 1-click **Hit (`Normal` / `Adv` / `Dis`)**, **Dmg**, **Crit** (Standard 5e Double Dice or Crunchy Crit), and **Roll All** (auto-crits on Nat 20).
* **Transparent 3D Map Dice Overlay:** Uses Owlbear Rodeo's `background_url` (`/background`) + `OBR.modal.open({ fullScreen: true, hideBackdrop: true, hidePaper: true, disablePointerEvents: true })` so deterministic 3D Three.js dice tumble directly across the battlemap without blocking clicks — even when players have the popover closed.
* **Custom 3D Dice & Thai Banter:** 10 colors, 14 3D textures (`Dragon`, `Inferno`, `Galaxy`, `Necromancer`, etc.), and Thai Nat 20 / Nat 1 splash banter synced across the room.
* **Mixed-Dice Quick Pool & PDF Sheet:** Stack `d20`–`d100` + modifier in one throw, or import a D&D Beyond PDF sheet for clickable checks, saving throws, skills, and weapon presets.
* **GM Secret Rolls & Zero-Login Storage:** Toggle private GM rolls anytime; presets, sheet, and dice style persist locally with 1-click JSON export/import.

## Add to Owlbear Rodeo
In **Owlbear Rodeo → Profile → Extensions → Add Custom Extension**, paste:
```text
https://<your-vercel-domain>/manifest.json
```
