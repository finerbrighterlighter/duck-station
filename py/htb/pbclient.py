"""Small PocketBase REST client shared by the CLI and publish.

Usage:
    pb = PB.from_env()                      # editor account from editor.env
    pb.list("posts", filter="pending = true", sort="-date")
    pb.create("files", {"path": "/docs/x.pdf"}, files={"file": Path("x.pdf")})
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx

ENV_FILE = Path.home() / ".config" / "duck_station" / "editor.env"
PER_PAGE = 200


class PBError(RuntimeError):
    def __init__(self, status: int, method: str, path: str, body: Any):
        self.status = status
        self.body = body
        super().__init__(f"PocketBase {method} {path} -> {status}: {body}")


def read_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


class PB:
    def __init__(self, url: str, email: str, password: str, collection: str = "editors", timeout: float = 60):
        self.url = url.rstrip("/")
        self.email = email
        self.password = password
        self.collection = collection
        self.http = httpx.Client(base_url=self.url, timeout=timeout)
        self.token: str | None = None

    @classmethod
    def from_env(cls, path: Path | None = None) -> "PB":
        env = read_env(path or ENV_FILE)
        return cls(env["PB_URL"], env["PB_EDITOR_EMAIL"], env["PB_EDITOR_PASSWORD"])

    # --- auth and transport ---

    def auth(self) -> str:
        r = self.http.post(
            f"/api/collections/{self.collection}/auth-with-password",
            json={"identity": self.email, "password": self.password},
        )
        if r.status_code != 200:
            raise PBError(r.status_code, "POST", "auth-with-password", _body(r))
        self.token = r.json()["token"]
        return self.token

    def _request(self, method: str, path: str, **kw) -> httpx.Response:
        if self.token is None:
            self.auth()
        for attempt in (0, 1):
            r = self.http.request(method, path, headers={"Authorization": self.token or ""}, **kw)
            if r.status_code == 401 and attempt == 0:
                self.auth()
                continue
            break
        if r.status_code >= 400:
            raise PBError(r.status_code, method, path, _body(r))
        return r

    def close(self) -> None:
        self.http.close()

    # --- records ---

    def list(self, coll: str, filter: str = "", sort: str = "") -> list[dict]:
        items: list[dict] = []
        page = 1
        while True:
            params: dict[str, Any] = {"page": page, "perPage": PER_PAGE, "skipTotal": 1}
            if filter:
                params["filter"] = filter
            if sort:
                params["sort"] = sort
            batch = self._request("GET", f"/api/collections/{coll}/records", params=params).json()["items"]
            items.extend(batch)
            if len(batch) < PER_PAGE:
                return items
            page += 1

    def get(self, coll: str, id: str) -> dict:
        return self._request("GET", f"/api/collections/{coll}/records/{id}").json()

    def find_one(self, coll: str, filter: str) -> dict | None:
        params = {"page": 1, "perPage": 1, "skipTotal": 1, "filter": filter}
        items = self._request("GET", f"/api/collections/{coll}/records", params=params).json()["items"]
        return items[0] if items else None

    def create(self, coll: str, data: dict, files: dict[str, Path | list[Path]] | None = None) -> dict:
        return self._send("POST", f"/api/collections/{coll}/records", data, files)

    def update(self, coll: str, id: str, data: dict, files: dict[str, Path | list[Path]] | None = None) -> dict:
        return self._send("PATCH", f"/api/collections/{coll}/records/{id}", data, files)

    def delete(self, coll: str, id: str) -> None:
        self._request("DELETE", f"/api/collections/{coll}/records/{id}")

    def post_json(self, path: str, payload: dict[str, Any]) -> Any:
        return self._request("POST", path, json=payload).json()

    def _send(self, method: str, path: str, data: dict, files: dict | None) -> dict:
        if not files:
            return self._request(method, path, json=data).json()
        parts: list[tuple[str, tuple[str, bytes]]] = []
        for field, value in files.items():
            for p in value if isinstance(value, (list, tuple)) else [value]:
                p = Path(p)
                parts.append((field, (p.name, p.read_bytes())))
        form = {"@jsonPayload": json.dumps(data)} if data else {}
        return self._request(method, path, data=form, files=parts).json()


def _body(r: httpx.Response) -> Any:
    try:
        return r.json()
    except ValueError:
        return r.text
