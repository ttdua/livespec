# notifications Specification

## Purpose

Defines how the livespec workbench tells the user that an answer is needed: only inside its own pages, through a `(<n>)` tab-title badge next to the waiting-for-you badge of the shell, and never through a native dialog, a desktop notification or a browser notification.

## Requirements

### Requirement: Tab title badge
While a project screen is open, the tab title SHALL start with `(<n>) ` where `<n>` is the project's waiting-for-you count, taken from the shell's waiting-for-you live count without another request, and SHALL have no prefix when the count is 0. The rest of the title MUST stay the page's own title, or `livespec` when the page sets none, and the prefix MUST follow the count live.

#### Scenario: Title carries the waiting count
- **WHEN** the user has a project screen open while two requests of that project wait for an answer
- **THEN** the tab title starts with `(2) `

#### Scenario: No prefix at zero
- **WHEN** a project screen is open and the project's waiting-for-you count goes from 1 to 0
- **THEN** the tab title has no `(` prefix

#### Scenario: Page title is kept
- **WHEN** the user opens the project settings page while one request of the project waits
- **THEN** the tab title is `(1) Project settings`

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
