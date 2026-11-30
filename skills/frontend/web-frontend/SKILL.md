---
name: web-frontend
description: 'Use when building or modifying web frontend code. Covers Vue, Tailwind CSS, Vite, dark/light mode, responsive design, and frontend tooling. For other UI types (desktop, Qt, etc.), use the dedicated skill for that domain. If the project has a dedicated frontend skill, follow that instead.'
author: hugobatista
---

## Prerequisites

None for this skill. It edits frontend sources; the project's own Node, Vite, and Tailwind toolchain is used to build and run it.

## Guidelines

- **Build tool**: [Vite](https://vitejs.dev/) · **Frontend**: [Vue](https://vuejs.org/) · **Styling**: [Tailwind CSS](https://tailwindcss.com/) — read the pinned version in `package.json` before relying on an API detail; latest docs describe majors this project may not run
- **Theming**: implement dark/light mode switching
- **Responsive**: mobile-first layout adapting across all screen sizes
- No comments in template/style blocks for self-explanatory markup
