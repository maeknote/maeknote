# Database Basics

Databases organize notes as structured records. Each database is backed by a folder in your workspace and indexed by Maek Note.

This guide includes a working sample database: [Example Projects](./Example%20Projects).

## What to Store in a Database

Use databases for repeated items:

- Projects
- Tasks
- Research sources
- Reading lists
- Meeting notes
- Content ideas

## Views

Maek Note supports multiple database views:

- Table for dense editing and comparison.
- Kanban for status-based workflows.
- Calendar for date-based planning.
- Timeline for schedule and range-based work.

## Rows and Notes

A row represents an item in the database. Use the title as the durable name, then add structured fields for status, dates, tags, or other properties.

The sample database rows are ordinary Markdown files inside the database folder. You can open a row, edit its note body, and keep its structured values in frontmatter.

## Practical Setup

Start simple:

1. Open [Example Projects](./Example%20Projects).
2. Switch between Table, Kanban, Timeline, and Calendar views.
3. Open one row and inspect its frontmatter.
4. Create a database for one real workflow.
5. Add only the fields you need this week.
6. Link important notes to the database from the editor.

## Suggested Fields

For a project database:

| Field    | Type   | Purpose                 |
| -------- | ------ | ----------------------- |
| Status   | Select | Track stage             |
| Owner    | Text   | Record responsibility   |
| Due      | Date   | Plan review or delivery |
| Priority | Select | Sort important work     |

For a research database:

| Field    | Type     | Purpose                             |
| -------- | -------- | ----------------------------------- |
| Source   | Text     | Name of paper, post, or document    |
| Topic    | Select   | Cluster related material            |
| Reviewed | Checkbox | Track whether it has been processed |
| Notes    | Text     | Capture a short summary             |
