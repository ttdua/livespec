## MODIFIED Requirements

### Requirement: Timeline request budget
Opening a change, Shaping or session dialog SHALL make the same number of remote requests and of module service reads whatever its number of rows, units, reviews, requests and sessions, plus at most one reference batch and one forge batch and, when it shows forge items without a copy or with an old one, one refresh request per 100 items. Expanding a row SHALL make one further request, plus at most those batches and that refresh.

#### Scenario: Small and large timeline
- **WHEN** the dialog of a change with 3 steps and 1 unit is opened, and the dialog of a change with 60 steps, 20 units, 40 reviews and 10 sessions
- **THEN** both make the same number of remote requests and of service reads
