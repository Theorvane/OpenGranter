# Configuration copy rendering verification

Actual Orca embedded-browser captures on December 1, 2026 use the production panel, stylesheet and CSP served by `test/owned-configuration-browser-fixture.ts`. All responses are synthetic local fixtures: no authentication, live provider calls, database writes, deployment or runtime readiness is established.

Run the fixture on Node22 and open its printed loopback URL. Read revision 1, choose **Copy revision 1 to draft**, review priorities/consent, and save. The source uses direct and OpenRouter destinations with stable candidate IDs and priorities 0/10.

- [Desktop source label](../../../test/fixtures/owned-configuration-copy/desktop-source.png), 1440×800: source revision, consent reset and immutable save boundary.
- [Mobile source label](../../../test/fixtures/owned-configuration-copy/mobile-source.png), 360×800: complete wrapping with no horizontal overflow.
- [Mobile candidates](../../../test/fixtures/owned-configuration-copy/mobile-candidates.png), 360×800: exact direct/OpenRouter IDs, destinations and priorities; disabled Jev and separate consent.
- [Explicit re-consent](../../../test/fixtures/owned-configuration-copy/mobile-consent.png), 390×800: consent recorded locally while Jev remains disabled; save and cancel remain separate controls.
- [Saved acknowledgement](../../../test/fixtures/owned-configuration-copy/mobile-saved.png), 390×800: source label erased, publication authority absent pending a fresh read.
- [Blocked copy](../../../test/fixtures/owned-configuration-copy/desktop-blocked.png), 1280×800, `?mode=copy-blocked`: missing current mappings clear the entire attempted draft and focus the alert; no save control.
- [Denied discovery](../../../test/fixtures/owned-configuration-copy/mobile-denied.png), 390×800, `?mode=registration-denied`: 403 erases private data and all controls.
- [Unconfirmed save](../../../test/fixtures/owned-configuration-copy/mobile-unconfirmed.png), 360×800, `?mode=save-unavailable`: focused fixed alert, cleared source/draft/choices, cancel only and no retry.

All eight captures were visually inspected. Measurements confirmed width/scrollWidth 1440/1440, 360/360 and 390/390, mobile buttons at least 44px high, no inline style attributes or synthetic credential references in DOM text, empty local/session storage, and focused status/alert completion. Browser console was empty during the normal copy/re-consent/save flow. Controls are native labeled inputs/buttons/fieldsets. Attempted Enter submission through the embedded browser did not dispatch; browser keyboard acceptance is therefore not claimed beyond the existing automated keydown tests. These are sampled rendering checks, not an assistive-technology audit or installed-product certification.

## Independent-review collision remediation

The additional synthetic `?mode=copy-collision` fixture contains copied routes `second`/alias `first` and `route-1`/alias `third`, plus approved alias `second`. Adding that alias allocated `route-2` without changing either copied ID. Native consent activation affected only the new route (DOM inspection: false/false/true); removing it preserved both copied routes. Re-adding and saving succeeded with all three distinct ID/alias pairs and a normal unpublished revision acknowledgement, no displayed reference, width/scrollWidth 390/390 and no browser console entries.

- [Isolated new-route consent and controls](../../../test/fixtures/owned-configuration-copy/mobile-collision-consent.png), 390×800.
- [Successful collision-case save](../../../test/fixtures/owned-configuration-copy/mobile-collision-saved.png), 390×800.

Both additional captures were visually inspected. These observations and the three RED/GREEN automated regressions verify the review fix; the earlier eight captures remain evidence for the original copy flow.
