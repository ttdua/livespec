## MODIFIED Requirements

### Requirement: Composer prefilled from the dialog below
When the chat opens on top of a dialog whose item maps to a reference and the composer is empty, the composer SHALL hold one `@` chip of that item followed by a space. A chip of a spec item, a change or a Shaping SHALL reference the item version the dialog shows. A prefilled chip MUST NOT be saved as the draft until the user edits the composer, so opening the chat later over another dialog prefills that dialog's item instead. Returning to a chat already in the stack SHALL NOT prefill.

#### Scenario: Prefilled chip
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap` with an empty draft
- **THEN** the composer holds a `Per-IP cap` chip and the cursor after it

#### Scenario: Draft is kept
- **WHEN** the user has typed `cover the CLI` in the composer, closes the chat, opens a requirement dialog and opens the chat from it
- **THEN** the composer holds `cover the CLI` and no chip was added

#### Scenario: Untouched prefill is replaced
- **WHEN** the user opens the chat from requirement `Per-IP cap`, closes it without typing, and opens the chat from requirement `Retry-After`
- **THEN** the composer holds only a `Retry-After` chip

#### Scenario: Prefilled spec chip is current
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap`, which is at version 2, and sends the message
- **THEN** the message's `Per-IP cap` chip shows state `living` and does not say `changed`

#### Scenario: Prefilled Shaping chip is current
- **WHEN** the user opens the chat from the dialog of open Shaping `Rate limits`, which has a recorded finding, and sends the message
- **THEN** until it is routed, the message's `Rate limits` chip shows state `active` and does not say `changed`

#### Scenario: Prefilled change chip is current
- **WHEN** the user opens the chat from the dialog of change `per-ip-cap`, which moved on to phase `define`, and sends the message
- **THEN** until it is routed, the message's `per-ip-cap` chip shows state `phase define` and does not say `changed`

### Requirement: Livespec references in the composer
Typing `@` at the start of a word SHALL open a picker that searches the project's references with the typed text, with the kind prefixes of the reference search. Each result SHALL show its kind, path, title and state. `Up`, `Down`, `Enter`, `Tab` and a click SHALL choose a result, which replaces the typed `@` text with a chip; `Esc` SHALL close the picker only. A chip SHALL be removed as a whole by one `Backspace` after it. Text typed as `@name` without choosing a result SHALL stay plain text. Issues and pull requests SHALL be listed only with a kind prefix of issues (`is:`) or pull requests (`pr:`), showing `#<number>` as their path; a chosen one SHALL become the same chip as in the `#` picker.

#### Scenario: Choose a request
- **WHEN** the user types `@Def` and chooses request `Define gate (2)` in the picker
- **THEN** the composer shows a `Define gate (2)` chip in place of `@Def`

#### Scenario: Kind prefix
- **WHEN** the user types `@rq:def`
- **THEN** the picker lists only requests

#### Scenario: Escape closes the picker only
- **WHEN** the user has the picker open and presses `Esc`
- **THEN** the picker closes and the chat stays open

#### Scenario: Chip removed as a whole
- **WHEN** the user has the cursor right after a chip and presses `Backspace`
- **THEN** the whole chip is removed

#### Scenario: Issue found with its prefix
- **WHEN** issue 12 `Rate limit bug` has a stored copy and the user types `@is:rate` and chooses it
- **THEN** the composer shows the chip `#12 Rate limit bug`

#### Scenario: Choose a Shaping
- **WHEN** the user types `@sh:rate` in a project with Shaping `Rate limits` and chooses it in the picker
- **THEN** the composer shows a `Rate limits` chip in place of the typed text

### Requirement: Redirect a message
Each routed user message SHALL offer `Redirect`: `Send to change…` (changes not closed), `Open a Shaping` (title), `Add to Shaping…` (open Shapings), `Just answer`; an option equal to the current routing is disabled. Choosing one SHALL show the new routing at once and send the orchestrator's user redirect; on refusal the line returns to the stored routing with the reason. An unrouted message offers no `Redirect`; a redirect undoes no earlier Input or command.

`Add to Shaping…` SHALL offer a search box above its list. While the box is blank the list SHALL hold every open Shaping of the project; with a text it SHALL hold the open Shapings among the first 20 results of the reference search for Shapings, in their order. It MUST NOT offer a closed Shaping.

#### Scenario: Redirect to a change
- **WHEN** the user redirects a message routed `reply` with `Send to change…` to started change `per-ip-cap`
- **THEN** the routing line reads `→ per-ip-cap` and `redirected`

#### Scenario: Redirect to a new Shaping
- **WHEN** the user redirects a message routed `attach` with `Open a Shaping` titled `Per-user limits`
- **THEN** the routing line reads `→ Shaping` and `redirected`, and the Shapings view lists `Per-user limits`

#### Scenario: Redirect to an open Shaping
- **WHEN** the user redirects a message with `Add to Shaping…` to open Shaping `Rate limits`
- **THEN** the routing line reads `→ Shaping` and `redirected`

#### Scenario: Just answer
- **WHEN** the user redirects a message routed `attach` with `Just answer`
- **THEN** the routing line reads `→ answered` and `redirected`

#### Scenario: Current routing is disabled
- **WHEN** the user opens `Redirect` on a message routed `shape`
- **THEN** `Open a Shaping` and `Add to Shaping…` are disabled

#### Scenario: Refused redirect
- **WHEN** a redirect to a change is sent after that change was merged
- **THEN** the routing line shows the stored routing again with the reason `change closed`

#### Scenario: Blank search lists every open Shaping
- **WHEN** a project has open Shapings `Rate limits` and `Login review` and declined Shaping `Old idea`, and the user chooses `Add to Shaping…` on a message routed `reply`
- **THEN** `Rate limits` and `Login review` are listed and `Old idea` is not

#### Scenario: Search the open Shapings
- **WHEN** a project has open Shapings `Rate limits` and `Login review`, and the user chooses `Add to Shaping…` on a message routed `reply` and types `rate limts`
- **THEN** only `Rate limits` is listed, and choosing it makes the routing line read `→ Shaping` and `redirected`

#### Scenario: Closed Shaping is not found
- **WHEN** a project has declined Shaping `Old idea` and open Shapings that do not match, and the user chooses `Add to Shaping…` on a message routed `reply` and types `idea`
- **THEN** no Shaping is listed and the menu reads `No open Shaping`

## ADDED Requirements

### Requirement: Redirect search states
While a search of `Send to change…` or `Add to Shaping…` has no answer yet, the menu SHALL read `Searching…`; when the search fails it SHALL read `Search unavailable`. It SHALL read `No open change` or `No open Shaping` only when there is an answer, or no search was needed, and nothing is left to offer.

#### Scenario: Redirect search is running
- **WHEN** the user types a text in the search box of `Add to Shaping…` and the answer has not arrived
- **THEN** the menu reads `Searching…` and not `No open Shaping`

#### Scenario: Redirect search fails
- **WHEN** the user chooses `Send to change…` and the search request fails
- **THEN** the menu reads `Search unavailable` and not `No open change`
