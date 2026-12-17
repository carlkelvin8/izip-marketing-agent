"""The background worker. Run as many copies as needed: python -m worker.main"""

import logging
import os
import random
import signal
import socket
import threading
from datetime import timedelta
from typing import Any

from izip_engine.db import Database
from izip_engine.llm import ProviderError
from izip_engine.runner import Runner
from marketing.summary import run_daily_summary

log = logging.getLogger("izip.worker")

LEASE = timedelta(minutes=10)  # longer than the slowest single model call including its retry
TICK_SECONDS = 20
IDLE_SECONDS = 2


class Worker:
    def __init__(self, db: Database, runner: Runner, worker_id: str) -> None:
        self.db = db
        self.runner = runner
        self.id = worker_id

    def tick(self) -> int:
        """Heartbeat plus schedules. Safe to run on every worker at the same time."""
        with self.db.system() as tx:
            tx.execute("select app.beat(%s)", (self.id,))
            row = tx.execute("select app.tick_schedules() as n").fetchone()
            return row["n"] if row else 0

    def process_one(self) -> bool:
        with self.db.system() as tx:
            job = tx.execute("select * from app.claim_job(%s, %s)", (self.id, LEASE)).fetchone()
        if job is None:
            return False
        try:
            if job["kind"] == "approval":
                self.runner.execute_approval(job["org_id"], job["ref_id"])
                self._settle(job, "done")
            else:
                self._run(job)
        except ProviderError as error:
            log.warning("job %s: %s", job["id"], error)
            delay = timedelta(seconds=min(900, 15 * 2 ** job["attempts"]) * random.uniform(0.75, 1.25))  # noqa: S311
            if self._settle(job, "retry", delay, str(error)[:500]) == "dead":
                self.runner.fail(
                    job["org_id"],
                    job["ref_id"],
                    "provider_unavailable",
                    "The AI provider could not be reached after several tries. Please run this again later.",
                )
        except Exception:
            log.exception("job %s crashed", job["id"])
            self._settle(job, "done", error="internal_error")
            if job["kind"] == "run":
                self.runner.fail(
                    job["org_id"],
                    job["ref_id"],
                    "internal_error",
                    "Something went wrong on our side, so this run was stopped.",
                )
        return True

    def _run(self, job: dict[str, Any]) -> None:
        org_id, run_id = job["org_id"], job["ref_id"]
        with self.db.as_agent(org_id) as tx:
            run = tx.execute("select kind from app.agent_runs where id = %s", (run_id,)).fetchone()
        if run and run["kind"] == "daily_summary":
            run_daily_summary(self.db, org_id, run_id)
            self._settle(job, "done")
            return
        while (outcome := self.runner.step(org_id, run_id)) == "continue":
            with self.db.system() as tx:
                row = tx.execute("select app.extend_lease(%s, %s, %s) as ok", (job["id"], self.id, LEASE)).fetchone()
            if not (row and row["ok"]):
                return  # the lease expired and another worker has this job now
        if outcome == "paused":
            self._settle(job, "release")
        elif outcome == "finished":
            self._settle(job, "done")

    def _settle(
        self, job: dict[str, Any], outcome: str, delay: timedelta = timedelta(0), error: str | None = None
    ) -> str | None:
        with self.db.system() as tx:
            row = tx.execute(
                "select app.settle_job(%s, %s, %s, %s, %s) as status", (job["id"], self.id, outcome, delay, error)
            ).fetchone()
            return row["status"] if row else None

    def run_forever(self, stop: threading.Event) -> None:
        def beat() -> None:
            while not stop.is_set():
                try:
                    self.tick()
                except Exception:
                    log.exception("tick failed")
                stop.wait(TICK_SECONDS)

        # On its own thread so a long model call does not look like a dead worker.
        threading.Thread(target=beat, daemon=True).start()
        log.info("worker %s started", self.id)
        while not stop.is_set():
            try:
                busy = self.process_one()
            except Exception:
                log.exception("queue unavailable")
                busy = False
            if not busy:
                stop.wait(IDLE_SECONDS)
        log.info("worker %s stopped", self.id)


def main() -> None:
    from api.settings import Settings
    from marketing.setup import build_runner

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = Settings()
    db = Database(settings.database_url.get_secret_value(), max_size=4)
    stop = threading.Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        signal.signal(name, lambda *_: stop.set())
    Worker(db, build_runner(db, settings), f"{socket.gethostname()}-{os.getpid()}").run_forever(stop)
    db.close()


if __name__ == "__main__":
    main()
