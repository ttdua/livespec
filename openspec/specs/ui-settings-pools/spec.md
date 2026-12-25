# ui-settings-pools Specification

## Purpose

Defines the screens that choose the models of livespec sessions: the Pools page at `/settings/pools` (agent runtimes, orchestrator providers with their keys and pool models, worker models), the Deciders page at `/settings/deciders` (entries, order, strategy and reviewer independence) and the `Models` section of the project settings, with their remote functions, live refresh and dev fixture.

## Requirements

### Requirement: Pools page
The settings page `Pools` SHALL show the sections `Agent runtimes`, `Orchestrator models` and `Worker models`, in that order. Every link of the app named "Settings → Pools" MUST lead to `/settings/pools`.

#### Scenario: Sections of the Pools page
- **WHEN** the user opens `Pools` in the settings
- **THEN** the URL is `/settings/pools` and the headings `Agent runtimes`, `Orchestrator models` and `Worker models` are shown in that order

#### Scenario: Add project leads to the Pools page
- **WHEN** the user follows "Add one in Settings → Pools" on Add project
- **THEN** the `Pools` page is open

### Requirement: Runtime list
The `Agent runtimes` section SHALL offer each runtime of `knownRuntimes()` by its label, then `Custom` (id, command, arguments one per line, delivery, limit). A known runtime SHALL be added with its profile name as id, its command, arguments and delivery, and limit 1. An id already in the pool MUST be refused with "<id> is already added.", on the runtime field for a known runtime and on the id field for `Custom`. The settings feature MUST NOT hold a runtime command of its own.

#### Scenario: Adding a known runtime
- **WHEN** the user adds the runtime `pi (pi-acp)`
- **THEN** runtime `pi` is listed with command `pi-acp`, limit 1 and on

#### Scenario: Adding a custom runtime
- **WHEN** the user adds a `Custom` runtime with id `goose`, command `goose`, argument `acp` and limit 2
- **THEN** runtime `goose` is listed with command `goose acp` and limit 2

#### Scenario: Runtime already added
- **WHEN** the user adds the runtime `pi (pi-acp)` while runtime `pi` is listed
- **THEN** the runtime field shows "pi is already added." and `pi` is listed once

#### Scenario: Reserved runtime id is refused
- **WHEN** a custom runtime with id `pi-ai` is submitted
- **THEN** the id field carries the refusal and no runtime is added

#### Scenario: Offered runtimes follow the known runtimes
- **WHEN** the worker pool view is built from known runtimes `one` and `two`
- **THEN** the choices are `one`, `two` and `Custom`, in that order

#### Scenario: No runtime command in the settings feature
- **WHEN** the repository tests scan `apps/web/src/lib/features/settings`
- **THEN** no module holds a command or package name of a known runtime

### Requirement: Runtime check
Adding a runtime SHALL store it and run its start check in one request, and the button SHALL say "Checking…" until the answer arrives. Each runtime SHALL show its last check: `ok` with the number of models offered, or the failure code with the agent's message, and its time. A failed check MUST keep the runtime listed, and `Check` SHALL run the check again.

#### Scenario: Added runtime is checked
- **WHEN** the user adds the runtime `pi (pi-acp)`, whose agent offers `model-a` and `model-b`
- **THEN** `pi` shows `ok` with 2 models, and `Worker models` lists both under `pi`

#### Scenario: Runtime that cannot start
- **WHEN** the user adds a custom runtime `broken` with command `broken-acp`, which cannot start
- **THEN** `broken` is listed with `start-failed` and a message naming `broken-acp`

#### Scenario: Too old pi is reported by the check
- **WHEN** the user adds a custom runtime `old-pi` whose agent refuses to start because pi is 1.0.3
- **THEN** `old-pi` shows a failed check with "pi-acp needs pi >= 1.0.4" and "npm install -g @earendil-works/pi-coding-agent"

#### Scenario: Checking again
- **WHEN** the user clicks `Check` on a runtime whose last check failed and whose agent now starts
- **THEN** the runtime shows `ok` without a reload

#### Scenario: Check that throws keeps the runtime
- **WHEN** a runtime is added and its check throws
- **THEN** the runtime is stored without a check, the error is logged and the form is not refused

### Requirement: Runtime settings
The user SHALL edit a runtime's command, arguments, delivery and limit. The limit MUST be a whole number of at least 1 and the command non-empty, checked in the browser and again by the server; a refusal MUST show on its field and store nothing. A save that changes the command or the arguments SHALL run the start check in the same request, and the result of the earlier check MUST NOT count any more; another save of a checked runtime MUST NOT run it.

