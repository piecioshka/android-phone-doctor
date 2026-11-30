# Memory

Facts about THIS repository: architecture, traps, decisions that the code and git history do not already state. Facts about the user, or preferences that span projects, belong in the shared memory file instead.

## Rules

- One fact per bullet, format: `- [YYYY-MM-DD] [category] fact`
- Categories: `project`, `reference`, `preference`
- Check for an existing entry before adding one, update instead of duplicating
- Delete a fact once it stops being true
- Newest entries first

## Facts

- [2026-11-08] [reference] Diagnosing a USB-C device on macOS 26 without extra tools: `ioreg -r -c IOPortTransportStateCC -l -w0` shows the PD identity of the partner (`Metadata` with `Vendor ID (SOP)`) and of the cable (child `SOP'`, key `Vendor ID`) even when `ioreg -p IOUSB` is empty; `IOPortTransportStateUSB2` has `Active`, `AuthorizationStatusDescription` and `TRM_ProfileDescription` (the "Allow accessories to connect" setting). History: `log show --predicate 'process == "kernel" AND eventMessage CONTAINS "setActive"'`. MTP via `libmtp`: the storage root is `0xFFFFFFFF`, and `parent = 0` returns the whole storage recursively.
