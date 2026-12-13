# ApplyFlow

Find a role, compare it with your experience, and save it with a deadline and a link to the posting. Track progress through **Interested, Applied, Interview, Offer, Rejected and Withdrawn** in a private React dashboard.

[Dashboard](frontend/src/App.tsx) · [Job discovery](backend/jobs.py) · [API](backend/main.py) · [Agensi companion](https://www.agensi.io/skills/applyflow-job-search-tracker)

## Quick start

On macOS or Linux with Python 3.13, Node.js 22.13+ or 24, npm and Git, run the following commands.

```sh
git clone https://github.com/FurkanT06/ApplyFlow.git
cd ApplyFlow
bash start-local.sh
```

Open [the dashboard](http://127.0.0.1:8000/dashboard/) and register a local account. The launcher installs dependencies, builds React and serves both the UI and API on your machine. Stop with Ctrl+C. Restarting with a new signing key signs you out but keeps saved jobs.

### Try a full workflow

1. Open **Find jobs & compare fit**. Paste one job title followed by its description. Add a second job, then enter a short skills summary and rank the roles.
2. Click **Track job**, check the employer, location and URL, and enter the verified deadline. New leads start as Interested. Click **Deadline** to sort and **Edit** to change a date or posting.
3. Move a job to Applied when you submit it. Search by employer, title or location, or narrow the list by stage.

### Optional services

| Capability | Setup and behavior |
| --- | --- |
| Google Jobs and Indeed | Open either board directly without a key. For results inside ApplyFlow, set `SEARCHAPI_KEY` in the backend environment for [Google Jobs](https://www.searchapi.io/docs/google-jobs) and [Indeed](https://www.searchapi.io/docs/indeed-jobs-api). Search sends the query and location. Each selected board uses a separate request and may cost money. |
| AI similarity | Run [Ollama](https://ollama.com/) on the same machine, run `ollama pull all-minilm`, and keep the service on port 11434. Set `OLLAMA_MODEL` to choose another installed embedding model. ApplyFlow compares text embeddings with cosine similarity. Without the model, the UI labels the keyword fallback. Neither score predicts your hiring chances. |
| PostgreSQL | Point `DATABASE_URL` at an existing database using `postgresql://USER:PASSWORD@HOST:5432/DBNAME`. The account needs permission to create tables and indexes and update the schema. Otherwise SQLite keeps data in `backend/applyflow.db`. Switching databases does not transfer rows. |
| Access | The API hashes passwords and issues one-hour dashboard sessions. The server never stores the profile text used for ranking. Search keys stay on the server. |

Use a private `backend/.env` for local settings. Keep this server on loopback. Registration is open to anyone who can reach it. Search defaults to a shared daily limit of 20 board calls per server process, configurable via `SEARCH_DAILY_LIMIT`. Restarts reset the counter. Set a hard spending limit at the provider where available.

### Connect the Agensi skill

The [ApplyFlow Job Search Tracker](https://www.agensi.io/skills/applyflow-job-search-tracker) can continue to use local JSON files. The web dashboard runs separately on your computer. Agensi's optional job searches use its own tool pricing.

- **Files** — In **Connect Agensi or move a tracker**, import a version 1 tracker from the skill. Imports add up to 2,000 jobs at a time, skipping duplicates and keeping existing statuses. Export downloads an independent snapshot for offline use. Avoid committing these files.
- **Direct updates with skill 2.0** — On the same machine, click **Copy agent token** and set `APPLYFLOW_AGENT_TOKEN` privately in the local agent's environment. Never paste tokens in prompts or commit them. The agent must be able to reach `127.0.0.1:8000`. Ask it to use dashboard mode and click **Refresh jobs** after updates. The 30-minute token can list, add and edit jobs. It cannot delete, run searches or issue another token. Signing out does not revoke it early.

### Upgrading

Back up your database first. Start one API instance for the first upgrade. The startup migration adds nullable deadlines, URLs and normalized identity keys to the original four-stage schema. It preserves earlier duplicate rows. Resolve those manually if desired. New duplicates are rejected per account by company, title and location, ignoring case and redundant spacing.

## Run locally

For separate development servers, use Python 3.13, a recent Node.js 22 release and npm. These commands use a macOS or Linux shell.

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
| POST | `/api/applications/import` | Add missing jobs from a tracker |
| POST | `/api/jobs/search` | Search configured job providers |
| POST | `/api/jobs/match` | Compare up to 20 job descriptions |
| POST | `/api/agent/session` | Issue a limited companion token |

## Tests

The [11 backend tests](backend/test_main.py) cover health, application changes, invalid fields, missing records, unauthenticated requests, invalid tokens and incorrect passwords. Each test uses a temporary SQLite database for its application requests.

Stop the development server and run the tests from `backend` in the same activated shell, with `JWT_SECRET_KEY` set and `DATABASE_URL` unset.

```sh
python -m pytest -v
```