#### Scenario: Editing a runtime limit
- **WHEN** the user sets the limit of a runtime to 6 and saves
- **THEN** the runtime shows limit 6, and after a reload it still does

#### Scenario: Invalid runtime limit is refused
- **WHEN** the user sets the limit of a runtime to 0 and saves
- **THEN** the limit field shows "Use a whole number of at least 1." and the stored limit is unchanged

#### Scenario: Limit is refused by the server too
- **WHEN** a runtime edit with limit 0 reaches the service without the browser check
- **THEN** the result carries an issue on the limit field and the stored runtime is unchanged

#### Scenario: Changed command is checked again
- **WHEN** the user changes the command of a runtime from `broken-acp` to `pi-acp` and saves
- **THEN** the runtime shows `ok` with 2 models

#### Scenario: Old check does not stand for a new command
- **WHEN** the command of a runtime with a usable model is changed and the new check throws
- **THEN** the runtime shows no check and its model is not a candidate

#### Scenario: Limit change runs no check
- **WHEN** only the limit of a checked runtime is saved
- **THEN** the agent probe is not asked

### Requirement: Runtime switch
Turning a runtime on or off SHALL store only the runtime's enabled flag, so every model keeps its own flag. While a runtime is off, none of its models SHALL reach the decider or the rules for a new session, by the eligibility rule of `model-pools`; the settings MUST NOT add a rule of their own, and the models stay editable.

#### Scenario: Turning a runtime off
- **WHEN** the user turns off a runtime whose `model-a` is usable
- **THEN** `model-a` shows "Not used: runtime off"

#### Scenario: Turning a runtime on again
- **WHEN** the user turns the runtime on again
- **THEN** `model-a` shows "Used" again

#### Scenario: Models of an off runtime are not candidates
- **WHEN** a runtime with a usable `model-a` is turned off through the settings service, and later on again
- **THEN** `candidates()` holds no model of it while it is off, and holds `model-a` again afterwards

### Requirement: Worker model list
The `Worker models` section SHALL list the models of each runtime with id, enabled flag, tier, limit, offered efforts and cache trait, and in a closed `Scores` part the 14 capability scores and 4 operating traits. Tier, scores and trait SHALL show their source, and an unset value MUST show "not set". Each model SHALL show "Used", or "Not used" with the reason; whether it is used MUST come from the eligible models of `model-pools`.

#### Scenario: Model values and sources
- **WHEN** the user opens the `Pools` page with `model-a` scored by a decider with tier `broad`
- **THEN** `model-a` shows tier `broad` from `decider` and the efforts `low`, `high`, `xhigh`

#### Scenario: New model needs a tier
- **WHEN** the user enables a newly found model without setting a tier
- **THEN** the model shows "Not used: no tier"

#### Scenario: Failed runtime check is the reason
- **WHEN** the user opens the `Pools` page and the last check of a runtime with an enabled, tiered model failed
- **THEN** that model shows "Not used: check failed"

#### Scenario: Used agrees with the domain
- **WHEN** the view is built for models whose runtime is off, failed its check, was never checked or is ok, and for models that are disabled, no longer offered or without a tier
- **THEN** a model is shown as used exactly when `eligibleModels` holds it, and every other model has a reason

### Requirement: Worker model edits
The user SHALL edit a model's tier, scores, cache trait, limit and enabled flag. A save MUST send only the values that differ from those the form was opened with, so an untouched value keeps its source. The form SHALL say that a changed score makes the user the source of all scores of the model. A successful save SHALL close the form.

#### Scenario: A user score replaces the decider's
- **WHEN** the user sets the `backend` score of a model scored by a decider to 0.9 and saves
- **THEN** the model shows `backend` 0.9 and the scores come from `user`, as the form said before the save

#### Scenario: Decider does not override a user score
- **WHEN** a decider scoring with `backend` 0.3 is applied to a model whose `backend` the user set to 0.9
- **THEN** the view still shows `backend` 0.9 from `user`

#### Scenario: Untouched values keep their source
- **WHEN** the user changes only the limit of a model whose tier a decider set
- **THEN** the model shows the new limit, and the tier still comes from `decider`

#### Scenario: Rescoring while the form is open
- **WHEN** a decider changes a model's tier after its form was opened, and the form is then saved with only the limit changed
- **THEN** the model keeps the decider's new tier with source `decider`

