## 1. Publish app settings changes

Blocked by: none

- [ ] 1.1 Replace the test "publishes no event" with tests for the three publish scenarios (stored, refused, unchanged)
- [ ] 1.2 Give `AppSettingsDeps` the bus and ids; publish `app.settings-changed` after commit in `change`
- [ ] 1.3 Pass the bus and ids to `createAppSettingsService` in `wire.ts`
- [ ] 1.4 Run `bun run check`
