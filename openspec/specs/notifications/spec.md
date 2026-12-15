# notifications Specification

## Purpose

Defines how the livespec workbench tells the user that an answer is needed, and only then: desktop notifications from the server (an `osascript` dialog on macOS, `notify-send` on Linux) for requests that start waiting for the user and for blocking system problems, read from a `SystemProblemFeed` port; browser notifications from a per-project newly-waiting live feed while a project tab is open and permission is granted, with a permission control; a `(<n>)` tab-title badge; deep links that open the item's dialog; no desktop notification while a tab of the project listens; and quiet failure when a notification cannot be shown.

## Requirements

### Requirement: Only answers needed notify
The workbench SHALL notify the user only when a request starts waiting for the user's answer or a blocking system problem is raised. Every waiting request notifies, blocking or not, since each needs the user's answer. A request starts waiting when it enters its project's waiting list (`listWaiting`) in a round it was not waiting in before: on `request.opened`, and on a `request.revised` that ends an awaited revision.

#### Scenario: Opened question notifies
- **WHEN** a blocking question is opened in project `p`, and in a second case a non-blocking question
- **THEN** one notification is sent for each, carrying its ask and why-now line

#### Scenario: Revision after requested changes notifies again
- **WHEN** a waiting gate is answered with requested changes and its asker revises it
- **THEN** a second notification is sent for the gate

### Requirement: Nothing else notifies
A revision of a request that was already waiting in the same round MUST NOT notify again, and requests already waiting when the app starts or when a tab starts listening MUST NOT notify. No other event SHALL notify on the desktop or through the browser feed: finished workers, finished verify runs of any outcome, CI checks of any state, merged or abandoned changes, answered or withdrawn requests and every other domain event.

#### Scenario: Edit of a waiting request does not notify again
- **WHEN** the asker revises a request that is waiting and was never sent back for changes
- **THEN** no further notification is sent for it

#### Scenario: Edit after a restart does not notify
- **WHEN** a request is waiting when the desktop notification service starts and its asker then revises it in the same round
- **THEN** no notification is sent

#### Scenario: Finished work and passing CI never notify
- **WHEN** `session.ended`, `verify.finished` with outcomes `green`, `red` and `cannot-run`, `unit.attempt-finished`, `pull-request.checks-changed` with states `success`, `failure` and `pending`, `change.merged`, `request.answered` and `request.withdrawn` events are published for project `p` while a tab listens to `p`'s feed
- **THEN** no desktop notification is sent and the feed yields nothing after its first empty list

#### Scenario: Requests waiting at start are not replayed
- **WHEN** project `p` has two waiting requests when the desktop notification service starts, and a third request is opened afterwards
- **THEN** only the third request is notified

#### Scenario: Back-to-back requests both notify
- **WHEN** two questions are opened in project `p` one right after the other
- **THEN** one notification is sent for each

### Requirement: Notification links
Every notification SHALL open the dialog of the item it is about through the shell's deep-link format: `<origin>/projects/<projectId>?d=request:<requestId>` for a request, and `<origin>/projects/<projectId>?d=<kind>:<id>` with the dialog reference the problem names for a system problem. A desktop notification MUST use the origin the daemon listens on and opens a new dialog stack; a browser notification opens the dialog on top of the tab's current stack.

#### Scenario: Link of a request
- **WHEN** request `r-7` of project `p-1` notifies and the daemon listens on `http://127.0.0.1:4310`
- **THEN** the notification's link is `http://127.0.0.1:4310/projects/p-1?d=request:r-7`

#### Scenario: Opening a notification link opens the request dialog
- **WHEN** the user opens the link of a notification for a waiting request of a project
- **THEN** the project screen is shown with exactly one dialog open, for kind `request` and that request's id (the shell's "Not found" dialog naming them while no `request` dialog kind is registered)

### Requirement: Desktop notifications on macOS
On macOS the desktop notification SHALL run `osascript` with a fixed script that receives the ask and the why-now line as separate arguments after the script, never inside the script text, and shows a dialog titled `livespec` with the ask, the why-now line and the buttons `Later` and `Open` (default `Open`), giving up after 120 seconds. Choosing `Open` SHALL open the notification's link with the configured browser command; anything else MUST do nothing. Sending MUST NOT wait for the user's choice.

