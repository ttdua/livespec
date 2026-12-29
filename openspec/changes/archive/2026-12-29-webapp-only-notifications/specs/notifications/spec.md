## ADDED Requirements

### Requirement: Attention stays in the web app
The workbench SHALL ask for the user's attention only inside its own pages, such as with the tab title badge and the waiting-for-you badge. It MUST NOT open a native dialog, send a desktop notification, create a browser notification or ask the browser for permission to notify, on any platform and with any configuration.

#### Scenario: Waiting request is shown in the page
- **WHEN** a project screen is open and a question of that project starts waiting
- **THEN** the tab title starts with `(1) ` and the header shows `1 waiting for you`, without a reload

#### Scenario: Header offers no notification control
- **WHEN** a project screen is open
- **THEN** the header shows none of "Turn on notifications", "Notifications on" and "Notifications blocked by the browser"

### Requirement: Notification call guard
A repository test SHALL refuse TypeScript, Svelte and Rust source files under `apps/web/src`, `packages`, `crates`, `tests` and `e2e` that name `osascript` or `notify-send`, or that use the browser's notification API: creating a `Notification`, showing one through a service worker, or reading, querying or requesting its permission. The test's own file is the only exception, and comments do not count.

#### Scenario: Repository holds no notification call
- **WHEN** the repository test reads the source files
- **THEN** it reports no file

#### Scenario: Notification call is refused
- **WHEN** the repository test checks source texts that run `osascript`, run `notify-send`, create a `Notification`, call `Notification.requestPermission`, read `Notification.permission`, call `showNotification` or query the `notifications` permission, also through `window` or `globalThis`
- **THEN** it reports each of them

#### Scenario: Similar words are accepted
- **WHEN** the repository test checks a source text that names `osascript` only in a comment and uses `NotificationAdapters`, `onNotification` and the plain text `notifications`
- **THEN** it reports nothing

## REMOVED Requirements

### Requirement: Only answers needed notify

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Nothing else notifies

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Notification links

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: A deep link of the form `/projects/<projectId>?d=request:<requestId>` still opens the request's dialog (`ui-shell-dialogs` › Deep links, `ui-request-frame` › Request dialog).

### Requirement: Desktop notifications on macOS

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Desktop notifications on Linux

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Desktop notifications fail quietly

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: No double notification with an open tab

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Blocking system problems

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. No module reports a system problem through this feed; change status reasons keep showing `system-problem`.

### Requirement: Newly-waiting live feed

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Browser notifications

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.

### Requirement: Notification permission control

**Reason**: The workbench no longer sends notifications outside its pages (owner decision, 2026-12-28).

**Migration**: None. The tab title badge and the waiting-for-you badge show waiting requests.
