import time
import uuid

import jwt
import pytest
from fastapi.testclient import TestClient
from support import calls, drive, make_runner, new_run, plan, says, verdict

from api.main import create_app
from api.settings import Settings
from marketing.setup import build_provider
from marketing.team import marketing_team

SECRET = "test-secret-that-is-long-enough-for-hs256"
ISSUER = "http://auth.test"
POST = {"channel": "facebook", "title": "Opening", "body": "Our new branch opens Saturday.", "language": "en"}


def settings(**kw) -> Settings:
    return Settings(
        _env_file=None,
        **{
            "environment": "development",
            "database_url": "postgresql://unused",
            "auth_issuer": ISSUER,
            "auth_jwt_secret": SECRET,
            "llm_provider": "simulated",
            **kw,
        },
    )


@pytest.fixture(scope="module")
def client(db):
    with TestClient(create_app(settings(), db)) as c:
        yield c


def token(user, **claims) -> str:
    payload = {"sub": str(user), "aud": "authenticated", "iss": ISSUER, "exp": time.time() + 600, **claims}
    return jwt.encode({k: v for k, v in payload.items() if v is not None}, SECRET, algorithm="HS256")


@pytest.fixture
def as_user(client):
    def _as(user):
        def send(method, path, **kw):
            headers = {"Authorization": f"Bearer {token(user)}", **kw.pop("headers", {})}
            return client.request(method, f"/v1{path}", headers=headers, **kw)

        return send

    return _as


# ------------------------------------------------------------------ authentication
@pytest.mark.parametrize(
    "bad",
    [
        None,
        "garbage",
        token(uuid.uuid4(), exp=1),
        token(uuid.uuid4(), aud="other"),
        token(uuid.uuid4(), iss="http://evil"),
        token(uuid.uuid4(), exp=None),
        token("not-a-uuid"),
        token(uuid.uuid4(), is_anonymous=True),
        jwt.encode(
            {"sub": str(uuid.uuid4()), "aud": "authenticated", "iss": ISSUER, "exp": 9999999999}, None, algorithm="none"
        ),
        jwt.encode(
            {"sub": str(uuid.uuid4()), "aud": "authenticated", "iss": ISSUER, "exp": 9999999999},
            "x" * 40,
            algorithm="HS256",
        ),
    ],
)
def test_bad_tokens_are_refused(client, bad):
    response = client.get("/v1/me", headers={"Authorization": f"Bearer {bad}"} if bad else {})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthenticated"


def test_production_refuses_unsafe_settings():
    with pytest.raises(ValueError, match="simulated"):
        settings(environment="production", auth_jwt_secret=None, auth_jwks_url="https://x.test/jwks")
    with pytest.raises(ValueError, match="auth_jwks_url or auth_jwt_secret"):
        settings(auth_jwt_secret=None)


def test_only_the_process_that_calls_the_model_needs_its_key():
    api_side = settings(llm_provider="openai")
    with pytest.raises(ValueError, match="openai_api_key"):
        build_provider(api_side)
    assert build_provider(settings(llm_provider="openai", openai_api_key="test")).name == "openai"


def test_empty_environment_values_count_as_unset(monkeypatch):
    monkeypatch.setenv("IZIP_AUTH_JWKS_URL", "")
    assert settings().auth_jwks_url is None


def test_no_endpoint_except_health_is_public(client):
    paths = client.get("/openapi.json").json()["paths"]
    assert len(paths) > 15
    for path, methods in paths.items():
        if path.startswith("/health"):
            continue
        url = path.replace("{org_id}", str(uuid.uuid4())).replace("{kind}", "weekly_plan")
        for name in ("run_id", "approval_id", "content_id", "memory_id", "document_id"):
            url = url.replace(f"{{{name}}}", str(uuid.uuid4()))
        for method in methods:
            assert client.request(method, url, json={}).status_code == 401, f"{method} {path}"


# ------------------------------------------------------------------ tenants and roles
def test_signup_to_first_organization(as_user, make_user):
    me = as_user(make_user())
    assert me("GET", "/me").json()["organizations"] == []
    created = me("POST", "/orgs", json={"name": "Kape Co", "timezone": "Asia/Manila"})
    assert created.status_code == 201
    [org] = me("GET", "/me").json()["organizations"]
    assert (org["name"], org["role"], org["isOnboarded"]) == ("Kape Co", "owner", False)
    assert me("POST", "/orgs", json={"name": "X", "timezone": "Mars/Base"}).status_code == 422


