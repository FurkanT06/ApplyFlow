# ApplyFlow dashboard

The dashboard uses React 19, TypeScript and Vite. It lets a signed-in user search applications, filter by stage and move a role from application to interview or offer.

[Full setup](../README.md#run-locally) · [Dashboard](src/App.tsx) · [Account forms](src/Auth.tsx) · [API client](src/api.ts)

## Start the client

Start the [FastAPI backend](../README.md#1-start-the-api) first. From the `frontend` directory, run the following commands with a recent Node.js 22 release.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The client uses `http://127.0.0.1:8000` by default. Set `VITE_API_URL` before starting Vite to use a different server. The backend’s `CORS_ORIGINS` must include the frontend origin. Keep the signing key on the server.

## Follow a status change

1. [Auth.tsx](src/Auth.tsx) handles account registration and login. The [API client](src/api.ts) stores the bearer token in session storage and attaches it to requests.
2. [App.tsx](src/App.tsx) fetches the user’s applications. Search matches company, role or location. Stage filters narrow the visible list while the dashboard counts cover all applications.
3. Choosing a new status updates the row immediately. The client then sends a `PATCH` request. If the server rejects it, the row reverts to the previous status and the dashboard displays an error.

To try the rollback locally, load a test application, stop the backend and change the status. Restart the backend before making the next edit.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check the client with ESLint |
| `npm run build` | Type-check the project and build the Vite bundle |
| `npm run preview` | Serve the built client locally |

[Backend tests](../backend/test_main.py) cover the API. The rollback exercise above is a manual browser check.
