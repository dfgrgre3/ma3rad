# Project Instructions

## Page creation / development prompts (Arabic user preference)

When the user gives a prompt to create or develop a page, always follow this rule:

1. **First check whether the page already exists** in the project (inspect the folder/file structure and routes).
2. **If it exists:** compare the existing implementation with the features requested in the prompt.
   - If requested features are missing → **add them to the existing code** without rewriting/breaking what already works.
   - If all requested features already exist → tell the user **"موجودة ومكتملة ولا تحتاج لتطوير"** (exists and complete, no development needed).
3. **If it does not exist:** create it from scratch according to the prompt.

This rule applies automatically to every page-related prompt; the user should not need to repeat it.
