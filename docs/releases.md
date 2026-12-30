# OpenHexes release workflow

Use [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow) with one stable branch and a temporary beta branch while a version is being tested.

- Keep `main` releasable. Deploy public clients from a verified release commit and keep its version tag and existing invitation URLs.
- Use `beta/<version>` for the active TestFlight candidate. If an earlier release is queued, branch from its exact source and open a draft pull request against that branch. Retarget to main after the dependency merges. Never rewrite a submitted release or use a beta as the public default.
- Use short feature branches for independent changes. Merge reviewed changes into the beta through pull requests. Run repository checks, iPhone simulator tests and the Android smoke test for changes to shared code. Verify older room clients can still join and reconnect.
- When the candidate is ready, review its diff and checks against main. Merge in dependency order and retire the temporary branch when nothing depends on it. Only create the public version tag after confirming the intended release commit.

## Internal iPhone builds

For a layout playtest, add `OPENHEXES_LAYOUT_PREVIEWS=YES` to the simulator build and internal-only archive commands. Home → Layouts opens an offline gallery. Choose a scene, switch designs with the arrows, then tap the design name and Done to leave. Keep the regular app icon and bundle ID. The default build omits the gallery and `PreviewMatches.json`. Verify both builds before uploading.

Regenerate the gallery fixtures from the repository root with `node ios/preview/sample-matches.mjs > ios/OpenHexes/PreviewMatches.json`. The Waiting scene includes a 24-character player name.

1. Check App Store Connect and the release queue for every reserved build number. Set a new marketing version for a new train and increment the build number for every upload. Rebuild the iPhone runtime, check it into Git, and test the exact commit.
2. Archive Release with the current App Store SDK and a matching distribution profile. Keep credentials outside the repository. For manual signing, copy `ios/TestFlight.plist` to a private directory and supply signingStyle, teamID, signingCertificate and provisioningProfiles there. Preserve the internal-only flag and the checked-in version and build number.
3. Verify bundle ID, version, build number, embedded profile, entitlements, nested signatures and runtime hash. Record commit, archive and package digests privately. Validate with Apple before upload.
4. Upload only once. Wait for processing, confirm encryption answers against the actual binary, write the test notes and assign only the approved internal group. Verify the group, build and tester state. Record the tested commit for each build.
5. Internal-only builds cannot go to customers. Create a separately numbered distribution build from the accepted revision, repeat the checks and coordinate the release with compatible services and clients. Keep the existing public build and archives available for recovery.

## Turn alerts

Before enabling alerts, complete the [room server prerequisites](../server/README.md#optional-iphone-turn-notifications). Check that changing the App ID will not invalidate a profile still required for a queued upload. For a push-enabled build, set `OPENHEXES_PUSH_ENTITLEMENTS=OpenHexes/OpenHexes.entitlements` and append `OPENHEXES_PUSH` to `SWIFT_ACTIVE_COMPILATION_CONDITIONS`. Verify the exported production push entitlement on device. With both settings absent, the app does not register or offer the toggle.

See [Apple’s internal testing guide](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/) and [App ID capability changes](https://developer.apple.com/help/account/identifiers/enable-app-capabilities/).
