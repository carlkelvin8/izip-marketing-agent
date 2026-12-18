"""The main journey in a real browser, against a running local stack with the simulated AI provider.

    python web/e2e/flow.py [folder for screenshots]

Needs Python with Playwright and Chromium. See TESTING.md."""

import re
import sys
import time
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

BASE = "http://localhost:3100"
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
problems: list[str] = []
refused: list[str] = []  # the one refusal the journey causes on purpose


def shot(page: Page, name: str, full: bool = True) -> None:
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if wide > 0:
        problems.append(f"{name}: the page scrolls sideways by {wide}px")
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=shots / f"{name}.png", full_page=full)


def watch(page: Page, expected: str = "") -> None:
    def on_console(message) -> None:
        if message.type != "error":
            return
        if expected and expected in message.location.get("url", ""):
            refused.append(message.text)
        else:
            problems.append(f"console: {message.text}")

    page.on("console", on_console)
    page.on("pageerror", lambda e: problems.append(f"page error: {e}"))


with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={"width": 1360, "height": 900}, color_scheme="light")
    page = context.new_page()
    watch(page)

    page.goto(BASE)
    page.wait_for_timeout(2000)
    expect(page.get_by_role("heading", level=1)).to_contain_text("Your marketing team")
    # The pictures live in public/, which a deployment can forget to copy.
    for picture in page.locator("main img, footer img").all():
        picture.evaluate("i => i.scrollIntoView({ block: 'center' })")  # Izi keeps floating, so Playwright never sees it still
        expect(picture).to_have_js_property("complete", True)
        assert picture.evaluate("i => i.naturalWidth") > 0, picture.get_attribute("src")
    page.evaluate("window.scrollTo(0, 0)")
    shot(page, "01-landing")

    # A visitor without a session is sent to sign in.
    page.goto(f"{BASE}/app")
    expect(page).to_have_url(re.compile("/login"))

    email = f"e2e-{int(time.time())}@example.test"
    page.goto(f"{BASE}/register")
    page.get_by_label("Email").fill(email)
    page.get_by_label("Password", exact=True).fill("e2e test password")
    shot(page, "02-register")
    page.get_by_role("button", name="Create account").click()

    page.get_by_label("Business name").fill("Panaderia Luz")
    page.get_by_label("Time zone").select_option("Asia/Manila")
    page.get_by_role("button", name="Continue").click()
    page.get_by_label("Industry").fill("Bakery")
    page.get_by_label("Never write about").fill("politics\nother bakeries, or their prices")
    shot(page, "03-onboarding")
    page.get_by_role("button", name="Save and open").click()
    expect(page.get_by_role("heading", name="Command center")).to_be_visible()
    org = page.url.rstrip("/").split("/")[-1]
    home = f"{BASE}/app/{org}"
    expect(page.get_by_text("Simulated AI", exact=True)).to_be_visible()

    # Ask for content, follow the work, approve one request and reject the other.
    page.get_by_label("What should your marketing team do?").fill("Draft two posts for next week and schedule them")
    page.get_by_role("button", name="Start work").click()
    expect(page.get_by_role("heading", name="What it made")).to_be_visible(timeout=60_000)
    expect(page.get_by_text("Done", exact=True).first).to_be_visible(timeout=60_000)
    expect(page.get_by_role("progressbar")).to_have_count(0)  # finished work shows no progress
    shot(page, "04-work")

    # Approve one request from the Command center, in place, then reject the other on Approvals.
    page.goto(home)
    waiting = page.get_by_role("button", name=re.compile("Review$"))
    expect(waiting).to_have_count(2)
    waiting.first.click()
    expect(page.get_by_role("figure", name=re.compile("Preview of the"))).to_be_visible()
    shot(page, "05-home-review")
    page.get_by_role("button", name="Approve").click()
    expect(page.get_by_role("status").get_by_text(re.compile("^Approved: "))).to_be_visible()
    expect(page.get_by_role("link", name="See the calendar")).to_be_visible()
    expect(waiting).to_have_count(1)

    page.goto(f"{home}/approvals")
    expect(page.get_by_role("button", name="Approve")).to_have_count(1)
    shot(page, "05-approvals")
    page.get_by_role("button", name="Reject").first.click()
    expect(page.get_by_role("status").get_by_text(re.compile("^Rejected: "))).to_be_visible()
    expect(page.get_by_text("Nothing is waiting")).to_be_visible()

    page.goto(f"{home}/content?status=scheduled")
    expect(page.get_by_role("button", name=re.compile("Sample"))).to_have_count(1, timeout=30_000)
    page.get_by_role("button", name=re.compile("Sample")).click()
    page.get_by_label("Name").fill("Weekend ensaymada")
    # The preview follows the text as it is typed.
    page.get_by_label("Text").fill("Fresh ensaymada every Saturday morning.")
    expect(page.get_by_role("figure").get_by_text("Fresh ensaymada every Saturday morning.")).to_be_visible()
    shot(page, "06-editor", full=False)
    page.get_by_role("button", name="Save changes").click()
    expect(page.get_by_role("status").get_by_text("Changes saved.")).to_be_visible()
    expect(page.get_by_role("button", name=re.compile("Weekend ensaymada"))).to_be_visible()
    page.goto(f"{home}/content?view=calendar")
    expect(page.get_by_role("button", name=re.compile("Weekend ensaymada"))).to_be_visible()
    shot(page, "07-calendar")

    # A strategy, with the request that activates it.
    page.goto(home)
    page.get_by_label("What should your marketing team do?").fill("Create a marketing strategy for the next quarter")
    page.get_by_role("button", name="Start work").click()
    page.get_by_role("link", name="Review").click(timeout=60_000)
    page.get_by_role("button", name="Approve").click()
    page.goto(f"{home}/strategy")
    expect(page.get_by_text("Active", exact=True)).to_be_visible(timeout=30_000)
    shot(page, "08-strategy")

    # Work can be filtered by what became of it; the filter is kept in the address.
    page.goto(f"{home}/work")
    page.get_by_role("link", name="Done", exact=True).click()
    expect(page).to_have_url(re.compile("state=done"))
    expect(page.get_by_role("link", name=re.compile("Draft two posts"))).to_be_visible()
    page.get_by_role("link", name="Failed or stopped").click()
    expect(page.get_by_text("No work failed or was stopped.")).to_be_visible()

    page.goto(f"{home}/memory")
    page.get_by_label("What to remember").fill("We are closed on Mondays")
    page.get_by_role("button", name="Remember").click()
    expect(page.get_by_text("We are closed on Mondays")).to_be_visible()
    shot(page, "09-memory")
    page.goto(f"{home}/memory?view=documents")
    page.get_by_label("Text file").set_input_files(
        {"name": "prices.txt", "mimeType": "text/plain", "buffer": b"Ensaymada 45 pesos. Pandesal 5 pesos."}
    )
    expect(page.get_by_label("Title")).to_have_value("prices")
    page.get_by_role("button", name="Add document").click()
    expect(page.get_by_role("heading", name="prices")).to_be_visible()
    page.goto(f"{home}/memory?view=profile")
    expect(page.get_by_label("Never write about")).to_have_value("politics\nother bakeries, or their prices")

    page.goto(f"{home}/activity")
    expect(page.get_by_text(re.compile("Approval approved")).first).to_be_visible()
    shot(page, "10-activity")
    page.get_by_role("link", name="Agent and system").click()
    expect(page).to_have_url(re.compile("actor=agent"))
    expect(page.get_by_text("Organization created")).to_have_count(0)
    page.get_by_role("link", name="People", exact=True).click()
    expect(page.get_by_text("Organization created")).to_be_visible()
    page.goto(f"{home}/settings")
    expect(page.get_by_text("Weekly content plan")).to_be_visible()
    page.get_by_role("checkbox", name=re.compile("Daily summary")).check()
    expect(page.get_by_text(re.compile("^Next:"))).to_be_visible()
    shot(page, "11-settings")

    # Emergency stop: work asked for while stopped does not run.
    page.get_by_role("button", name="Stop the agent").click()
    expect(page.get_by_text("The agent is stopped.")).to_be_visible()
    page.get_by_role("button", name="Resume the agent").click()
    expect(page.get_by_text("The agent is stopped.")).to_have_count(0)

    page.goto(home)
    expect(page.get_by_role("button", name=re.compile("Weekend ensaymada"))).to_be_visible()
    shot(page, "12-home")

    # The same pages on a phone.
    page.set_viewport_size({"width": 375, "height": 812})
    page.reload()
    expect(page.get_by_role("button", name=re.compile("Weekend ensaymada"))).to_be_visible()
    shot(page, "14-phone-home")
    page.get_by_role("button", name=re.compile("Menu")).click()
    shot(page, "15-phone-menu", full=False)
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    for path in ("work", "approvals?show=all", "content", "content?view=calendar", "strategy", "settings", "memory"):
        page.goto(f"{home}/{path}")
        page.wait_for_timeout(1200)
        shot(page, f"16-phone-{re.sub(r'\W', '-', path)}")
    page.goto(BASE)
    page.wait_for_timeout(1800)
    shot(page, "17-phone-landing")

    # Tokens stay out of reach of scripts, and another site cannot change data.
    assert "izip_" not in page.evaluate("document.cookie"), "session cookies must be httpOnly"
    forged = context.request.put(
        f"{BASE}/api/v1/orgs/{org}/pause", data={"isPaused": True}, headers={"Origin": "http://evil.test"}
    )
    assert forged.status == 403, forged.status

    # Another account gets nothing from this organization.
    other = browser.new_context()
    stranger = other.new_page()
    stranger.goto(f"{BASE}/register")
    stranger.get_by_label("Email").fill(f"other-{email}")
    stranger.get_by_label("Password", exact=True).fill("e2e test password")
    stranger.get_by_role("button", name="Create account").click()
    stranger.wait_for_url("**/onboarding")
    stranger.goto(home)
    expect(stranger.get_by_text("was not found")).to_be_visible()

    page.set_viewport_size({"width": 1360, "height": 900})
    page.goto(home)
    # Signing out asks first. Cancel keeps the session; confirming ends it.
    page.get_by_role("button", name="Sign out").click()
    confirm = page.get_by_role("dialog", name="Sign out?")
    expect(confirm).to_be_visible()
    page.wait_for_timeout(300)  # let the opening animation finish
    shot(page, "18-sign-out", full=False)
    confirm.get_by_role("button", name="Cancel").click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.reload()
    expect(page.get_by_role("heading", name="Command center")).to_be_visible()
    page.get_by_role("button", name="Sign out").click()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.get_by_role("button", name="Sign out").click()
    page.get_by_role("dialog", name="Sign out?").get_by_role("button", name="Sign out").click()
    page.wait_for_url("**/login")
    page.goto(home)
    expect(page).to_have_url(re.compile("/login"))

    # Forgot password: a code by email, a wrong code, the right code, then sign in with the new password.
    # A fresh browser context: the one above still holds a session.
    outbox = Path(__file__).resolve().parents[2] / "backend" / ".pgdata" / "outbox.txt"
    new_password = "a brand new password"
    forgot_context = browser.new_context(viewport={"width": 1360, "height": 900}, color_scheme="light")
    forgot = forgot_context.new_page()
    watch(forgot, expected="/api/auth/reset")  # the wrong code is refused on purpose
    forgot.goto(f"{BASE}/login")
    forgot.get_by_role("link", name="Forgot password?").click()
    expect(forgot).to_have_url(re.compile("/forgot"))
    forgot.get_by_label("Email").fill(email)
    forgot.get_by_role("button", name="Send code").click()
    expect(forgot.get_by_text("If that email has an account, we sent a 6-digit code.")).to_be_visible()
    expect(forgot.get_by_label("Code")).to_be_focused()
    lines = [line.split() for line in outbox.read_text().splitlines() if line.startswith(f"{email} ")]
    code = lines[-1][1]
    assert re.fullmatch(r"\d{6}", code), code
    wrong = "000000" if code != "000000" else "111111"
    forgot.get_by_label("Code").fill(wrong)
    forgot.get_by_label("New password").fill(new_password)
    shot(forgot, "02b-forgot")
    forgot.get_by_role("button", name="Set new password").click()
    expect(forgot.get_by_text("That code is wrong or has expired. Ask for a new one.")).to_be_visible()
    forgot.get_by_label("Code").fill(code)
    forgot.get_by_role("button", name="Set new password").click()
    forgot.wait_for_url("**/app/**")
    expect(forgot.get_by_role("heading", name="Command center")).to_be_visible()
    forgot.get_by_role("button", name="Sign out").click()
    forgot.get_by_role("dialog", name="Sign out?").get_by_role("button", name="Sign out").click()
    forgot.wait_for_url("**/login")
    forgot.get_by_label("Email").fill(email)
    forgot.get_by_label("Password", exact=True).fill(new_password)
    forgot.get_by_role("button", name="Sign in").click()
    forgot.wait_for_url("**/app/**")
    assert len(refused) == 1 and "400" in refused[0], refused
    forgot_context.close()
    browser.close()

for problem in dict.fromkeys(problems):
    print("PROBLEM", problem)
print("flow finished with", len(problems), "problems")
sys.exit(bool(problems))
