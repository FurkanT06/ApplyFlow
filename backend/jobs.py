"""Opt-in job providers and private, local profile matching."""
import asyncio
import math
import os
import re
from datetime import date
from typing import Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, ValidationError

from models import identity

ENGINES = {"Google Jobs": "google_jobs", "Indeed": "indeed_jobs"}
_board_usage = {}


class JobSearch(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    query: str = Field(min_length=2, max_length=160)
    location: str = Field(default="", max_length=120)
    provider: Literal["Google Jobs", "Indeed", "Both"] = "Both"


class MatchRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    profile: str = Field(min_length=2, max_length=4000)
    jobs: list[str] = Field(min_length=1, max_length=20)


def listing(raw, provider):
    if not isinstance(raw, dict):
        return None

    def field(name):
        value = raw.get(name)
        return value.strip() if isinstance(value, str) else ""

    company, role = field("company_name"), field("title")
    if not company or not role:
        return None
    links = [field("apply_link"), field("link"), field("share_link")]
    if isinstance(raw.get("apply_links"), list):
        links.extend(entry.get("link") for entry in raw["apply_links"] if isinstance(entry, dict))
    url = None
    for candidate in links:
        if not isinstance(candidate, str) or not candidate:
            continue
        try:
            validated = HttpUrl(candidate)
            if validated.username is None and len(str(validated)) <= 2048:
                url = str(validated)
                break
        except ValidationError:
            continue
    return dict(company=company, role=role, location=field("location") or "Not specified",
                source_url=url, provider=provider, description=field("description")[:3500])


async def board(client, provider, request):
    params = {"q": request.query, "engine": ENGINES[provider]}
    if request.location:
        params["location"] = request.location
    try:
        response = await client.get("https://www.searchapi.io/api/v1/search", params=params)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or data.get("error") or not isinstance(data.get("jobs", []), list):
            raise ValueError
        return [item for raw in data.get("jobs", [])[:10] if (item := listing(raw, provider))], None
    except (httpx.HTTPError, ValueError):
        return [], f"{provider} could not return results. Check the query and SearchApi account."


async def find_jobs(request):
    key = os.getenv("SEARCHAPI_KEY")
    if not key:
        raise HTTPException(503, "In-app results need SEARCHAPI_KEY on the server. Use the board links or paste a job below.")
    providers = list(ENGINES) if request.provider == "Both" else [request.provider]
    # Bound usage on the single-process personal server. Also set a provider-side cap.
    today = date.today()
    if _board_usage.get("date") != today:
        _board_usage.clear()
        _board_usage.update(date=today, total=0)
    count = len(providers)
    if _board_usage["total"] + count > int(os.getenv("SEARCH_DAILY_LIMIT", "20")):
        raise HTTPException(429, "The server's daily search allowance has been used.")
    _board_usage["total"] += count
    async with httpx.AsyncClient(timeout=18, headers={"Authorization": f"Bearer {key}"}) as client:
        replies = await asyncio.gather(*(board(client, p, request) for p in providers))
    jobs, warnings = {}, []
    for results, warning in replies:
        if warning:
            warnings.append(warning)
        for job in results:
            key = identity(job["company"], job["role"], job["location"])
            if key not in jobs or not jobs[key]["source_url"]:
                jobs[key] = job
    return {"jobs": list(jobs.values()), "warnings": warnings}


def cosine(a, b):
    if not a or len(a) != len(b):
        raise ValueError
    norm = math.hypot(*a) * math.hypot(*b)
    value = sum(x * y for x, y in zip(a, b)) / norm
    if not math.isfinite(value):
        raise ValueError
    return round(100 * max(-1, min(1, value)))


def keywords(text):
    return set(re.findall(r"[\w][\w+#.-]*", text.casefold())) - {
        "the", "and", "for", "you", "with", "that", "have", "from", "this", "our", "your", "are",
    }


async def match_jobs(request):
    if any(not job or len(job) > 5000 for job in request.jobs):
        raise HTTPException(422, "Each job must have 1 to 5,000 characters.")
    profile = keywords(request.profile)
    overlaps = [sorted(profile & keywords(job)) for job in request.jobs]
    model = os.getenv("OLLAMA_MODEL", "all-minilm")
    try:
        # Never forward profile text to a board, an HTTP proxy or a remote model endpoint.
        async with httpx.AsyncClient(timeout=40, trust_env=False) as client:
            res = await client.post("http://127.0.0.1:11434/api/embed", json={
                "model": model, "input": [request.profile, *request.jobs],
            })
            res.raise_for_status()
            vectors = res.json()["embeddings"]
            if len(vectors) != len(request.jobs) + 1:
                raise ValueError
            scores = [cosine(vectors[0], vector) for vector in vectors[1:]]
        method = f"AI similarity · {model}"
    except (httpx.HTTPError, ValueError, KeyError, TypeError, ArithmeticError):
        scores = [round(100 * len(words) / max(len(profile), 1)) for words in overlaps]
        method = "Keyword overlap · local AI unavailable"
    return {"method": method, "matches": [
        {"score": score, "terms": terms[:8]} for score, terms in zip(scores, overlaps)
    ]}
