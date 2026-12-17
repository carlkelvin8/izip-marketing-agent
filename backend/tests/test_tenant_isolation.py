import psycopg
import pytest
from psycopg import errors


def tenant_tables(admin) -> list[str]:
    rows = admin.execute(
        """select c.table_name from information_schema.columns c join information_schema.tables t
           using (table_schema, table_name)
           where c.table_schema = 'app' and c.column_name = 'org_id' and t.table_type = 'BASE TABLE'"""
    ).fetchall()
    return sorted(r["table_name"] for r in rows)


def test_every_app_table_has_row_level_security(admin):
    rows = admin.execute(
        """select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'app' and c.relkind = 'r' and not c.relrowsecurity"""
    ).fetchall()
    assert rows == []


def test_every_tenant_foreign_key_is_indexed_by_org(admin):
    missing = [
        t
        for t in tenant_tables(admin)
        if not admin.execute(
            """select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
               where i.indrelid = ('app.' || %s)::regclass and a.attname = 'org_id'""",
            (t,),
        ).fetchone()
    ]
    assert missing == []


def test_app_role_cannot_bypass_row_level_security(admin):
    role = admin.execute("select rolsuper, rolbypassrls from pg_roles where rolname = 'izip_app'").fetchone()
    assert role == {"rolsuper": False, "rolbypassrls": False}


def test_a_user_sees_nothing_of_another_organization(db, admin, make_org):
    org_a, _ = make_org()
    _, owner_b = make_org()
    admin.execute(
        "insert into app.memories (org_id, kind, content, source) values (%s,'fact','secret A','user')", (org_a,)
    )
    with db.as_user(owner_b) as tx:
        for table in tenant_tables(admin):
            if table == "jobs":
                continue  # people have no grant on the queue at all
            rows = tx.execute(f"select 1 from app.{table} where org_id = %s", (org_a,)).fetchall()  # noqa: S608
            assert rows == [], f"{table} leaked"
        assert tx.execute("select 1 from app.organizations where id = %s", (org_a,)).fetchall() == []


def test_a_user_cannot_write_into_another_organization(db, make_org):
    org_a, _ = make_org()
    _, owner_b = make_org()
    with pytest.raises(errors.InsufficientPrivilege), db.as_user(owner_b) as tx:
        tx.execute("insert into app.memories (org_id, kind, content, source) values (%s,'fact','x','user')", (org_a,))


def test_the_agent_role_only_sees_the_organization_it_runs_for(db, admin, make_org):
    org_a, _ = make_org()
    org_b, _ = make_org()
    for org in (org_a, org_b):
        admin.execute("insert into app.memories (org_id, kind, content, source) values (%s,'fact','m','user')", (org,))
    with db.as_agent(org_a) as tx:
        seen = {r["org_id"] for r in tx.execute("select org_id from app.memories").fetchall()}
    assert seen == {org_a}


def test_the_agent_role_cannot_write_into_another_organization(db, make_org):
    org_a, _ = make_org()
    org_b, _ = make_org()
    with pytest.raises(errors.InsufficientPrivilege), db.as_agent(org_a) as tx:
        tx.execute("insert into app.memories (org_id, kind, content, source) values (%s,'fact','x','agent')", (org_b,))


def test_tenant_context_does_not_survive_the_transaction(db, make_org):
    org_a, _ = make_org()
    with db.as_agent(org_a):
        pass
    with pytest.raises(psycopg.Error), db.system() as tx:
        tx.execute("select * from app.memories")


@pytest.mark.parametrize("role,allowed", [("viewer", False), ("editor", True), ("manager", True), ("admin", True)])
def test_content_writes_need_the_editor_role(db, make_org, add_member, role, allowed):
    org, _ = make_org()
    member = add_member(org, role)
    sql = "insert into app.content_items (org_id, channel, title, body, language) values (%s,'facebook','t','b','en')"
    if allowed:
        with db.as_user(member) as tx:
            tx.execute(sql, (org,))
    else:
        with pytest.raises(errors.InsufficientPrivilege), db.as_user(member) as tx:
            tx.execute(sql, (org,))


def test_members_cannot_promote_themselves(db, admin, make_org, add_member):
    org, _ = make_org()
    editor = add_member(org, "editor")
    with pytest.raises(errors.InsufficientPrivilege), db.as_user(editor) as tx:
        tx.execute("update app.memberships set role = 'owner' where user_id = %s", (editor,))


def test_an_owner_cannot_change_the_plan_that_caps_ai_spending(db, make_org):
    org, owner = make_org()
    with pytest.raises(errors.InsufficientPrivilege), db.as_user(owner) as tx:
        tx.execute("update app.organizations set plan_code = 'enterprise' where id = %s", (org,))


def test_the_agent_cannot_change_its_own_limits_or_autonomy(db, make_org):
    org, _ = make_org()
    with pytest.raises(errors.InsufficientPrivilege), db.as_agent(org) as tx:
        tx.execute("update app.organizations set autonomy_mode = 'autonomous'")


def test_the_agent_cannot_approve_its_own_requests(db, admin, make_org):
    org, _ = make_org()
    admin.execute(
        """insert into app.approvals (org_id, agent, tool, args, risk, title)
           values (%s,'content','schedule_content','{}','medium','t')""",
        (org,),
    )
    with pytest.raises(errors.InsufficientPrivilege), db.as_agent(org) as tx:
        tx.execute("update app.approvals set status = 'approved', decided_by = gen_random_uuid()")


def test_the_audit_log_is_append_only(db, admin, make_org):
    org, owner = make_org()
    for sql in ("delete from app.audit_log", "update app.audit_log set action = 'x'"):
        with pytest.raises(errors.InsufficientPrivilege), db.as_user(owner) as tx:
            tx.execute(sql)
    assert admin.execute("select count(*) n from app.audit_log where org_id = %s", (org,)).fetchone()["n"] >= 1


def test_one_user_cannot_farm_trial_credit_with_many_organizations(db, make_user):
    user = make_user()
    with db.as_user(user) as tx:
        for i in range(3):
            tx.execute("select app.create_organization(%s, 'Asia/Manila')", (f"Org {i}",))
    with pytest.raises(errors.RaiseException, match="organization_limit"), db.as_user(user) as tx:
        tx.execute("select app.create_organization('One more', 'Asia/Manila')")


def test_children_cannot_point_at_a_parent_in_another_organization(db, admin, make_org):
    org_a, _ = make_org()
    org_b, _ = make_org()
    run = admin.execute(
        "insert into app.agent_runs (org_id, trigger, objective, budget_micros) values (%s,'user','o',1) returning id",
        (org_a,),
    ).fetchone()["id"]
    with pytest.raises(errors.ForeignKeyViolation):
        admin.execute(
            "insert into app.agent_steps (org_id, run_id, seq, agent, kind, title) values (%s,%s,1,'a','plan','t')",
            (org_b, run),
        )