def test_other_organizations_look_like_they_do_not_exist(as_user, make_org, make_user):
    org, _ = make_org()
    stranger = as_user(make_user())
    for method, path, body in [
        ("GET", "", None),
        ("GET", "/runs", None),
        ("GET", "/export", None),
        ("GET", "/memories", None),
        ("PATCH", "", {"name": "mine"}),
        ("POST", "/runs", {"objective": "x"}),
        ("POST", "/memories", {"kind": "fact", "content": "x"}),
    ]:
        response = stranger(method, f"/orgs/{org}{path}", json=body)
        assert response.status_code == 404, f"{method} {path}"


@pytest.mark.parametrize(
    "method,path,body,minimum",
    [
        ("POST", "/runs", {"objective": "Write a post"}, "editor"),
        ("POST", "/memories", {"kind": "fact", "content": "Open on Sundays"}, "editor"),
        ("POST", "/documents", {"title": "Menu", "content": "Barako 180"}, "editor"),
        ("PATCH", "/profile", {"industry": "Cafe"}, "manager"),
        ("PATCH", "/schedules/weekly_plan", {"isEnabled": True}, "manager"),
        ("PUT", "/pause", {"isPaused": True}, "manager"),
        ("PATCH", "", {"autonomyMode": "semi"}, "admin"),
        ("DELETE", "", {"confirmName": "Test Cafe"}, "owner"),
    ],
)
def test_roles(as_user, make_org, add_member, method, path, body, minimum):
    order = ["viewer", "editor", "manager", "admin", "owner"]
    org, _ = make_org()
    for role in order:
        status = as_user(add_member(org, role))(method, f"/orgs/{org}{path}", json=body).status_code
        if order.index(role) < order.index(minimum):
            assert status == 403, role
        else:
            assert status < 300, role


