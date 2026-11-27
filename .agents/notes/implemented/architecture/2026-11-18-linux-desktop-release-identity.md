# Agent Note: Linux desktop release identity

Status: implemented

English | [中文](2026-11-18-linux-desktop-release-identity.zh.md)

Extends the [desktop packaging and update decision](2026-08-25-electron-desktop-packaging-and-updates.md) with the Linux target's release and command-installation identity.

## Problem

Linux desktop support must keep every feature the macOS and Windows builds have: the same update channels, publication pipeline, terminal command, and background behavior. Linux package formats split that surface in two: an AppImage carries its own differential update data, a deb installs into a fixed tree, and Linux signs neither artifact. The CLI launcher must also resolve a packaged CLI entry whose AppImage mount path exists only while the AppImage runs.

## Decision

One `linux-x64` release produces an AppImage and a deb in one packaging run. The AppImage is the update payload and the fixed website installer: `AppImageUpdater` reads the differential block map embedded in the artifact, so packaging retains and uploads no separate block map file, and the deb shares the binary prefix as a versioned download without an update feed. Feed names follow electron-updater's Linux convention (`nightly-linux.yml`, `stable-linux.yml`), and pipeline file naming pins `linux-x64` through a `linux.artifactName` override because electron-builder expands `${arch}` to `x86_64` and `amd64` for these targets.

Publication qualification records `released` for Linux: the value names a release-mode build that carries no platform signature, replaces the Windows `signed` and macOS `notarized` proof, and is accepted by routing, publication, and the website installer through one expected-qualification helper. Unsigned debug builds keep the shared `unsigned` qualification and stay unpublishable.

The Linux terminal command generates its launcher at install time instead of shipping one. The generated `~/.local/share/deepseek-harness/cli/dsh` embeds the running install's executable and hands the invocation to the application with a `--dsh-cli` marker; the main process dispatches its packaged CLI entry in node mode itself before any instance lock or profile lifecycle begins. Running the CLI through the main process also survives the AppImage launcher script's user-namespace probe: where that probe fails, as on stock Ubuntu, AppRun prepends `--no-sandbox` to the GUI launch, and a launcher that re-executed the binary in node mode would receive a flag node mode rejects. `~/.local/bin/dsh` links to the generated launcher through the shared receipt and backup installation flow, repair regenerates it after the application moves, and removing the command deletes the generated file. Because an AppImage update replaces the versioned file the launcher embeds, every AppImage start refreshes the generated launcher before profile recovery, so the command keeps working across updates without a manual repair. Desktop shortcuts run scoped interception on Linux as on macOS and Windows, and the Linux shell hides to a tray with the same background-close confirmation as Windows.

## Ownership

- `apps/desktop/scripts/electron-builder-config.mjs` owns target selection, artifact naming, and the desktop entry.
- `apps/desktop-publisher/src/desktop-auto-update-environment.mjs` owns feed naming and the fixed installer name.
- `apps/desktop-publisher/src/desktop-publish-qualification.mjs` owns per-target expected qualification.
- `apps/desktop/src/command-launcher.ts` owns generated launcher content and location; `apps/desktop/src/cli-request.ts` owns the main-process CLI dispatch.

## Alternatives considered

Producing an AppImage-only release keeps one install format but drops deb users who install through their package manager; the pair ships from one run at no pipeline cost. Uploading the emitted sidecar block map like Windows would waste storage — the AppImage embeds the same data — and would misstate the updater contract. Treating a Linux release as `unsigned` qualification would conflate debug builds with releasable ones, so the dedicated `released` value names the actual property. Shipping a fixed launcher inside the AppImage cannot work: the squashfs mount path exists only while the AppImage runs, so the launcher must live outside the install and resolve the running layout at invocation time.

## Consequences

Linux publication needs no signing configuration; the qualification check verifies the AppImage artifact type on a Linux host instead of credentials. Deb installs report no update source rather than pretending to auto-update; the updater gate requires the running AppImage. The generated CLI launcher depends on the application accepting its `--dsh-cli` marker, and on systems where AppRun prepends `--no-sandbox` the GUI runs without the Chromium sandbox; the CLI child spawns directly from the running binary, so no sandbox flag reaches it. The `linux.artifactName` override must keep the `linux-x64` spelling every pipeline stage expects.
