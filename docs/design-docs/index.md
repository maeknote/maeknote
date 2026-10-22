# Design Documents Index

> Architecture decisions, design rationale, system documentation

---

## Core Documents

| Document | Status | Description |
|----------|--------|-------------|
| [core-beliefs.md](./core-beliefs.md) | Active | Agent operating principles and core values |
| [html-page-runtime.md](./html-page-runtime.md) | Active | HTML pages that save workspace files: modes, page API, per-page origins, user grants |
| local-architecture.md | Planned | Local-first architecture rationale |
| file-format.md | Planned | Markdown + YAML Frontmatter specification |

---

## Verification Status

| Status | Meaning |
|--------|---------|
| **Active** | Currently in use and maintained |
| **Planned** | Documented but not yet implemented |
| **Deprecated** | No longer used, kept for reference |
| **Verified** | Reviewed and confirmed accurate |

---

## Adding New Design Documents

1. Create new `.md` file in this directory
2. Add entry to this index with status
3. Include rationale, alternatives considered, decision context
4. Link to related code and other documents

### Template

```markdown
# [Feature/System Name] Design

## Background
Why this decision was needed.

## Decision
What we decided to do.

## Alternatives Considered
Other options evaluated.

## Consequences
Trade-offs and impacts of this decision.

## References
- Related documents
- External resources
```