def test_settings_reject_tools_that_cannot_be_pre_authorized(as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    assert me("PATCH", f"/orgs/{org}", json={"autoActions": ["schedule_content"]}).status_code == 200
    assert me("PATCH", f"/orgs/{org}", json={"autoActions": ["pay_anything"]}).status_code == 422
    assert me("PATCH", f"/orgs/{org}", json={"planCode": "enterprise"}).status_code == 422
    assert me("PATCH", f"/orgs/{org}", json={"dailyLimitMicros": -1}).status_code == 422


# ------------------------------------------------------------------ runs
def test_a_run_request_is_queued_once_per_idempotency_key(as_user, admin, make_org):
    org, owner = make_org()
    me = as_user(owner)
    key = {"Idempotency-Key": "k1"}
    first = me("POST", f"/orgs/{org}/runs", json={"objective": "Write"}, headers=key)
    again = me("POST", f"/orgs/{org}/runs", json={"objective": "Write"}, headers=key)
    assert (first.status_code, again.status_code) == (201, 200)
    assert first.json()["id"] == again.json()["id"]
    assert me("POST", f"/orgs/{org}/runs", json={"objective": "Other"}, headers=key).status_code == 422
    assert admin.execute("select count(*) n from app.jobs where org_id=%s", (org,)).fetchone()["n"] == 1


def test_runs_are_rate_limited(as_user, admin, make_org):
    org, owner = make_org()
    admin.execute(
        """insert into app.agent_runs (org_id, trigger, objective, budget_micros)
                     select %s, 'user', 'x', 1 from generate_series(1, 30)""",
        (org,),
    )
    response = as_user(owner)("POST", f"/orgs/{org}/runs", json={"objective": "x"})
    assert response.status_code == 429 and response.json()["error"]["code"] == "rate_limited"


def test_a_queued_run_can_be_cancelled(as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    run = me("POST", f"/orgs/{org}/runs", json={"objective": "Write"}).json()["id"]
    assert me("PATCH", f"/orgs/{org}/runs/{run}", json={"isCancelled": True}).json()["status"] == "cancelled"


def test_work_can_be_listed_by_state(admin, as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    runs = [me("POST", f"/orgs/{org}/runs", json={"objective": f"Task {i}"}).json()["id"] for i in range(4)]
    for run, status in zip(runs, ["succeeded", "failed", "cancelled"], strict=False):
        admin.execute("update app.agent_runs set status = %s where id = %s", (status, run))

    def objectives(state: str) -> set[str]:
        return {r["objective"] for r in me("GET", f"/orgs/{org}/runs?state={state}").json()["data"]}

    assert objectives("active") == {"Task 3"}
    assert objectives("done") == {"Task 0"}
    assert objectives("stopped") == {"Task 1", "Task 2"}
    assert len(me("GET", f"/orgs/{org}/runs").json()["data"]) == 4
    assert me("GET", f"/orgs/{org}/runs?state=finished").status_code == 422


def test_activity_can_be_listed_by_who_acted(admin, as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    admin.execute(
        "insert into app.audit_log (org_id, actor_type, action, detail) values (%s, 'agent', 'memory.added', '{}')",
        (org,),
    )
    people = {a["actorType"] for a in me("GET", f"/orgs/{org}/activity?actor=people").json()["data"]}
    agent = [a["action"] for a in me("GET", f"/orgs/{org}/activity?actor=agent").json()["data"]]
    assert people == {"user"}
    assert agent == ["memory.added"]
    assert me("GET", f"/orgs/{org}/activity?actor=robots").status_code == 422


def test_the_run_detail_shows_actions_and_cost_but_not_the_transcript(db, admin, as_user, make_org):
    org, owner = make_org()
    run = new_run(admin, org)
    runner, _ = make_runner(
        db, plan(("content", "w")), calls(("draft_content", POST)), says("ok"), verdict(), team=marketing_team()
    )
    drive(runner, org, run)
    detail = as_user(owner)("GET", f"/orgs/{org}/runs/{run}").json()
    assert [s["kind"] for s in detail["steps"]] == ["plan", "tool", "result", "evaluation"]
    assert detail["costMicros"] > 0 and detail["isObjectiveMet"] is True
    assert [c["title"] for c in detail["content"]] == ["Opening"]
    assert "state" not in detail


def test_ai_not_connected_is_said_plainly(db, make_org):
    org, owner = make_org()
    with TestClient(create_app(settings(llm_provider="none"), db)) as c:
        response = c.post(
            f"/v1/orgs/{org}/runs", json={"objective": "x"}, headers={"Authorization": f"Bearer {token(owner)}"}
        )
    assert response.status_code == 503 and response.json()["error"]["code"] == "ai_not_configured"


# ------------------------------------------------------------------ approvals
@pytest.fixture
def pending(db, admin, make_org):
    org, owner = make_org()
    run = new_run(admin, org)

    def ask(_):
        item = admin.execute("select id from app.content_items where org_id=%s", (org,)).fetchone()["id"]
        return calls(("schedule_content", {"content_id": str(item), "local_time": "2099-01-01T09:00"}))

    runner, _ = make_runner(
        db, plan(("content", "w")), calls(("draft_content", POST)), ask, says("ok"), verdict(), team=marketing_team()
    )
    drive(runner, org, run)
    return org, owner, runner


def test_approving_runs_the_action_and_is_recorded(pending, admin, as_user):
    org, owner, runner = pending
    me = as_user(owner)
    [item] = me("GET", f"/orgs/{org}/approvals?status=pending").json()["data"]
    assert item["preview"]["body"] == POST["body"], "the reviewer sees the content itself"
    assert (
        me("PATCH", f"/orgs/{org}/approvals/{item['id']}", json={"decision": "approve"}).json()["status"] == "approved"
    )
    assert me("PATCH", f"/orgs/{org}/approvals/{item['id']}", json={"decision": "reject"}).status_code == 409
    assert admin.execute("select 1 from app.jobs where kind='approval' and ref_id=%s", (item["id"],)).fetchone()
    runner.execute_approval(org, item["id"])
    assert me("GET", f"/orgs/{org}/content").json()["data"][0]["status"] == "scheduled"
    actions = [a["action"] for a in me("GET", f"/orgs/{org}/activity").json()["data"]]
    assert actions[:2] == ["approval.executed", "approval.approved"]


def test_rejecting_keeps_the_reason_and_does_nothing(pending, admin, as_user):
    org, owner, _ = pending
    me = as_user(owner)
    [item] = me("GET", f"/orgs/{org}/approvals").json()["data"]
    rejected = me(
        "PATCH", f"/orgs/{org}/approvals/{item['id']}", json={"decision": "reject", "note": "Wrong date"}
    ).json()
    assert (rejected["status"], rejected["decisionNote"]) == ("rejected", "Wrong date")
    assert not admin.execute("select 1 from app.jobs where kind='approval' and org_id=%s", (org,)).fetchone()


def test_an_editor_cannot_decide(pending, as_user, add_member):
    org, _, _ = pending
    editor = as_user(add_member(org, "editor"))
    [item] = editor("GET", f"/orgs/{org}/approvals").json()["data"]
    assert editor("PATCH", f"/orgs/{org}/approvals/{item['id']}", json={"decision": "approve"}).status_code == 403


# ------------------------------------------------------------------ content
def make_item(admin, org, status="draft"):
    return admin.execute(
        """insert into app.content_items (org_id, channel, title, body, language, status, scheduled_for)
           values (%s,'x','Title','Some text','en',%s, now() + interval '2 days') returning id""",
        (org, status),
    ).fetchone()["id"]


def test_an_editors_change_to_approved_content_sends_it_back_to_draft(as_user, admin, make_org, add_member):
    org, owner = make_org()
    item = make_item(admin, org, "scheduled")
    path = f"/orgs/{org}/content/{item}"
    assert as_user(owner)("PATCH", path, json={"body": "Manager edit"}).json()["status"] == "scheduled"
    assert as_user(add_member(org, "editor"))("PATCH", path, json={"body": "Editor edit"}).json()["status"] == "draft"


def test_only_managers_schedule_and_the_time_must_be_ahead(as_user, admin, make_org, add_member):
    org, owner = make_org()
    path = f"/orgs/{org}/content/{make_item(admin, org)}"
    ahead = {"status": "scheduled", "scheduledFor": "2099-01-01T09:00:00+08:00"}
    assert as_user(add_member(org, "editor"))("PATCH", path, json=ahead).status_code == 403
    assert as_user(owner)("PATCH", path, json={**ahead, "scheduledFor": "2020-01-01T09:00:00+08:00"}).status_code == 422
    assert as_user(owner)("PATCH", path, json={**ahead, "scheduledFor": "2099-01-01T09:00:00"}).status_code == 422
    assert as_user(owner)("PATCH", path, json=ahead).json()["status"] == "scheduled"


def test_marking_as_posted_only_accepts_web_links(as_user, admin, make_org):
    org, owner = make_org()
    path = f"/orgs/{org}/content/{make_item(admin, org)}"
    assert (
        as_user(owner)("PATCH", path, json={"status": "posted", "postedUrl": "javascript:alert(1)"}).status_code == 422
    )
    done = as_user(owner)("PATCH", path, json={"status": "posted", "postedUrl": "https://x.com/a/1"}).json()
    assert done["status"] == "posted" and done["postedAt"]
    assert as_user(owner)("PATCH", path, json={"body": "rewrite history"}).status_code == 409


def test_channel_limits_apply_to_people_too(as_user, admin, make_org):
    org, owner = make_org()
    response = as_user(owner)("PATCH", f"/orgs/{org}/content/{make_item(admin, org)}", json={"body": "a" * 281})
    assert response.status_code == 422 and "280" in response.json()["error"]["message"]


# ------------------------------------------------------------------ memory, knowledge, data rights
def test_people_can_inspect_correct_and_delete_memory(as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    memory = me("POST", f"/orgs/{org}/memories", json={"kind": "instruction", "content": "Mention parking"}).json()
    path = f"/orgs/{org}/memories/{memory['id']}"
    assert me("PATCH", path, json={"content": "Mention free parking"}).json()["content"] == "Mention free parking"
    assert me("DELETE", path).status_code == 204
    assert me("GET", f"/orgs/{org}/memories").json()["data"] == []
    assert me("DELETE", path).status_code == 404


def test_uploaded_documents_become_searchable(db, as_user, make_org):
    from marketing.knowledge import search

    org, owner = make_org()
    me = as_user(owner)
    doc = me("POST", f"/orgs/{org}/documents", json={"title": "Menu", "content": "Barako blend 180 pesos"}).json()
    with db.as_agent(org) as tx:
        assert search(tx, "barako")[0]["title"] == "Menu"
    assert me("DELETE", f"/orgs/{org}/documents/{doc['id']}").status_code == 204
    with db.as_agent(org) as tx:
        assert search(tx, "barako") == []
    assert me("POST", f"/orgs/{org}/documents", json={"title": "Big", "content": "x" * 200_001}).status_code == 422
    assert me("POST", f"/orgs/{org}/documents", json={"title": "Nul", "content": "a\x00b"}).status_code == 422


def test_export_then_delete_everything(admin, as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    me("POST", f"/orgs/{org}/memories", json={"kind": "fact", "content": "Open on Sundays"})
    export = me("GET", f"/orgs/{org}/export").json()
    assert export["memories"][0]["content"] == "Open on Sundays"
    assert {"organization", "brandProfile", "documents", "strategies", "contentItems", "agentRuns", "approvals"} <= set(
        export
    )
    assert me("DELETE", f"/orgs/{org}", json={"confirmName": "wrong"}).status_code == 422
    assert me("DELETE", f"/orgs/{org}", json={"confirmName": "Test Cafe"}).status_code == 204
    for table in ("memories", "audit_log", "agent_runs", "memberships"):
        assert admin.execute(f"select count(*) n from app.{table} where org_id=%s", (org,)).fetchone()["n"] == 0  # noqa: S608


# ------------------------------------------------------------------ overview, errors, limits
def test_the_overview_reports_real_state(as_user, make_org):
    org, owner = make_org()
    view = as_user(owner)("GET", f"/orgs/{org}").json()
    assert view["usage"]["monthMicros"] == 0
    assert view["usage"]["monthLimitMicros"] == 1_000_000, "the plan cap is lower than the organization's own limit"
    assert view["aiMode"] == "simulated"
    assert view["counts"] == {"pendingApprovals": 0, "activeRuns": 0, "overdueContent": 0, "upcomingContent": 0}
    assert view["role"] == "owner"


def test_lists_are_paginated(as_user, make_org):
    org, owner = make_org()
    me = as_user(owner)
    for i in range(3):
        me("POST", f"/orgs/{org}/memories", json={"kind": "fact", "content": f"Fact {i}"})
    page = me("GET", f"/orgs/{org}/memories?page=2&pageSize=2").json()
    assert len(page["data"]) == 1 and page["pagination"] == {"page": 2, "pageSize": 2, "totalItems": 3}
    assert me("GET", f"/orgs/{org}/memories?pageSize=1000").status_code == 422


def test_errors_share_one_shape_and_hide_internals(client, as_user, make_org, monkeypatch):
    org, owner = make_org()
    bad = as_user(owner)("POST", f"/orgs/{org}/runs", json={"objective": ""}).json()["error"]
    assert bad["code"] == "validation_error" and bad["details"][0]["field"] == "objective"
    assert client.get("/nowhere").json()["error"]["code"] == "not_found"


def test_oversized_requests_are_refused_before_parsing(as_user, make_org):
    org, owner = make_org()
    response = as_user(owner)("POST", f"/orgs/{org}/documents", content=b"x" * 2_000_000)
    assert response.status_code == 413


def test_a_crash_returns_a_generic_error(db, make_user, monkeypatch):
    app = create_app(settings(), db)
    with TestClient(app, raise_server_exceptions=False) as c:
        monkeypatch.setattr(db, "as_user", lambda *_: 1 / 0)
        response = c.get("/v1/me", headers={"Authorization": f"Bearer {token(make_user())}"})
    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error", "message": "Something went wrong on our side."}}


def test_posted_content_is_a_permanent_record(as_user, admin, make_org, add_member):
    org, owner = make_org()
    editor = add_member(org, "editor")
    path = f"/orgs/{org}/content/{make_item(admin, org)}"
    assert as_user(owner)("PATCH", path, json={"status": "posted"}).status_code == 200
    for user in (editor, owner):
        for status in ("draft", "scheduled", "archived"):
            body = {"status": status, "scheduledFor": "2099-01-01T09:00:00Z"}
            assert as_user(user)("PATCH", path, json=body).json()["error"]["code"] == "not_allowed", (status, user)


def test_archived_content_returns_as_a_draft_only(as_user, admin, make_org):
    org, owner = make_org()
    path = f"/orgs/{org}/content/{make_item(admin, org)}"
    assert as_user(owner)("PATCH", path, json={"status": "archived"}).status_code == 200
    assert as_user(owner)("PATCH", path, json={"status": "posted"}).status_code == 409
    assert as_user(owner)("PATCH", path, json={"status": "draft"}).status_code == 200


def test_a_time_without_scheduling_is_refused_instead_of_ignored(as_user, admin, make_org):
    org, owner = make_org()
    path = f"/orgs/{org}/content/{make_item(admin, org)}"
    sent = as_user(owner)("PATCH", path, json={"scheduledFor": "2099-01-01T09:00:00Z"})
    assert sent.status_code == 422
