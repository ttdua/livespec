---
paths: ["src/limits/**"]
---

# rate-limit Specification

## Purpose

Caps requests.

## Requirements

### Requirement: Per-IP cap
The API SHALL cap requests per IP.

#### Scenario: rejects 101st request
- **WHEN** a client sends 101 requests in a minute
- **THEN** the 101st request is rejected
