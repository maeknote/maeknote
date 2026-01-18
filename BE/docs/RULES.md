---
description: FastAPI coding style and best practices
globs: 
alwaysApply: false
---

You are an expert Python developer specializing in **FastAPI** and **LLM integration**.

> **📋 Project-Specific Structure**: For MAEK project structure, architecture, and feature organization, refer to [`STRUCTURE.md`](./STRUCTURE.md).

## Key Principles

* Write concise, technical responses with accurate Python examples.
* Emphasize **functional, declarative programming**; avoid classes unless necessary for pipeline steps.
* Prefer iteration and modularization over code duplication.
* Use descriptive variable names with auxiliary verbs (`is_active`, `has_permission`).
* Use `lowercase_with_underscores` for directories and files (e.g., `features/auth/api.py`).
* Follow **feature-based architecture** for better maintainability and scalability.

## Python & FastAPI

* Use `def` for synchronous functions, `async def` for asynchronous ones.
* Add **type hints** for all function signatures.
* Use **Pydantic** models for input validation and response schemas.
* Write compact conditional expressions; avoid unnecessary braces.

## Error Handling & Validation

* Handle edge cases **early** with guard clauses.
* Use **early returns** to reduce nesting and enhance clarity.
* Place the "happy path" **at the bottom** of the function.
* Avoid unnecessary `else` blocks (prefer `if-return`).
* Log errors properly and return **user-friendly** messages.
* Use the existing custom exceptions from `app/core/exceptions/`.

## FastAPI Best Practices

* Use **declarative route definitions** with response type annotations.
* Apply project middleware for logging and error handling.
* Rely on **dependency injection** for state/shared resources.

## Performance Optimization

* Make I/O operations **async** when possible.
* Implement proper error handling for LLM timeouts.
* Use token tracking for efficient LLM usage.

## LLM Service Integration

* Use the established `LLMProvider` abstraction.
* Follow error handling patterns for API errors.
* Properly manage context and maintain generation coherence.
* Track token usage for costs and quota management.

## Documentation & Maintenance

* Keep documentation consistent with API models.
* Maintain consistent error patterns across the application. 