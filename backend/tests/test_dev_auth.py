"""The local stand-in for Supabase Auth must behave like the part of it that the web app uses."""

import jwt
import pytest
from fastapi.testclient import TestClient

SECRET = "local-secret-that-is-long-enough-123456"


@pytest.fixture
def outbox(tmp_path):
    return tmp_path / "outbox.txt"


@pytest.fixture
def auth(pg, outbox):
    from dev.auth_server import create_auth_app

    with TestClient(create_auth_app(pg["admin"], SECRET, "http://127.0.0.1:9999", outbox)) as c:
        yield c


def last_code(outbox, email):
    lines = [line.split() for line in outbox.read_text(encoding="utf-8").splitlines()]
    return [code for who, code in lines if who == email][-1]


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


def sent_a_minute_ago(admin, email):
    admin.execute("update auth.users set recovery_sent_at = now() - interval '61 seconds' where email = %s", (email,))


def test_a_second_code_within_a_minute_is_rate_limited(auth, outbox, admin):
    email = "often@example.test"
    auth.post("/signup", json={"email": email, "password": "some password 1"})
    assert auth.post("/recover", json={"email": email}).status_code == 200
    first = last_code(outbox, email)
    again = auth.post("/recover", json={"email": email})
    assert again.status_code == 429 and again.json()["error_code"] == "over_email_send_rate_limit"
    assert last_code(outbox, email) == first, "no new code is sent while limited"
    ok = auth.post("/verify", json={"type": "recovery", "email": email, "token": first})
    assert ok.status_code == 200, "the first code still works"
    assert auth.post("/recover", json={"email": email}).status_code == 429, "using the code does not lift the limit"
    sent_a_minute_ago(admin, email)
    assert auth.post("/recover", json={"email": email}).status_code == 200


def test_unknown_emails_are_never_rate_limited(auth):
    for _ in range(3):
        assert auth.post("/recover", json={"email": "ghost@example.test"}).status_code == 200


def test_recovery_code_resets_the_password_once(auth, outbox):
    email, old, new = "reset@example.test", "old password 1", "new password 2"
    auth.post("/signup", json={"email": email, "password": old})
    assert auth.post("/recover", json={"email": email}).status_code == 200
    code = last_code(outbox, email)
    assert len(code) == 6 and code.isdigit()
    wrong = f"{(int(code) + 1) % 10**6:06d}"
    assert auth.post("/verify", json={"type": "recovery", "email": email, "token": wrong}).status_code == 403
    ok = auth.post("/verify", json={"type": "recovery", "email": email, "token": code})
    assert ok.status_code == 200 and ok.json()["access_token"]
    headers = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    changed = auth.put("/user", json={"password": new}, headers=headers)
    assert changed.status_code == 200 and changed.json()["email"] == email
    assert auth.post("/token?grant_type=password", json={"email": email, "password": old}).status_code == 400
    assert auth.post("/token?grant_type=password", json={"email": email, "password": new}).status_code == 200
    again = auth.post("/verify", json={"type": "recovery", "email": email, "token": code})
    assert again.status_code == 403 and again.json()["error_code"] == "otp_expired"


def test_recovery_code_expires_and_is_replaced(auth, outbox, admin):
    email = "expire@example.test"
    auth.post("/signup", json={"email": email, "password": "some password 1"})
    auth.post("/recover", json={"email": email})
    first = last_code(outbox, email)
    sent_a_minute_ago(admin, email)
    assert auth.post("/recover", json={"email": email}).status_code == 200
    second = last_code(outbox, email)
    if first != second:
        assert auth.post("/verify", json={"type": "recovery", "email": email, "token": first}).status_code == 403
    admin.execute("update auth.dev_recovery_codes set expires_at = now() - interval '1 second'")
    assert auth.post("/verify", json={"type": "recovery", "email": email, "token": second}).status_code == 403


def test_unknown_email_looks_like_a_sent_code(auth, outbox):
    assert auth.post("/recover", json={"email": "nobody@example.test"}).status_code == 200
    assert not outbox.exists() or outbox.read_text(encoding="utf-8") == ""
    bad = auth.post("/verify", json={"type": "recovery", "email": "nobody@example.test", "token": "123456"})
    assert bad.status_code == 403


def test_logout_others_keeps_this_session(auth):
    body = {"email": "multi@example.test", "password": "some password 1"}
    auth.post("/signup", json=body)
    a = auth.post("/token?grant_type=password", json=body).json()
    b = auth.post("/token?grant_type=password", json=body).json()
    headers = {"Authorization": f"Bearer {a['access_token']}"}
    assert auth.post("/logout?scope=others", headers=headers).status_code == 204
    assert auth.post("/token?grant_type=refresh_token", json={"refresh_token": b["refresh_token"]}).status_code == 400
    kept = auth.post("/token?grant_type=refresh_token", json={"refresh_token": a["refresh_token"]})
    assert kept.status_code == 200
    claims = jwt.decode(kept.json()["access_token"], SECRET, algorithms=["HS256"], audience="authenticated")
    assert (
        claims["session_id"]
        == jwt.decode(a["access_token"], SECRET, algorithms=["HS256"], audience="authenticated")["session_id"]
    )


def test_short_new_password_is_refused(auth):
    session = auth.post("/signup", json={"email": "short@example.test", "password": "some password 1"}).json()
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    refused = auth.put("/user", json={"password": "short"}, headers=headers)
    assert refused.status_code == 422 and refused.json()["error_code"] == "weak_password"
    assert auth.put("/user", json={"password": "x" * 201}, headers=headers).status_code == 422
    assert auth.put("/user", json={"password": "long enough"}).status_code == 401
