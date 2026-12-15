import { expect, test, type Page } from "@playwright/test";

// Wording that must never appear to a client.
const BANNED = /\b(demo|synthetic|persona|lorem|mock data|fake data|sample data)\b/i;

async function as(page: Page, name: string) {
  await page.goto("/signin");
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/signin"));
}

function watch(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function clean(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible();
  const text = await page.locator("body").innerText();
  expect(text, `banned wording on ${path}`).not.toMatch(BANNED);
  expect(text, `permission denied on ${path}`).not.toMatch(/You don.t have access/i);
}

test("every page renders for each role without errors or banned wording", async ({ page }) => {
  const errors = watch(page);
  await page.goto("/");
  await expect(page.locator("body")).not.toContainText(BANNED);
  await page.goto("/signin");
  await expect(page.locator("body")).not.toContainText(BANNED);

  const plan: [string, string[]][] = [
    ["Marcus Bell", ["/console", "/console/claims", "/console/claims/CLM-58003", "/console/payments", "/console/customers", "/console/policies", "/console/messages", "/console/reports", "/console/ai", "/console/audit", "/console/settings"]],
    ["Rebecca Stone", ["/console", "/console/claims/new", "/console/review", "/console/claims/CLM-58005?tab=flags", "/console/reports"]],
    ["Daniel Okoro", ["/console/claims?view=mine", "/console/claims/CLM-58001?tab=documents", "/console/claims/CLM-58001?tab=decision", "/console/claims/CLM-58001?tab=timeline", "/console/claims/CLM-58001?tab=messages"]],
    ["Graham Shaw", ["/console/policies", "/console/customers"]],
    ["Aisha Khan", ["/console/customers", "/console/messages"]],
    ["Eleanor Price", ["/console/review?tab=decisions", "/console/audit"]],
  ];
  for (const [who, paths] of plan) {
    await as(page, who);
    for (const p of paths) await clean(page, p);
  }
  await as(page, "Tom Fletcher");
  await clean(page, "/portal");
  await clean(page, "/portal?claim=CLM-58002");
  await clean(page, "/portal?tab=claim");
  await clean(page, "/portal?tab=messages");

  // A permission boundary is shown, not a crash
  await as(page, "Aisha Khan");
  await page.goto("/console/payments");
  await expect(page.locator("body")).toContainText(/access/i);

  expect(errors.filter((e) => !/favicon|Download the React DevTools/.test(e))).toEqual([]);
});

test("claim to settlement through the interface", async ({ page }) => {
  const errors = watch(page);

  // Laura reports the collision with the First Notice Assistant
  await as(page, "Laura Bennett");
  await page.goto("/portal?tab=claim");
  await page.getByRole("button", { name: /A van drove into the back of my car/ }).click();
  await expect(page.getByText("Draft from assistant")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Submit claim" }).click();
  await page.waitForURL(/claim=CLM-/);
  const ref = new URL(page.url()).searchParams.get("claim")!;

  // ... and uploads the invoice and incident report
  await page.getByRole("button", { name: "Add documents" }).click();
  await page.getByText(/Repair invoice — Castle Street Motors/).click();
  await page.getByText(/Incident report form/).click();
  await page.getByRole("button", { name: /^Upload 2$/ }).click();
  await expect(page.getByText(/2 documents added/)).toBeVisible();

  // Daniel extracts the invoice and corrects the misread total
  await as(page, "Daniel Okoro");
  await page.goto(`/console/claims/${ref}?tab=documents`);
  await page.getByRole("button", { name: /Invoice INV-/ }).first().click();
  await page.getByRole("button", { name: "Extract fields" }).click();
  await expect(page.getByText("£3,4B6.00", { exact: true })).toBeVisible({ timeout: 20_000 });
  const total = page.locator("li", { hasText: "£3,4B6.00" });
  await total.getByRole("button", { name: /Fix/ }).click();
  await page.getByLabel("Correct Total").fill("£3,486.00");
  await page.getByRole("button", { name: "Save" }).click();
  // accept anything else still marked for review
  while (await page.getByRole("button", { name: "Correct as read" }).count()) await page.getByRole("button", { name: "Correct as read" }).first().click();
  await page.getByRole("button", { name: "Finish review" }).click();
  await expect(page.getByText("Corrections recorded")).toBeVisible();

  // ... the incident report too (the handwritten reg is misread)
  await page.getByRole("button", { name: /incident report/i }).first().click();
  await page.getByRole("button", { name: "Extract fields" }).click();
  await expect(page.getByRole("button", { name: "Finish review" })).toBeVisible({ timeout: 20_000 });
  const reg = page.locator("li", { hasText: "YK19 TEN" });
  if (await reg.count()) {
    await reg.getByRole("button", { name: /Fix/ }).click();
    await page.getByRole("textbox", { name: /Correct/ }).fill("YK19 TFN");
    await page.getByRole("button", { name: "Save" }).click();
  }
  while (await page.getByRole("button", { name: "Correct as read" }).count()) await page.getByRole("button", { name: "Correct as read" }).first().click();
  await page.getByRole("button", { name: "Finish review" }).click();

  // The duplicate invoice is flagged; Daniel records what he checked
  await page.goto(`/console/claims/${ref}?tab=flags`);
  await expect(page.getByText("Invoice number used on another claim")).toBeVisible();
  await page.getByRole("button", { name: "Record what I checked" }).first().click();
  await page.getByLabel(/What you checked/).fill("Called Castle Street Motors on our number: INV-20931 was reissued for this repair.");
  await page.getByRole("button", { name: "Save" }).click();
  while (await page.getByRole("button", { name: "Record what I checked" }).count()) {
    await page.getByRole("button", { name: "Record what I checked" }).first().click();
    await page.getByLabel(/What you checked/).fill("Checked against the policy and documents; explained.");
    await page.getByRole("button", { name: "Save" }).click();
  }

  // Photos are missing — request them
  await page.goto(`/console/claims/${ref}`);
  await page.getByRole("button", { name: "Request" }).first().click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/Request sent/)).toBeVisible();

  // Laura uploads the photos
  await as(page, "Laura Bennett");
  await page.goto(`/portal?claim=${ref}`);
  await expect(page.getByText("We need something from you")).toBeVisible();
  await page.getByRole("button", { name: "Upload now" }).click();
  await page.getByText(/Damage photos/).click();
  await page.getByRole("button", { name: /^Upload/ }).last().click();

  // Daniel records the decision and drafts the payment
  await as(page, "Daniel Okoro");
  await page.goto(`/console/claims/${ref}?tab=decision`);
  await page.getByLabel(/Reason, in plain words/).fill("The repair costs on the Castle Street Motors invoice are covered under accidental damage.");
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(page.getByText("Draft the settlement payment")).toBeVisible();
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText(/Routes to a claims manager|waiting for approval/).first()).toBeVisible();

  // Rebecca approves and releases it
  await as(page, "Rebecca Stone");
  await page.goto("/console/payments");
  const card = page.locator("section", { hasText: ref }).first();
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/approved/).first()).toBeVisible();

  await page.locator("section", { hasText: ref }).first().getByRole("button", { name: "Release payment" }).click();
  await expect(page.getByText(/released/).first()).toBeVisible();

  // Laura sees it
  await as(page, "Laura Bennett");
  await page.goto(`/portal?claim=${ref}`);
  await expect(page.getByText("Payments")).toBeVisible();
  await page.getByRole("button", { name: "What's happening with my claim?" }).last().click();
  await expect(page.locator("body")).toContainText(ref, { timeout: 20_000 });

  // Rebecca views the reports
  await as(page, "Rebecca Stone");
  await page.goto("/console/reports");
  await expect(page.getByRole("heading", { name: "SLA compliance by milestone" })).toBeVisible();

  expect(errors.filter((e) => !/favicon|Download the React DevTools/.test(e))).toEqual([]);
});
