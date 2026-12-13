import jwt
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from auth import JWT_SECRET_KEY, JWT_ALGORITHM

import os
from pathlib import Path
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from datetime import date
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import hash_password, verify_password, create_access_token
from database import engine, get_db
from models import identity, initialize_database
from jobs import JobSearch, MatchRequest, find_jobs, match_jobs
from models import Application as ApplicationModel, User


# --------------------
# Pydantic models
# --------------------

ApplicationStatus = Literal[
    "Interested", "Applied", "Interview", "Offer", "Rejected", "Withdrawn"
]


class ApplicationCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    company: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=160)
    location: str = Field(
        default="Not specified", min_length=1, max_length=120
    )
    status: ApplicationStatus = "Applied"
    deadline: date | None = None
    source_url: HttpUrl | None = Field(default=None, max_length=2048)


class ImportedApplication(ApplicationCreate):
    date_added: date = Field(default_factory=date.today)


class Tracker(BaseModel):
    version: Literal[1] = 1
    applications: list[ImportedApplication] = Field(max_length=2000)


class ApplicationUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    company: str | None = Field(default=None, min_length=1, max_length=120)
    role: str | None = Field(default=None, min_length=1, max_length=160)
    location: str | None = Field(default=None, min_length=1, max_length=120)
    status: ApplicationStatus | None = None
    deadline: date | None = None
    source_url: HttpUrl | None = Field(default=None, max_length=2048)


class Application(ApplicationCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    date_added: date


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


# --------------------
# FastAPI setup
# --------------------

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database(engine)
    yield


app = FastAPI(
    title="ApplyFlow API",
    description="API for tracking job applications.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        bearer_scheme
    ),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        if not JWT_SECRET_KEY:
            raise RuntimeError("JWT_SECRET_KEY is not configured")

        payload = jwt.decode(
            credentials.credentials,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
        )

        user_id = int(payload["sub"])

    except (jwt.InvalidTokenError, KeyError, ValueError, TypeError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if payload.get("scope") == "tracker":
        route = request.scope["route"].path
        allowed = {("GET", "/api/applications"), ("POST", "/api/applications"),
                   ("PATCH", "/api/applications/{application_id}")}
        if (request.method, route) not in allowed:
            raise HTTPException(403, "This session can only list, add or update tracked jobs.")

    user = db.get(User, user_id)

    if user is None:
        raise HTTPException(
            status_code=401,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


# --------------------
# Health endpoints
# --------------------

@app.get("/")
def root():
    return {
        "message": "Welcome to ApplyFlow API",
        "status": "running",
    }


@app.get("/health")
def health_check():
    return {"status": "healthy"}


# --------------------
# Application endpoints
# --------------------


@app.get("/api/applications", response_model=list[Application])
def list_applications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return db.scalars(
        select(ApplicationModel)
        .where(ApplicationModel.user_id == current_user.id)
        .order_by(
            ApplicationModel.date_added.desc(),
            ApplicationModel.id.desc(),
        )
    ).all()


def key_for(item):
    return identity(item.company, item.role, item.location)


def fields_for(payload):
    fields = payload.model_dump(exclude_unset=True)
    if fields.get("source_url") is not None:
        fields["source_url"] = str(fields["source_url"])
    return {name: value for name, value in fields.items()
            if value is not None or name in ("deadline", "source_url")}


def owned(db, user_id, application_id):
    record = db.scalar(select(ApplicationModel).where(
        ApplicationModel.id == application_id, ApplicationModel.user_id == user_id
    ))
    if record is None:
        raise HTTPException(404, "Application not found")
    return record


def reject_duplicate(db, user_id, key, exclude_id=None):
    # Unindexed rows can be pre-upgrade duplicates whose original was deleted.
    query = select(ApplicationModel).where(
        ApplicationModel.user_id == user_id,
        (ApplicationModel.identity_key == key) | ApplicationModel.identity_key.is_(None),
    )
    for row in db.scalars(query):
        if row.id != exclude_id and key_for(row) == key:
            raise HTTPException(409, "Already tracked. Edit the existing record instead.")


def commit(db):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Record conflict. Refresh the tracker and retry.") from exc


@app.post("/api/applications", response_model=Application, status_code=201)
def create_application(payload: ApplicationCreate, db: Session = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    key = key_for(payload)
    reject_duplicate(db, current_user.id, key)
    record = ApplicationModel(**fields_for(payload), user_id=current_user.id, identity_key=key)
    db.add(record)
    commit(db)
    db.refresh(record)
    return record


@app.post("/api/applications/import")
def import_tracker(payload: Tracker, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    seen = {key_for(row) for row in db.scalars(
        select(ApplicationModel).where(ApplicationModel.user_id == current_user.id)
    )}
    added = 0
    for item in payload.applications:
        key = key_for(item)
        if key in seen:
            continue
        db.add(ApplicationModel(**fields_for(item), user_id=current_user.id, identity_key=key))
        seen.add(key)
        added += 1
    commit(db)
    return {"added": added, "skipped": len(payload.applications) - added}


@app.patch("/api/applications/{application_id}", response_model=Application)
def update_application(application_id: int, payload: ApplicationUpdate,
                       db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    record = owned(db, current_user.id, application_id)
    original_key = key_for(record)
    for name, value in fields_for(payload).items():
        setattr(record, name, value)
    key = key_for(record)
    if key != original_key:
        with db.no_autoflush:
            reject_duplicate(db, current_user.id, key, application_id)
        record.identity_key = key
    commit(db)
    db.refresh(record)
    return record


@app.delete("/api/applications/{application_id}", status_code=204)
def delete_application(application_id: int, db: Session = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    record = owned(db, current_user.id, application_id)
    db.delete(record)
    commit(db)
    return Response(status_code=204)


@app.post("/api/agent/session", response_model=TokenResponse)
def agent_session(response: Response, current_user: User = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    return TokenResponse(access_token=create_access_token(current_user.id, tracker_only=True))


@app.post("/api/jobs/search")
async def search(payload: JobSearch, current_user: User = Depends(get_current_user)):
    return await find_jobs(payload)


@app.post("/api/jobs/match")
async def match(payload: MatchRequest, current_user: User = Depends(get_current_user)):
    return await match_jobs(payload)


# --------------------
# Authentication endpoints
# --------------------

@app.post(
    "/auth/register",
    response_model=UserResponse,
    status_code=201,
)
def register_user(
    payload: UserRegister,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower()

    user = User(
        email=email,
        hashed_password=hash_password(payload.password),
    )

    db.add(user)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Email already registered",
        )

    db.refresh(user)
    return user


@app.post(
    "/auth/login",
    response_model=TokenResponse,
)
def login_user(
    payload: UserLogin,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower()

    user = db.scalar(
        select(User).where(User.email == email)
    )

    if user is None or not verify_password(
        payload.password,
        user.hashed_password,
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = create_access_token(user.id)

    return TokenResponse(access_token=token)


# The single-process local launcher builds the React app with this base path.
dashboard_dir = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if os.getenv("APPLYFLOW_SERVE_DASHBOARD") == "1" and dashboard_dir.is_dir():
    app.mount("/dashboard", StaticFiles(directory=dashboard_dir, html=True), name="dashboard")