#### Scenario: Open opens the dialog's link
- **WHEN** a request notifies on macOS and `osascript` reports the button `Open`
- **THEN** the browser command is run once with the request's link

#### Scenario: Later does nothing
- **WHEN** a request notifies on macOS and `osascript` reports the button `Later`
- **THEN** the browser command is not run

#### Scenario: Time-out does nothing
- **WHEN** a request notifies on macOS and `osascript` reports that it gave up
- **THEN** the browser command is not run

#### Scenario: Request text cannot change the script
- **WHEN** a request whose ask is `"; do shell script "touch /tmp/x` notifies on macOS
- **THEN** `osascript` receives the fixed script unchanged, followed by the ask and the why-now line unchanged as their own arguments

### Requirement: Desktop notifications on Linux
On Linux the desktop notification SHALL run `notify-send` with the app name `livespec`, one action `open` labelled `Open`, waiting for the action, then `--` and the ask as summary and the why-now line as body, so request text can never be read as an option. The ask and why-now line MUST be passed with `&`, `<` and `>` escaped, since notification servers may render markup. When the action `open` is reported, the workbench SHALL open the notification's link with the configured browser command; otherwise it MUST do nothing. Sending MUST NOT wait for the user's choice.

#### Scenario: Open action opens the dialog's link
- **WHEN** a request notifies on Linux and `notify-send` reports the action `open`
- **THEN** the browser command is run once with the request's link

#### Scenario: Dismissed notification does nothing
- **WHEN** a request notifies on Linux and `notify-send` exits without reporting an action
- **THEN** the browser command is not run

#### Scenario: Request text cannot add options
- **WHEN** a request whose ask is `--hint=int:x:1` and whose why-now line is `a <b> & c` notifies on Linux
- **THEN** `notify-send` receives `--` before the summary `--hint=int:x:1` and the body `a &lt;b&gt; &amp; c`

### Requirement: Desktop notifications fail quietly
A desktop notification that cannot be shown MUST NOT fail the event that caused it nor stop later notifications. A notification tool that cannot be spawned or exits with a failure, and a platform that is neither macOS nor Linux, SHALL each be logged at `warn` once per process; a notification while the daemon has no origin yet SHALL be skipped with a `debug` log. Logs MUST carry ids, kinds and the tool name only, never the ask or the why-now line. When `notifications.desktop` is false, no notification command SHALL be run, also for blocking system problems.

#### Scenario: Missing tool is logged once
- **WHEN** two requests notify on Linux and `notify-send` cannot be spawned
- **THEN** one `warn` log names `notify-send` without either ask, and both requests are stored and published as usual

#### Scenario: Failing osascript is logged once
- **WHEN** two requests notify on macOS and `osascript` exits with code 1
- **THEN** one `warn` log names `osascript` and the browser command is not run

#### Scenario: Unsupported platform
- **WHEN** a request notifies on Windows
- **THEN** no command is run and one `warn` log names the platform

#### Scenario: No origin yet
- **WHEN** a request notifies before the daemon has an origin
- **THEN** no command is run and the request is still marked as notified

#### Scenario: Desktop notifications turned off
- **WHEN** `notifications.desktop` is false and a question is opened
- **THEN** no notification command is run and the waiting-for-you count still includes the question

### Requirement: No double notification with an open tab
While at least one tab listens to a project's newly-waiting feed, the desktop notification service MUST NOT send desktop notifications for that project's requests, and MUST still mark them as notified so they never notify later. Blocking system problems SHALL always notify on the desktop.

#### Scenario: Open tab takes over
- **WHEN** a tab listens to project `p`'s newly-waiting feed and a question is opened in `p`
- **THEN** the feed yields the question and no desktop notification is sent

#### Scenario: Closed tab hands back to the desktop
- **WHEN** a tab listens to project `p`, question `A` is opened, the tab stops listening and question `B` is opened
- **THEN** exactly one desktop notification is sent, for `B`

### Requirement: Blocking system problems
The workbench SHALL read blocking system problems from a `SystemProblemFeed` port that reports `raised` and `cleared` problems, each with a project, a key unique within the project, a title, a detail and the dialog reference to open. A `raised` problem SHALL send one desktop notification with the title as the ask and the detail as the why-now line unless the same project and key are already raised; a `raised` problem whose send was skipped or failed still counts as raised; a `cleared` problem SHALL forget its key, so a later `raised` notifies again. An in-memory feed SHALL be provided for tests, and the default feed MUST report no problems.

