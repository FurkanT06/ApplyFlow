
const API_URL =
  import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

export const STATUSES = [
  "Interested",
  "Applied",
  "Interview",
  "Offer",
  "Rejected",
  "Withdrawn",
] as const;

export type ApplicationStatus = (typeof STATUSES)[number];

export type Application = {
  id: number;
  company: string;
  role: string;
  status: ApplicationStatus;
  location: string;
  date_added: string;
  deadline: string | null;
  source_url: string | null;
};

export type CreateApplicationData = {
  company: string;
  role: string;
  status?: ApplicationStatus;
  location?: string;
  deadline?: string | null;
  source_url?: string | null;
};


async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = sessionStorage.getItem("applyflow_token");

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))).detail;
    if (response.status === 401 && token) {
      logoutUser();
      window.dispatchEvent(new Event("applyflow:expired"));
    }
    throw new Error(typeof detail === "string" ? detail : "Check the fields and try again.");
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function listApplications(
  signal?: AbortSignal,
): Promise<Application[]> {
  return request<Application[]>("/api/applications", {
    signal,
  });
}

export function createApplication(
  data: CreateApplicationData,
): Promise<Application> {
  return request<Application>("/api/applications", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateApplicationStatus(
  id: number,
  status: ApplicationStatus,
): Promise<Application> {
  return request<Application>(`/api/applications/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}


export function deleteApplication(id: number) {
  return request<void>(`/api/applications/${id}`, { method: "DELETE" });
}

export function editApplication(id: number, data: CreateApplicationData) {
  return request<Application>(`/api/applications/${id}`, {
    method: "PATCH", body: JSON.stringify(data),
  });
}

function post<T>(path: string, data: unknown) {
  return request<T>(path, { method: "POST", body: JSON.stringify(data) });
}

export type Job = Pick<Application, "company" | "role" | "location" | "source_url"> & {
  provider: string;
  description: string;
};

export function searchJobs(query: string, location: string, provider: string) {
  return post<{ jobs: Job[]; warnings: string[] }>("/api/jobs/search", {query, location, provider});
}

export type Ranking = { method: string; matches: { score: number; terms: string[] }[] };

export function matchJobs(profile: string, jobs: string[]) {
  return post<Ranking>("/api/jobs/match", { profile, jobs });
}

export function importTracker(data: unknown) {
  return post<{ added: number; skipped: number }>("/api/applications/import", data);
}

export function agentSession() {
  return post<AuthResponse>("/api/agent/session", {});
}

export type AuthResponse = {
  access_token: string;
  token_type: string;
};

export type UserResponse = {
  id: number;
  email: string;
};

export async function registerUser(
  email: string,
  password: string,
): Promise<UserResponse> {
  return request<UserResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function loginUser(
  email: string,
  password: string,
): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}


export function saveToken(token: string): void {
  sessionStorage.setItem("applyflow_token", token);
}

export function getToken(): string | null {
  return sessionStorage.getItem("applyflow_token");
}

export function logoutUser(): void {
  sessionStorage.removeItem("applyflow_token");
}
