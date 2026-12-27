## MODIFIED Requirements

### Requirement: Content changed banner
A dialog whose item changes while it is open SHALL, unless its kind follows live data, show "Content changed" with a Reload action, and SHALL tell its main panel that its content is stale so a request dialog can disable its answer buttons. Reload SHALL fetch the item again and remove the banner. A change that only a panel shows, which the item's version keeps apart, MUST NOT raise the banner; the panels SHALL be told of it. While one of the page's own commands runs, a new version MUST NOT raise the banner; it SHALL be judged once the command's response has been applied. A banner already shown MUST stay while the command runs.

#### Scenario: Banner on change
- **WHEN** an open dialog's item gets a new version on the server
- **THEN** the dialog shows "Content changed" and a Reload action, and its main panel is told the content is stale

#### Scenario: Item removed while open
- **WHEN** an open dialog's item is removed on the server, the dialog shows "Content changed", and the user clicks Reload
- **THEN** the dialog becomes the "Not found" dialog for that kind and id

#### Scenario: Reload clears the banner
- **WHEN** the user clicks Reload
- **THEN** the dialog shows the new content and the banner is gone

#### Scenario: Panel-only change raises no banner
- **WHEN** the part of an open item's version that only a panel shows changes on the server
- **THEN** no banner is shown, the main panel is not told that its content is stale, and it is told the new version

#### Scenario: Own command raises no banner
- **WHEN** a command of the page changes the open item, the stream delivers the new version before the response, and the response carries the new item
- **THEN** the banner is not shown at any time

#### Scenario: Shown banner stays during an own command
- **WHEN** the banner is shown and a command of the page runs that does not reload the item
- **THEN** the banner stays, during and after the command

#### Scenario: Other change during an own command
- **WHEN** the item changes again on the server while a command of the page runs, and the response carries an older item
- **THEN** the banner is shown once the response has been applied
