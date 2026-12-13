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

test("orders the spaces as the account moves them, by their menus or by dragging their headings, on its other devices too", async ({
  page,
  browser,
}) => {
  await setUpAdmin(page);
  await createSpace(page, "Work");
  await createSpace(page, "Attic");
  const order = page.locator("[data-spaces] [data-space]");
  const names = () => order.locator("[data-tree-heading]");
  await expect(names()).toHaveText(["Personal", "Attic", "Work"]);

  await spaceAction(page, "Work", "Move up");
  await expect(names()).toHaveText(["Personal", "Work", "Attic"]);
  await spaceAction(page, "Personal", "Move down");
  await expect(names()).toHaveText(["Work", "Personal", "Attic"]);

  // Dragged by its heading onto the upper half of another, it goes before it.
  await spaceSection(page, "Attic")
    .locator("[data-tree-heading]")
    .dragTo(spaceSection(page, "Work").locator("[data-tree-heading]"), { targetPosition: { x: 20, y: 1 } });
  await expect(names()).toHaveText(["Attic", "Work", "Personal"]);
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await expect(other.locator("[data-spaces] [data-space] [data-tree-heading]")).toHaveText([
    "Attic",
    "Work",
    "Personal",
  ]);
});
