# Workspace Standards & Documentation Hierarchy (SSOT)

This workspace enforces a strict **Single Source of Truth (SSOT)** documentation hierarchy to eliminate documentation drift, cognitive overhead, and conflicting requirements.

## 1. Documentation Single Source of Truth (SSOT) Matrix

| Document | Primary Role | When to Modify | Level of Detail |
| :--- | :--- | :--- | :--- |
| **`PRD.md`** | **Why & What** (Product Vision & Personas) | Only when core product goals, target user personas, or high-level milestones change. | High-level (No code snippets, no CSS tokens, no schemas). |
| **`REQUIREMENTS.md`** | **Invariants & Rules** (System Boundaries & Non-Negotiables) | Only when cross-cutting system constraints change (e.g. Safety Engine boundary, unified API contracts, rate limits). | High-level architectural contracts & non-negotiables. |
| **`Plan.md`** | **Roadmap & Progress Tracker** (High-Level Overview) | When marking completed subphases (`[x]`) or reviewing multi-phase milestones (Parts 0–4). | High-level checklists and roadmap progress. |
| **`phases/PHASE<N>.md`** | **Active Execution Specification** | During active planning and implementation of that specific phase. | **Deep technical detail** (exact function signatures, regexes, token values, step-by-step logic). |
| **`DEVLOG.md`** | **Historical Record & Decisions** (Append-Only) | When finishing a subphase, milestone, or establishing an Architecture Decision Record (ADR). | **Strictly append-only log**. Never rewrite past entries. |
| **`FOLDER_STRUCTURE.md`** | **Directory & File Map** | When new top-level architectural modules, routes, or services are added. | Structural overview only. |
| **`INTERVIEW_PREP.md`** | **Interview Knowledge Base & System Design Mastery** | Updated progressively with trade-offs, Q&A, and deep architecture as each phase finishes. | Senior to Staff-level engineering deep-dive. |

---

## 2. Operating Rules for AI Agents & Developers

1. **Active Phase Spec is King**:
   - For Phase 1 (Subphases 1.1 to 1.14), `phases/PHASE1.md` is the authoritative specification for all code, tokens, endpoints, and behaviors.
   - Do not invent tokens or alter specifications without checking `phases/PHASE1.md`.

2. **No Micro-Detail Duplication**:
   - Never copy low-level implementation details (such as CSS tokens, regex patterns, or specific variable names) into `PRD.md` or `REQUIREMENTS.md`.

3. **Checkmarks & Append-Only Logging Upon Completion**:
   - When an automated test suite passes (e.g., `node scripts/run-tests.js --test=1.7`):
     1. Mark the subphase complete with `[x]` in `Plan.md` and `phases/PHASE1.md`.
     2. Append a concise 3–5 line entry in `DEVLOG.md` documenting what was completed and verified.

4. **Continuous Interview Knowledge Sync**:
   - Whenever an architectural milestone, critical bug fix, or subphase is completed, update [`INTERVIEW_PREP.md`](file:///c:/Users/HP/Desktop/InForge/INTERVIEW_PREP.md) with the corresponding trade-offs, failure mode analyses, and interview question/answer pairs.

