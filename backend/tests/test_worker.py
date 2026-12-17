import threading

from support import get_run, make_runner, new_run, plan, says, verdict

from izip_engine.llm import ProviderError
from worker.main import Worker


def make_worker(db, *script, **kw):
    runner, provider = make_runner(db, *script)
    return Worker(db, runner, worker_id=kw.get("worker_id", "w1")), provider


def job(admin, ref):
    return admin.execute("select * from app.jobs where ref_id = %s", (ref,)).fetchone()


def test_an_empty_queue_is_reported(db, make_org):
    make_org()
    worker, _ = make_worker(db)
    assert worker.process_one() is False


def test_the_worker_finishes_a_run(db, admin, make_org):
    org, _ = make_org()
    run = new_run(admin, org)
    worker, _ = make_worker(db, plan(("writer", "w")), says("ok"), verdict())
    assert worker.process_one() is True
    assert get_run(admin, run)["status"] == "succeeded"
    assert job(admin, run)["status"] == "done"


def test_a_temporary_failure_is_retried_later_and_then_succeeds(db, admin, make_org):
    org, _ = make_org()
    run = new_run(admin, org)
    worker, _ = make_worker(db, ProviderError("overloaded", retryable=True), plan(reply="hi"))
    worker.process_one()
    queued = job(admin, run)
    assert queued["status"] == "queued" and queued["attempts"] == 1
    assert worker.process_one() is False, "it must wait before trying again"
    admin.execute("update app.jobs set run_at = now() where ref_id = %s", (run,))
    worker.process_one()
    assert get_run(admin, run)["status"] == "succeeded"


def test_a_run_that_keeps_failing_ends_as_failed(db, admin, make_org):
    org, _ = make_org()
    run = new_run(admin, org)
    worker, _ = make_worker(db, *[ProviderError("overloaded", retryable=True)] * 5)
    for _ in range(5):
        admin.execute("update app.jobs set run_at = now() where ref_id = %s", (run,))
        worker.process_one()
    assert job(admin, run)["status"] == "dead"
    assert get_run(admin, run)["error_code"] == "provider_unavailable"


def test_a_bug_does_not_kill_the_worker_or_leave_the_run_hanging(db, admin, make_org):
    org, _ = make_org()
    run = new_run(admin, org)
    worker, _ = make_worker(db, ValueError("secret internals"))
    assert worker.process_one() is True
    result = get_run(admin, run)
    assert (result["status"], result["error_code"]) == ("failed", "internal_error")
    assert "secret" not in result["error_message"]


def test_a_job_whose_worker_died_is_picked_up_again(db, admin, make_org):
    org, _ = make_org()
    run = new_run(admin, org)
    admin.execute(
        """update app.jobs set status='running', locked_by='dead', attempts=1,
                     lease_until = now() - interval '1 second' where ref_id = %s""",
        (run,),
    )
    worker, _ = make_worker(db, plan(reply="hi"))
    assert worker.process_one() is True
    assert get_run(admin, run)["status"] == "succeeded"


def test_paused_work_waits_in_the_queue_without_using_up_attempts(db, admin, make_org):
    org, owner = make_org()
    run = new_run(admin, org)

    def pause(_request):
        with db.as_user(owner) as tx:
            tx.execute("select app.set_automation_paused(%s, true)", (org,))
        return plan(("writer", "w"))

    worker, provider = make_worker(db, pause)
    worker.process_one()
    assert (job(admin, run)["status"], job(admin, run)["attempts"]) == ("queued", 0)
    assert worker.process_one() is False
    assert len(provider.requests) == 1


def test_two_workers_never_take_the_same_job(db, admin, make_org):
    jobs = []
    for _ in range(6):
        org, _ = make_org()
        jobs.append(new_run(admin, org))
    taken, lock, start = [], threading.Lock(), threading.Barrier(4)

    def claim(name):
        start.wait()
        for _ in range(6):
            with db.system() as tx:
                row = tx.execute("select ref_id from app.claim_job(%s, interval '1 minute')", (name,)).fetchone()
            if row:
                with lock:
                    taken.append(row["ref_id"])

    threads = [threading.Thread(target=claim, args=(f"w{i}",)) for i in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(taken) == sorted(jobs)


def test_one_organization_cannot_occupy_every_worker(db, admin, make_org):
    busy, _ = make_org()
    for _ in range(4):
        new_run(admin, busy)
    other, _ = make_org()
    small = new_run(admin, other)
    with db.system() as tx:
        taken = [
            tx.execute("select org_id, ref_id from app.claim_job('w', interval '1 minute')").fetchone()
            for _ in range(3)
        ]
    assert [t["org_id"] for t in taken].count(busy) == 2
    assert small in [t["ref_id"] for t in taken]


def test_a_due_schedule_creates_one_run_and_moves_on(db, admin, make_org):
    org, owner = make_org()
    with db.as_user(owner) as tx:
        tx.execute("update app.schedules set enabled = true where org_id = %s and kind = 'daily_summary'", (org,))
    assert admin.execute(
        "select next_run_at > now() ok from app.schedules where org_id=%s and enabled", (org,)
    ).fetchone()["ok"]
    admin.execute(
        "update app.schedules set next_run_at = now() - interval '3 days' where org_id = %s and enabled", (org,)
    )
    worker, provider = make_worker(db)
    assert worker.tick() == 1
    assert worker.tick() == 0
    worker.process_one()
    run = admin.execute("select * from app.agent_runs where org_id = %s", (org,)).fetchone()
    assert (run["trigger"], run["status"]) == ("schedule", "succeeded")
    assert provider.requests == [], "the daily summary is computed, it costs no AI credit"


def test_schedules_fire_at_the_organizations_local_hour(admin):
    row = admin.execute("""select
        app.next_occurrence('daily_summary', 8, 'Asia/Manila', '2026-12-17 00:30+00') d1,
        app.next_occurrence('daily_summary', 8, 'Asia/Manila', '2026-12-16 23:30+00') d2,
        app.next_occurrence('weekly_plan', 8, 'Asia/Manila', '2026-12-17 00:30+00') w,
        app.next_occurrence('monthly_review', 8, 'Asia/Manila', '2026-12-17 00:30+00') m""").fetchone()
    assert [
        v.strftime("%Y-%m-%d %H:%M")
        for v in (admin.execute("select %s::timestamptz at time zone 'UTC' v", (row[k],)).fetchone()["v"] for k in row)
    ] == ["2026-12-18 00:00", "2026-12-17 00:00", "2026-12-21 00:00", "2027-01-01 00:00"]


def test_the_heartbeat_tells_people_whether_a_worker_is_alive(db, make_org):
    _, owner = make_org()
    worker, _ = make_worker(db)
    worker.tick()
    with db.as_user(owner) as tx:
        assert tx.execute("select app.worker_last_seen() > now() - interval '10 seconds' ok").fetchone()["ok"]
