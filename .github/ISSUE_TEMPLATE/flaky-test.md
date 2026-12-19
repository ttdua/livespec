---
name: Flaky test
about: Report a test that fails intermittently
labels: [flaky]
---

## Symptom

<!-- Test name, file, and how it fails (assertion, timeout, wrong order, port in use). -->

## Failing run

<!-- Link to the failing CI run or local command output. -->

## Class

<!-- One of: time / readiness / shared resource. -->

## Root cause evidence

<!-- What makes the outcome depend on timing, on an unobservable state, or on a shared OS resource. Cite the code line. -->

## Guard

<!-- The guard in tests/repo/test-determinism.test.ts that stops this class, or the new guard to add there. No retries or timeout raises. -->
