"""The local stand-in for Supabase Auth must behave like the part of it that the web app uses."""

import jwt
import pytest
from fastapi.testclient import TestClient

SECRET = "local-secret-that-is-long-enough-123456"


@pytest.fixture
def auth(pg):
    from dev.auth_server import create_auth_app

    with TestClient(create_auth_app(pg["admin"], SECRET, "http://127.0.0.1:9999")) as c:
        yield c


def test_sign_up_sign_in_refresh_and_sign_out(auth):
    body = {"email": "Ana@Example.test", "password": "correct horse 1"}
    session = auth.post("/signup", json=body).json()
    claims = jwt.decode(session["access_token"], SECRET, algorithms=["HS256"], audience="authenticated")
    assert claims["sub"] == session["user"]["id"] and claims["iss"] == "http://127.0.0.1:9999"
    assert auth.post("/signup", json=body).status_code == 422
    assert auth.post("/token?grant_type=password", json={**body, "password": "wrong"}).status_code == 400
    again = auth.post("/token?grant_type=password", json=body).json()
    fresh = auth.post("/token?grant_type=refresh_token", json={"refresh_token": again["refresh_token"]})
    assert fresh.status_code == 200
    reused = auth.post("/token?grant_type=refresh_token", json={"refresh_token": again["refresh_token"]})
    assert reused.status_code == 400, "a refresh token works once"
    headers = {"Authorization": f"Bearer {fresh.json()['access_token']}"}
    assert auth.post("/logout", headers=headers).status_code == 204
    assert (
        auth.post("/token?grant_type=refresh_token", json={"refresh_token": fresh.json()["refresh_token"]}).status_code
        == 400
    )


def test_short_passwords_are_refused(auth):
    assert auth.post("/signup", json={"email": "b@example.test", "password": "short"}).status_code == 422


def test_it_refuses_to_run_outside_development(pg, monkeypatch):
    from dev.auth_server import create_auth_app

    monkeypatch.setenv("IZIP_ENVIRONMENT", "production")
    with pytest.raises(RuntimeError):
        create_auth_app(pg["admin"], SECRET, "x")
