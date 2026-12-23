# Repository Guidelines

## Project Structure & Module Organization

`backend/` contains the Flask API: route handlers are in `app/routes/`, business logic in `app/services/`, shared helpers in `app/utils/`, and the PostgreSQL schema in `migrations/schema.sql`. Backend unit tests live in `backend/tests/`. `frontend/` is a React and TypeScript app built with Vite; application code is under `src/`. Product and architecture planning documents are under `docs/delivery_partner_platform_docs/`. The frontend `dist/` directory is generated output; make source changes in `src/`.

## Build, Test, and Development Commands

Run the backend from `backend/` with its configured virtual environment:

```powershell
.\.venv\Scripts\python.exe run.py
python -m pytest
```

The first command starts the API; the second runs backend tests. Start the frontend from `frontend/` with `npm.cmd run dev`; `npm.cmd run build` runs TypeScript project checks and creates the production bundle, while `npm.cmd run preview` serves that bundle locally. The Vite server proxies `/api` to the local backend by default. Configure PostgreSQL and private credentials in `backend/.env` as described in `backend/README.md` before running the API.

## Coding Style & Naming Conventions

Follow the existing language conventions: Python modules and functions use `snake_case`; React components and TypeScript types use `PascalCase`, and ordinary variables use `camelCase`. Keep route handlers focused on HTTP concerns and put reusable business operations in services. Use clear, descriptive filenames consistent with neighboring files. No repository-wide formatter or linter is currently configured; preserve surrounding formatting and keep TypeScript builds clean.

## Testing Guidelines

Backend tests use pytest and are named `test_*.py`; add focused cases in `backend/tests/` for API or service changes. Run them with `python -m pytest` from `backend/`. Database integration tests, if added, must use an isolated test database. The frontend currently has no test script or configured test framework; at minimum, run `npm.cmd run build` after frontend changes.

## Commit & Pull Request Guidelines

Git history is not present in this checkout, so no established commit format can be confirmed. Use concise imperative commit subjects (for example, `Add partner approval guard`). Pull requests should explain the behavior changed, link a related issue when available, and include relevant test/build results. Add screenshots for visible UI changes and call out any database schema or configuration changes.