#### Scenario: Making a model usable
- **WHEN** the user enables a newly found model, sets its tier to `deep` and saves
- **THEN** the model shows tier `deep` from `user` and "Used"

### Requirement: Worker model validation
A score MUST be a number from 0 to 1 and a model limit a whole number of at least 1 or empty, which clears it; both are checked in the browser and again by the server. A score that had a value MUST NOT be saved empty. A refusal MUST show on its field, tags with a hyphen included, and change nothing.

#### Scenario: Score outside the range is refused
- **WHEN** the user sets the `code-review` score of a model to 1.2 and saves
- **THEN** the `code-review` field shows "Use a number from 0 to 1." and the stored score is unchanged

#### Scenario: Emptied score is refused
- **WHEN** a form whose `backend` score was 0.4 is saved with that field empty
- **THEN** the result carries "Use a number from 0 to 1." on the `backend` field and nothing is stored

#### Scenario: Invalid model limit is refused
- **WHEN** the user sets the limit of a model to 0 and saves
- **THEN** the limit field shows "Use a whole number of at least 1." and the stored limit is unchanged

### Requirement: Orchestrator providers
The `Orchestrator models` section SHALL list every provider with its kind, name, base URL when custom, key state and pool models, and let the user add a built-in provider from the available ones or a custom one, edit it and remove it after a confirmation. A refusal MUST show on its field, or above the form when it names none. A header name given twice, in any case, MUST be refused on the repeated row.

#### Scenario: Adding a built-in provider
- **WHEN** the user adds the built-in provider `anthropic`
- **THEN** `anthropic` is listed with "Key not set"

#### Scenario: Adding a custom provider
- **WHEN** the user adds the custom provider `gateway` with base URL `https://gw.example.com/v1` and the model `m-1`
- **THEN** `gateway` is listed with that base URL and "Key not set"

#### Scenario: Invalid provider is refused
- **WHEN** the user adds a custom provider with base URL `gw.example.com`
- **THEN** the base URL field shows the refusal and no provider is added

#### Scenario: Invalid model row is named
- **WHEN** a custom provider with two model rows is refused because the second row has no name
- **THEN** the issue is on the name field of the second row

#### Scenario: Repeated header is refused
- **WHEN** the user saves a custom provider with the headers `X-Team` and `x-team`
- **THEN** the name field of the second header shows the refusal and no provider is stored

#### Scenario: Removing a provider
- **WHEN** the user removes a provider without pool models and confirms
- **THEN** the provider is no longer listed

#### Scenario: Provider in use is not removed
- **WHEN** the user removes a provider that a pool model uses and confirms
- **THEN** the provider is still listed and the refusal names that model

### Requirement: Provider keys in the settings
The user SHALL set, replace and clear a provider's key. A key MUST never be shown again: the row shows only "Key set", "Key not set" or "No key needed". When the user saves a base URL with another origin (scheme, host or port) for a provider whose key is set, the form SHALL name the new origin and ask to keep the key or clear it before anything is saved.

#### Scenario: Setting a provider key
- **WHEN** the user sets a key for a provider
- **THEN** the provider shows "Key set" and the key field is empty

#### Scenario: Clearing a provider key
- **WHEN** the user clears the key of a provider
- **THEN** the provider shows "Key not set"

#### Scenario: New host asks about the key
- **WHEN** the user changes the base URL of a provider with a set key to another host and saves
- **THEN** the form names the new origin, offers to keep or clear the key, and the stored base URL is unchanged

#### Scenario: Clearing the key before the host changes
- **WHEN** the user chooses to clear the key at that question and saves
- **THEN** the provider shows the new base URL and "Key not set"

#### Scenario: Weaker scheme asks too
- **WHEN** the base URL of a provider with a set key changes from `https://gw.example.com` to `http://gw.example.com`
- **THEN** the question is asked before anything is saved

#### Scenario: Same origin asks nothing
- **WHEN** the base URL of a provider with a set key changes only in its path
- **THEN** the save is sent without a question

### Requirement: Hidden provider keys
A provider with authentication `none` can still hold an earlier key that no row shows. An edit that moves such a provider to another origin MUST clear that key before it saves.

#### Scenario: Hidden key is not sent to a new origin
- **WHEN** the user saves another origin and authentication `api-key` for a provider that has a stored key and was switched to authentication `none`
- **THEN** the provider shows "Key not set"