#### Scenario: Raised problem notifies once
- **WHEN** the feed raises problem `worktree-dirty:c1` for change `c1` of project `p` twice
- **THEN** one desktop notification is sent, linking to `/projects/p?d=change:c1`

#### Scenario: Cleared problem can notify again
- **WHEN** the feed raises, clears and raises problem `worktree-dirty:c1`
- **THEN** two desktop notifications are sent

#### Scenario: Same key in two projects
- **WHEN** the feed raises problem `tool-missing:git` for project `p` and for project `q`
- **THEN** two desktop notifications are sent

#### Scenario: Default feed is silent
- **WHEN** the container is built without a system problem feed
- **THEN** no system problem is ever notified

### Requirement: Newly-waiting live feed
The web UI SHALL provide one `query.live` per project that yields the requests that started waiting since the client began listening and still wait, each with its id, round, ask and why-now line, so a value that replaces an unread one loses nothing. It MUST yield an empty list first, MUST yield again only when that list changes, and MUST read the waiting requests at most once per request event of that project, never per request; other projects' events MUST be ignored. An aborted stream MUST stop listening and no longer count as a listening tab, and a tab that leaves the project screen MUST stop counting as listening at once, without waiting for its stream to close. An unknown or malformed project id SHALL fail with 404.

#### Scenario: Feed yields a newly waiting request
- **WHEN** a client listens to project `p`'s feed and a question is opened in `p`
- **THEN** the feed yields an empty list, then a list with the question's id, round, ask and why-now line

#### Scenario: One read per event
- **WHEN** a client listens to project `p`'s feed, project `p` has three waiting requests and a fourth is opened
- **THEN** the waiting requests are read once for that event and the feed's next list holds only the fourth

#### Scenario: Other projects' events are ignored by the feed
- **WHEN** a client listens to project `p`'s feed and a question is opened in project `q`
- **THEN** the waiting requests of `p` are not read again and nothing is yielded

#### Scenario: Aborted feed stops listening
- **WHEN** the only client listening to project `p`'s feed disconnects
- **THEN** project `p` has no listening tab

#### Scenario: Leaving the project screen hands back at once
- **WHEN** the only tab listening to project `p` navigates in the app from the project screen to another page and a question is opened in `p` right after
- **THEN** a desktop notification is sent for the question

#### Scenario: Unknown project feed
- **WHEN** a client asks for the feed of a malformed project id
- **THEN** the request fails with status 404

### Requirement: Browser notifications
While a project screen is open and the browser's notification permission is `granted`, the tab SHALL listen to that project's newly-waiting feed and show one browser notification per request id and round it has not shown yet: the ask as title, the why-now line as body, tagged `request:<id>:<round>`. Clicking it SHALL focus the tab and open the request's dialog on top of the current dialog stack, adding a history entry like any opened dialog. Without the `granted` permission the tab MUST NOT listen to the feed.

#### Scenario: Granted permission shows the notification
- **WHEN** a project screen is open with permission `granted` and a question is opened in the project
- **THEN** one browser notification titled with the question's ask and the why-now line as body is shown

#### Scenario: Clicking a browser notification opens the dialog
- **WHEN** the browser notification for request `r-7` is clicked
- **THEN** the tab's URL gains `d=request:r-7` and a dialog for `request` `r-7` is open on top

#### Scenario: No permission, no feed
- **WHEN** a project screen is open with permission `default` or `denied`
- **THEN** the tab does not request the newly-waiting feed

### Requirement: Notification permission control
The project header SHALL show the browser notification state: with permission `default` a button "Turn on notifications" that asks the browser for permission; with `granted` the text "Notifications on"; with `denied` the text "Notifications blocked by the browser". When the browser has no notification support, nothing SHALL be shown.

#### Scenario: Asking for permission
- **WHEN** the permission is `default` and the "Turn on notifications" button is clicked and the browser grants it
- **THEN** the header shows "Notifications on" and the tab listens to the newly-waiting feed

#### Scenario: Blocked by the browser
- **WHEN** the user opens a project screen in a browser whose notification permission is `denied`
- **THEN** the header shows "Notifications blocked by the browser" and no "Turn on notifications" button

#### Scenario: No notification support
- **WHEN** a project screen is open in a browser without the `Notification` API
- **THEN** the header shows no notification state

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
