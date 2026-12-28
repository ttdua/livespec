## 1. Remove the channels outside the page

Blocked by: none

- [ ] 1.1 Add the notification call guard with its detector tests; it fails on the current code
- [ ] 1.2 Remove the desktop service, its notifiers, the system problem feed and their wiring
- [ ] 1.3 Remove the browser notifications, the newly-waiting feed, the permission control and the feed check of the dev fixture
- [ ] 1.4 Reduce `WaitingRequest` to its id, also in the dev fixture and its seeds
- [ ] 1.5 Remove the tests of the removed code and keep the attention tests
- [ ] 1.6 Give the notification checks, the request count check and the journeys their final content, and remove dead native action entries

## 2. Remove the setting

Blocked by: 1

- [ ] 2.1 Remove the `notifications` section and the `desktop` field from `@livespec/config`
- [ ] 2.2 Show with a test that a leftover value is ignored
- [ ] 2.3 Remove `LIVESPEC_NOTIFICATIONS_DESKTOP` from the browser test server and the setting from the README

## 3. Recordings

Blocked by: 2

- [ ] 3.1 Delete the recordings of removed tests and the stale ones
- [ ] 3.2 Record the stale ones again
- [ ] 3.3 Replay both groups strictly

## 4. Documents

Blocked by: 1

- [ ] 4.1 Change the notification passages of the workbench design
- [ ] 4.2 Change the Purpose line of the living spec `notifications`, which a delta cannot edit
