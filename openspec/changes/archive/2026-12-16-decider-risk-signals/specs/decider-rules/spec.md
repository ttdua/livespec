## ADDED Requirements

### Requirement: Risk signals from files
The rules SHALL derive risk signals from file paths: `migration` when any file ends `.sql` or has a path segment `migrations`, the test of the `data` tag in "Unit tags inferred from files". The derivable signals SHALL be `RISK_SIGNALS`: `migration`. Each signal SHALL be listed once, and no other signal MUST be derived.

#### Scenario: Migration path
- **WHEN** the signals of `src/app.ts` and `db/migrations/002_add.ts` are derived
- **THEN** they are `["migration"]`

#### Scenario: SQL file
- **WHEN** the signals of `schema.sql` are derived
- **THEN** they are `["migration"]`

#### Scenario: Signal listed once
- **WHEN** the signals of `a.sql` and `db/migrations/001.ts` are derived
- **THEN** they are `["migration"]`

#### Scenario: No signal
- **WHEN** the signals of `src/auth/login.ts`, `.github/workflows/release.yml` and `web/Button.svelte` are derived
- **THEN** they are empty

#### Scenario: Same test as the data tag
- **WHEN** a file infers the `data` tag
- **THEN** it derives the signal `migration`, and a file that does not infer `data` derives none

### Requirement: Risk signal meanings
Each risk signal SHALL have a fixed meaning sent to the decider with it. `migration` SHALL mean: changes a database schema or data migration; applied when released, and reverting the code does not undo it.

#### Scenario: Meaning of migration
- **WHEN** the meaning of `migration` is read
- **THEN** it says the change touches a database schema or data migration that reverting the code does not undo
