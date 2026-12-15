# Project Instructions

## Page creation / development prompts (Arabic user preference)

When the user gives a prompt to create or develop a page, always follow this rule:

1. **First check whether the page already exists** in the project (inspect the folder/file structure and routes).
2. **If it exists:** compare the existing implementation with the features requested in the prompt.
   - If requested features are missing → **add them to the existing code** without rewriting/breaking what already works.
   - If all requested features already exist → tell the user **"موجودة ومكتملة ولا تحتاج لتطوير"** (exists and complete, no development needed).
3. **If it does not exist:** create it from scratch according to the prompt.

This rule applies automatically to every page-related prompt; the user should not need to repeat it.

## Page completeness standard (10 levels — mandatory)

A page is never "complete" just because its UI exists. Judge it on 10 levels:
1 UI · 2 Business logic · 3 Integrations · 4 Permissions (per-operation RBAC) · 5 Data integrity (no dup/loss/conflict) ·
6 Exception handling (clear errors, safe retry) · 7 Analytics (real indicators) · 8 Audit (who/what/when/why) ·
9 Tests (pass/fail/stress) · 10 Production (real-branch pilot).

- Register every developed page in `src/config/restaurantPageCompleteness.ts` (`PAGE_COMPLETENESS_REGISTRY`).
- `test/page-completeness.test.ts` is the gate: levels 1, 2, 4, 9 are hard-required for every registered page;
  levels 3, 5, 6, 7, 8 are reported per page in `docs/restaurant-page-completeness.md`.
- **Level 10 is manual only** — never claim it from this environment. Report pages as
  "complete candidate (1-9)" with their score and any missing levels, never as production-verified.
- When reporting a finished page to the user, state its level score (e.g. 9/9 candidate, 8/9 with named gaps).
