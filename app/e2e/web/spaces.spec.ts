import { expect, test } from "@playwright/test";
import { logIn, resetDatabase, setUpAdmin } from "../support/helpers";

test.beforeEach(() => resetDatabase());

test("creates, switches and renames spaces, which sync", async ({ page, browser }) => {
  await setUpAdmin(page);
  const switcher = page.getByRole("button", { name: "Switch space" });
  await expect(switcher).toHaveText("Personal");

  await switcher.click();
  await page.getByRole("menuitem", { name: "New space…" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Work");
  await page.getByRole("button", { name: "Create space" }).click();
  await expect(switcher).toHaveText("Work");

  await switcher.click();
  await page.getByRole("menuitem", { name: "Rename space…" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Office");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(switcher).toHaveText("Office");

  // An icon beside its name, as a page's: a colour, then the icon.
  await switcher.click();
  await page.getByRole("menuitem", { name: "Change icon…" }).click();
  const picker = page.getByRole("dialog", { name: "The space's icon" });
  await picker.getByRole("radio", { name: "Colour orange" }).click();
  await picker.locator("[data-icon-option=pizza]").click();
  await expect(picker).toBeHidden();
  await expect(switcher.locator("[data-space-icon]")).toHaveAttribute("data-space-icon", "icon:pizza:orange");
  await expect(switcher).toHaveText("Office");
  await expect(page.locator("[data-sync]")).toHaveAccessibleName("Synced");

  // A page of the space open, the sidebar switches to another and stays there.
  await page.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(/\/pages\//);
  await switcher.click();
  await page.getByRole("menuitem", { name: "Personal" }).click();
  await expect(switcher).toHaveText("Personal");
  await page.waitForTimeout(300);
  await expect(switcher).toHaveText("Personal");

  // Another device of the same account gets the space with its name from the server.
  const other = await (await browser.newContext()).newPage();
  await logIn(other);
  await other.getByRole("button", { name: "Switch space" }).click();
  await expect(other.getByRole("menuitem", { name: "Office" }).locator("[data-space-icon]")).toHaveAttribute(
    "data-space-icon",
    "icon:pizza:orange",
  );
});