### Requirement: Orchestrator pool models
The user SHALL add a model of a listed provider to the pool by its `provider/id` with optional notes, and remove it. `Discover models` SHALL list what a provider offers: a model of a built-in provider can be added from that list, and one of a custom provider can be declared, which opens the provider form with its values filled in. A refusal MUST show with the model or the project it names.

#### Scenario: Adding a pool model
- **WHEN** the user adds the model `anthropic/claude-opus-5` with the notes `default`, with the provider `anthropic` listed
- **THEN** the provider `anthropic` lists `claude-opus-5` with the notes `default`

#### Scenario: Unknown pool model is refused
- **WHEN** the user adds the model `anthropic/nothing-1`, with the provider `anthropic` listed
- **THEN** the model field shows "This provider does not serve this model." and nothing is added

#### Scenario: Removing a pool model
- **WHEN** the user removes a pool model that no project uses
- **THEN** its provider no longer lists it

#### Scenario: Model used by a project is not removed
- **WHEN** the user removes a pool model that project `acme/demo` uses
- **THEN** the refusal names `acme/demo` and the model is still listed

#### Scenario: Adding a discovered model
- **WHEN** the user discovers the models of the built-in provider `anthropic` and adds one that is not in the pool
- **THEN** `anthropic` lists it as a pool model

#### Scenario: Declaring a discovered model
- **WHEN** the user discovers the models of a custom provider that offers `m-2`, and declares `m-2`
- **THEN** the provider form opens with a model row for `m-2`

#### Scenario: Failed discovery is shown
- **WHEN** the user discovers the models of a custom provider that needs a key and has none
- **THEN** the provider shows "Set a key for this provider first."

### Requirement: Decider entries
The settings page `Deciders` SHALL list the entries in order with id, URL, model, key variable, timeout and enabled flag, then a fixed `rules` row marked as the last fallback with no control. The user SHALL add, edit, remove, turn on or off, and move entries. A refusal MUST show on its field and store nothing. The page MUST show and accept only the name of the key variable, never its value.

#### Scenario: Rules row is fixed
- **WHEN** the user opens the `Deciders` page with no decider entry
- **THEN** the page lists only `rules` as the last fallback, without a control

#### Scenario: Adding a decider
- **WHEN** the user adds the entry `jev` with URL `https://api.typesafe.ai/v1/systemone`, model `jev-latest`, key variable `TYPESAFE_API_KEY` and timeout 1500
- **THEN** `jev` is listed, on, above `rules`

#### Scenario: Plain HTTP decider is refused
- **WHEN** the user adds an entry with URL `http://decider.example.com/v1`
- **THEN** the URL field shows "must be HTTPS or a loopback address" and no entry is added

#### Scenario: Duplicate decider id is refused
- **WHEN** an entry `jev` is added while `jev` exists
- **THEN** the id field carries "An entry with this id already exists." and the list is unchanged

#### Scenario: Editing a decider
- **WHEN** the user sets the timeout of `jev` to 3000 and saves
- **THEN** `jev` shows timeout 3000, and after a reload it still does

#### Scenario: Moving a decider up
- **WHEN** the user moves entry `b` up, listed after `a`
- **THEN** the order is `b`, `a`, `rules`

#### Scenario: Turning a decider off
- **WHEN** the user turns entry `jev` off
- **THEN** `jev` shows as off and keeps its place

#### Scenario: Removing a decider
- **WHEN** the user removes entry `jev`
- **THEN** `jev` is no longer listed

#### Scenario: Decider read has no key value
- **WHEN** the deciders are read while the key variable of an entry is set in the environment
- **THEN** the result holds the variable's name and not its value

### Requirement: Decider strategy
The `Deciders` page SHALL let the user choose the strategy `ordered`, `round-robin` or `random`.

#### Scenario: Setting the strategy
- **WHEN** the user sets the strategy to `round-robin`
- **THEN** the strategy is `round-robin`, and after a reload it still is

### Requirement: Reviewer independence
The `Deciders` page SHALL switch the app setting `reviewerIndependence` as "Prefer another model for reviews". One line SHALL say that on tells the deciders to prefer another model than the implementer's and makes the rules use one when it is available, and that off lets any model review. A save with a stale app settings version MUST be refused with "Settings changed since they were loaded. Reload and try again."

#### Scenario: Turning reviewer independence on
- **WHEN** the user turns on "Prefer another model for reviews"
- **THEN** the switch is on, and after a reload it still is

