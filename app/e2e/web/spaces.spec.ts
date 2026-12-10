import { expect, test } from "@playwright/test";
import { createSpace, logIn, resetDatabase, setUpAdmin, spaceAction, spaceSection } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("lists every space with its pages in the sidebar, and creates, renames and folds them, which sync", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  const personal = spaceSection(page, "Personal");
  await expect(personal).toBeVisible();
  await expect(page.getByRole("button", { name: "Actions for the space Personal" })).toBeVisible();

  await createSpace(page, "Work");
  await spaceAction(page, "Work", "Rename space…");
  await page.getByRole("textbox", { name: "Name" }).fill("Office");
  await page.getByRole("button", { name: "Rename" }).click();
  const office = spaceSection(page, "Office");
  await expect(office).toBeVisible();
  await expect(spaceSection(page, "Work")).toHaveCount(0);

  // An icon beside its name, as a page's: a colour, then the icon.
  await spaceAction(page, "Office", "Change icon…");
  const picker = page.getByRole("dialog", { name: "The space's icon" });
  await picker.getByRole("radio", { name: "Colour orange" }).click();
  await picker.locator("[data-icon-option=pizza]").click();
  await expect(picker).toBeHidden();
  await expect(office.locator("[data-space-icon]")).toHaveAttribute("data-space-icon", "icon:pizza:orange");

  // Each space's pages under it.
  await office.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(/\/pages\//);
  await page.getByRole("textbox", { name: "Title" }).fill("Plans");
  const plans = page.url();
  await personal.getByRole("button", { name: "New page" }).click();
  await expect(page).not.toHaveURL(plans);
  await page.getByRole("textbox", { name: "Title" }).fill("Diary");
  await expect(page.getByRole("tree", { name: "Office" }).getByRole("link")).toHaveText(["Plans"]);
  await expect(page.getByRole("tree", { name: "Personal" }).getByRole("link")).toHaveText(["Diary"]);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // Its heading folds it away, as remembered.
  const heading = office.locator("[data-tree-heading]");
  await heading.click();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("tree", { name: "Office" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("tree", { name: "Office" })).toHaveCount(0);
  await expect(page.getByRole("tree", { name: "Personal" })).toBeVisible();
  await heading.click();
  await expect(page.getByRole("tree", { name: "Office" })).toBeVisible();

  // Another device of the same account gets the space with its name, its icon and its page from the server.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  const there = spaceSection(other, "Office");
  await expect(there.locator("[data-space-icon]")).toHaveAttribute("data-space-icon", "icon:pizza:orange");
  await expect(there.getByRole("link", { name: "Plans" })).toBeVisible();
});
