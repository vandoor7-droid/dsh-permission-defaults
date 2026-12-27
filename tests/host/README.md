# Isolated DSH host acceptance

Run from a disposable QA directory, never the desktop production profile. Use Node >=24.22.3 (we used 24.22.3 on Windows) and pnpm 10.33.0 on PATH. Install the exact test-driver dependencies with `pnpm --dir tests/host install --frozen-lockfile`. Provide a Chromium executable and official host installs under `<hosts>/<version>/node_modules/@deepseek-ai/dsh` (exact versions below; `pnpm add @deepseek-ai/dsh@<version>` in each isolated host directory). The runner verifies the host CLI version itself and installs the candidate tarball using the host's real `dsh plugin` entry point. No real API model keys are passed; the isolated HTTP probe rejects any model request, and external browser requests are intercepted. Use a fresh lab root and dedicated pnpm store.

```sh
node tests/host/run.mjs --root <lab-dir> --hosts <host-installs> --store <pnpm-store> --tarball <candidate.tgz> --plugin-version 0.2.4 --browser <chromium-path> --version 0.4.0-rc.1 --scenario configure --repeats 3
```

- `configure`: real settings menu and selectors, persisted config readback, only plugin-owned config changes, new root defaults read-only/on then workspace-write/off; prior session unchanged; validate live/list projections and durable JSONL events.
- `baseline --kind panel --preset read-only --team on`: real workspace panel/new-session click and live Agent Teams menu, plus RPC-created session and durable permission/team events.
- `baseline --kind conflict --preset workspace-write --team on`: official default preset read-only while workspace-write matches the unpinned default; verify the pinned session is reconciled.
- `baseline --kind nativeOn --preset auto --team off`: override the official default-enabled team flag and use official auto-review.
- `baseline --kind control`: official host only, no plugin installation; supports attribution of host-side startup failures.
- Versions: 0.2.2-rc.5, 0.3.0-rc.4, 0.3.0-rc.5, 0.4.0-alpha.1, 0.4.0-rc.1.

The host runner uses a six-second initial startup settle, requires 1.8 seconds of stable settings rows, records bounded settings reopens if the official view unmounts during startup, and reopens the real settings view if official profile reload closes it after a write. The control uses the actual official row title (not the plugin replacement title). It still fails the test on any host stderr, SlotAssemblyError, console error, browser runtime exception, or model/external browser request. Keep failed initial attempts as evidence; do not declare a successful retry to erase a prior failure.

Historical 0.4.0-alpha.1 needs a second, separately recorded host fixture. The official package's semver ranges now permit incompatible transitive Cordis alpha.4 packages; the alpha.4 timer registers `std:timer` whereas the host HMR injects `timer`. Pin the historical values in this fixture only: `@deepseek-ai/cordis=4.2.2-alpha.3`, `@deepseek-ai/cordis-plugin-group/include/loader=1.2.2-alpha.3`, `@deepseek-ai/cordis-plugin-timer=1.3.2-alpha.3`, `@deepseek-ai/schemastery=3.20.2-alpha.3` (`pnpm.overrides` in a dedicated host install). Also run the newly resolved host as-is and retain warning/failure evidence; never silently replace actual user packages or hide errors.
