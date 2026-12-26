## ADDED Requirements

### Requirement: Every failed issue step is reported
When the application works through the issues of a merged or abandoned change and the step of more than one issue fails, the first failure SHALL fail the step, so that it is repeated, and each further failure SHALL be logged as one warning with the change id, the issue number and the failed operation with its code, or the error name when no operation answered. The log MUST NOT hold a message of the forge or a text of an issue. One failed issue MUST NOT hold back the others.

#### Scenario: Two issues fail
- **WHEN** change A with linked issues 12, 13 and 14 is merged, closing issue 12 fails with `unavailable` and closing issue 13 fails with `unauthorized`
- **THEN** the step fails with the failure of issue 12, one warning names change A, issue 13, `closeIssue` and `unauthorized`, and issue 14 is closed

#### Scenario: One issue fails
- **WHEN** only the step of issue 12 fails
- **THEN** the step fails with that failure and no warning about an issue is logged
