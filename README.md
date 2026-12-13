# ApplyFlow

Track job applications from the first submission through interviews and offers. Each user has a dashboard with stage counts, a searchable list and a status filter. The React client calls a FastAPI backend that checks ownership on every application query.

[Dashboard](frontend/src/App.tsx) · [API routes](backend/main.py) · [Data model](backend/models.py) · [Backend tests](backend/test_main.py)

## Try the workflow

Register a local account and add two roles at the same company. Move one from **Applied** to **Interview**. Search for the company, filter by stage and check the dashboard counts. Sign in with a second account to see a separate list.

| Layer | Implementation |
| --- | --- |
| Interface | React, TypeScript and Vite. [API client](frontend/src/api.ts) sends the session token with requests. |
| Server | FastAPI and Pydantic validate fields and restrict status to Applied, Interview, Offer or Rejected. |
| Accounts | [Password hashing and JWT issuance](backend/auth.py) with a one-hour token lifetime. |
| Storage | [SQLAlchemy](backend/database.py) uses SQLite by default and supports a PostgreSQL connection via `DATABASE_URL`. |

## Run locally

Use Python 3.13, a recent Node.js 22 release and npm. These commands use a macOS or Linux shell.

### 1. Start the API

```sh
git clone https://github.com/FurkanT06/ApplyFlow.git
cd ApplyFlow/backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export JWT_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_hex(32))')"
fastapi dev main.py --host 127.0.0.1 --port 8000
```

The generated signing key lasts for this shell session. Generating a new key invalidates existing tokens. Keep it out of version control. Leave `DATABASE_URL` unset for a local `applyflow.db` file.

Open the [API documentation](http://127.0.0.1:8000/docs) to see the request schemas.

### 2. Start the dashboard

In a second terminal, start from the root of the cloned repository.

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The client defaults to `http://127.0.0.1:8000`. If the two services run on different addresses, set `VITE_API_URL` for the client and `CORS_ORIGINS` for the server.

## API reference

| Method | Path | Access |
| --- | --- | --- |
| GET | `/health` | Public health check |
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Exchange an email and password for a bearer token |
| GET | `/api/applications` | List the signed-in user's applications |
| POST | `/api/applications` | Add an application |
| PATCH | `/api/applications/{id}` | Update an owned application |
| DELETE | `/api/applications/{id}` | Delete an owned application |

## Tests

The [11 backend tests](backend/test_main.py) cover health, application changes, invalid fields, missing records, unauthenticated requests, invalid tokens and incorrect passwords. Each test uses a temporary SQLite database for its application requests.

Stop the development server and run the tests from `backend` in the same activated shell, with `JWT_SECRET_KEY` set and `DATABASE_URL` unset.

```sh
python -m pytest -v
```