#### Scenario: Two switches in a row
- **WHEN** reviewer independence is turned on and then off without a reload
- **THEN** both saves are accepted

#### Scenario: Stale reviewer independence is refused
- **WHEN** the switch is saved with an older app settings version than the stored one
- **THEN** the form carries the conflict message and the stored settings are unchanged

### Requirement: Project models
The `Models` section of the project settings SHALL show the project's mode (`budget`, `standard`, `premium`) and frontier switch, and save both with the settings version shown. A stale version MUST be refused with "Settings changed since they were loaded. Reload and try again." and store nothing. The section SHALL say that a change applies to sessions opened afterwards.

#### Scenario: Changing the mode
- **WHEN** the user sets the mode of a project to `premium` and saves
- **THEN** the section shows `premium` and says that it applies to sessions opened afterwards, and after a reload it still shows `premium`

#### Scenario: Turning frontier on
- **WHEN** the user turns the frontier switch of a project on and saves
- **THEN** the switch is on, and after a reload it still is

#### Scenario: Stale project models are refused
- **WHEN** the section is saved with an older settings version than the stored one
- **THEN** the form carries the conflict message and the stored mode is unchanged

### Requirement: Pools stay current
The `Pools` page SHALL follow `pools.changed` through one `query.live` that yields one version for the worker side and one for the orchestrator side, and no pool data. Each side's data MUST carry the version read before it, and the page MUST read a side again only when its data is behind the live version. The decider list publishes no event, so it is current as of the last load or own edit.

#### Scenario: Decider scoring appears live
- **WHEN** the page is open and a decider scoring with tier `broad` is applied to a model without a tier
- **THEN** the model shows tier `broad` from `decider` without a reload

#### Scenario: Worker change leaves the providers alone
- **WHEN** a worker model changes elsewhere while the page is open
- **THEN** the worker pool is read again and the providers are not

#### Scenario: Write between the reads is not missed
- **WHEN** a pool change is stored after the version was read and before the lists were
- **THEN** the view's version is behind the live version

### Requirement: Own edits cost one request
An own edit on the `Pools` or the `Deciders` page answered within 10 seconds MUST cause no remote request besides itself. The reviewer independence switch SHALL follow `app.settings-changed`, and its own save MUST NOT cause another read.

#### Scenario: Own edit makes one request
- **WHEN** a runtime limit is saved on the `Pools` page, and the reviewer independence switch on the `Deciders` page
- **THEN** the only remote request of each is its save, and the page shows the new value

### Requirement: Pools remote functions
The runtimes and worker models SHALL be one `query` `getWorkerPool()`, built from one `listAgents`, one `listModels` and one `eligibleModels` call, and the deciders one `query` `getDeciders()`. Every edit and row action SHALL be a `form` or `form.for(id)` that re-sets the query it changed in the same request, also when it is refused because the entry no longer exists; only model discovery stays the `command` of `orchestrator-providers`. A read MUST NOT return a secret.

#### Scenario: Pools requests do not grow with rows
- **WHEN** the `Pools` and the `Deciders` page are each rendered with 1 runtime, provider and decider and 2 worker models, and with 5 of each and 20 worker models
- **THEN** both renders of a page make the same number of remote requests and of pool and decider service calls

#### Scenario: Refused edit refreshes the list
- **WHEN** an edit of a model is refused because the model no longer exists
- **THEN** the form stays open with "This model no longer exists.", and the response holds the current worker pool

### Requirement: Pools dev fixture
With `LIVESPEC_DEV_FIXTURE=1` the development server SHALL answer runtime checks from a scripted agent probe and provider discovery from a scripted catalog, and offer `seedPools` for runtimes, models, providers and deciders. `resetFixture` SHALL remove every runtime, worker model and decider entry and restore every app setting. The built executable MUST use the ACP probe and the HTTP catalog.

#### Scenario: Journeys need no agent installed
- **WHEN** a runtime with command `pi-acp` is checked on the fixture server and `pi-acp` is not installed
- **THEN** the check is `ok` with `model-a` and `model-b`

#### Scenario: Reset empties the pools
- **WHEN** `resetFixture` runs after runtimes with models, deciders, strategy `random` and reviewer independence were stored
- **THEN** no runtime, worker model or decider entry is left, the strategy is `ordered` and reviewer independence is off

#### Scenario: Built executable has no scripted probe
- **WHEN** the development adapters are read without `LIVESPEC_DEV_FIXTURE=1`
- **THEN** they hold no agent probe and no provider catalog
