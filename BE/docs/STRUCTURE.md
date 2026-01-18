---
description: MAEK Backend project structure and architecture
globs: 
alwaysApply: false
---

# MAEK Backend Project Structure

## Project Overview

The MAEK backend is a **FastAPI** application that runs as a subprocess spawned by Electron. It handles:
- Heavy AI processing (LLM interactions)
- File system operations
- RAG (Retrieval-Augmented Generation) logic
- Context processing for the MAEK Context Engine

## Architecture Context

Refer to `@docs/STRUCTURE.md` for the complete system architecture. The backend serves as **"The Brain"** in the Hybrid-Cloud architecture, processing agent logic and LLM interactions.

## Feature-Based Project Structure

Organize code by business domains/features rather than technical layers.

> **📋 TBD**: Detailed folder structure will be defined during implementation.

## Key Dependencies

* `fastapi` - API framework
* `uvicorn` - ASGI server (for local development)
* `pydantic` / `pydantic-ai` - Data validation and AI integration
* `anthropic` / `openai` - LLM provider clients
* `python-dotenv` - Environment configuration

## Communication with Electron

The backend communicates with the Electron frontend via HTTP:
- The Electron main process spawns the FastAPI server as a subprocess
- Communication happens over `localhost` HTTP endpoints
- The backend receives context from the client and processes it using LLM providers

## Key Responsibilities

1. **RAG Processing**: Handle retrieval and augmentation of context from local files
2. **LLM Integration**: Process user queries with context using various LLM providers
3. **File Operations**: Perform file system operations requested by the frontend
4. **Context Management**: Process and structure context for the MAEK Context Engine

## Error Handling

* Use custom exceptions from `app/core/exceptions/`
* Handle LLM API errors gracefully with proper timeout handling
* Return user-friendly error messages
* Log errors appropriately for debugging

## Performance Considerations

* Make I/O operations **async** when possible
* Implement proper error handling for LLM timeouts
* Use token tracking for efficient LLM usage
* Monitor performance, especially during context processing

## Project Structure Guidelines

* Follow **feature-based architecture** (Features → Shared → Core)
* Each feature should be self-contained with minimal cross-feature dependencies
* Maintain separation of concerns within each feature (API → Service → Repository)
* Use dependency injection for services
* Keep shared utilities in `app/shared/` for cross-feature usage
* Keep core application setup and configuration in `app/core/`
