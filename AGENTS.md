# Workspace Standards & Documentation Hierarchy (SSOT)

This workspace enforces a strict **Single Source of Truth (SSOT)** documentation hierarchy to eliminate documentation drift, cognitive overhead, and conflicting requirements.

## 1. Documentation Single Source of Truth (SSOT) Matrix

| Document | Primary Role | When to Modify | Level of Detail |
| :--- | :--- | :--- | :--- |
| **`PRD.md`** | **Why & What** (Product Vision & Personas) | Only when core product goals, target user personas, or high-level milestones change. | High-level (No code snippets, no CSS tokens, no schemas). |
| **`REQUIREMENTS.md`** | **Invariants & Rules** (System Boundaries & Non-Negotiables) | Only when cross-cutting system constraints change (e.g. Safety Engine boundary, unified API contracts, rate limits). | High-level architectural contracts & non-negotiables. |
| **`Plan.md`** | **Roadmap & Progress Tracker** (High-Level Overview) | When marking completed subphases (`[x]`) or reviewing multi-phase milestones (Parts 0–4). | High-level checklists and roadmap progress. |
| **`phases/PHASE<N>.md`** | **Active Execution Specification** | During active planning and implementation of that specific phase. | **Deep technical detail** (exact function signatures, regexes, token values, step-by-step logic). |
| **`phases/PHASE3_LEARNING.md`** | **Phase 3 Living Learning & Concepts Guide** | Before and during active implementation of Phase 3 subphases. | **Pedagogical deep-dive** (why, alternatives, mechanics, failure modes, real lessons learned). |
| **`DEVLOG.md`** | **Historical Record & Decisions** (Append-Only) | When finishing a subphase, milestone, or establishing an Architecture Decision Record (ADR). | **Strictly append-only log**. Never rewrite past entries. |
| **`FOLDER_STRUCTURE.md`** | **Directory & File Map** | When new top-level architectural modules, routes, or services are added. | Structural overview only. |
| **`INTERVIEW_PREP.md`** | **Interview Knowledge Base & System Design Mastery** | Updated progressively with trade-offs, Q&A, and deep architecture as each phase finishes. | Senior to Staff-level engineering deep-dive. |
| **`README.md`** | **Public Project Portfolio & Architecture Showcase** | After every subphase completion. | High-level architecture, test badges, verification matrix, test commands, and security invariants. |

---

## 2. Operating Rules for AI Agents & Developers

1. **Active Phase Spec is King**:
   - For Phase 3 (Subphases 3.1 to 3.8), `phases/PHASE3.md` is the authoritative specification for all queues, workers, configuration, endpoints, and behaviors.
   - Do not alter queue names, options, or specifications without checking `phases/PHASE3.md`.

2. **No Micro-Detail Duplication**:
   - Never copy low-level implementation details (such as CSS tokens, regex patterns, or specific variable names) into `PRD.md` or `REQUIREMENTS.md`.

3. **Checkmarks & Append-Only Logging Upon Completion**:
   - When an automated test suite passes (e.g., `node scripts/run-tests.js --test=3.1`):
     1. Mark the subphase complete with `[x]` in `Plan.md` and `phases/PHASE3.md`.
     2. Append a concise 3–5 line entry in `DEVLOG.md` documenting what was completed and verified.
     3. Update `README.md` (test suite count badge, verification matrix row, test commands, and architecture/repository tree if applicable).

4. **Continuous Interview Knowledge & Learning Sync**:
   - Whenever an architectural milestone, critical bug fix, or subphase is completed, update [`INTERVIEW_PREP.md`](file:///c:/Users/HP/Desktop/InForge/INTERVIEW_PREP.md) with the corresponding trade-offs, failure mode analyses, and interview question/answer pairs.
   - Progressively enrich [`phases/PHASE3_LEARNING.md`](file:///c:/Users/HP/Desktop/InForge/phases/PHASE3_LEARNING.md) with practical lessons learned, exact implementation patterns, gotchas, and empirical test observations as each subphase completes.



