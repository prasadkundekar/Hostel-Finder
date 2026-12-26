import { test, expect } from '@playwright/test';

const futureIsoDate = (daysAhead) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
};

test.describe('Phase 10 — End-to-End Student, Owner, and Admin Journeys', () => {
  test('executes all 11 core marketplace journeys against live isolated stack', async ({ page }) => {
    const studentEmail = `e2e.student.${Date.now()}@test.com`;
    const studentPassword = 'Password123';

    // 1. Register a student
    await page.goto('/signup');
    await page.getByLabel(/Full Name/i).fill('E2E Student');
    await page.getByLabel(/Email Address/i).fill(studentEmail);
    await page.getByLabel(/^Password/i).fill(studentPassword);
    await page.getByRole('button', { name: /Create Student Account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Log out from navbar user menu
    await page.locator('button[aria-haspopup="menu"]').click();
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/($|login)/);
    await expect(page.locator('button[aria-haspopup="menu"]')).toHaveCount(0);

    // 2. Login as newly registered student
    await page.goto('/login');
    await page.getByLabel(/Email Address/i).fill(studentEmail);
    await page.getByLabel(/^Password/i).fill(studentPassword);
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 3. Search for hostels
    await page.goto('/search');
    const searchInput = page.locator('#search-query');
    await searchInput.fill('Sunrise');
    await page.getByRole('button', { name: /^Search$/i }).click();
    await expect(page.getByText('Sunrise Student Living')).toBeVisible();

    // 4. View hostel details
    await page.getByRole('link', { name: /Sunrise Student Living/i }).first().click();
    await expect(page).toHaveURL(/\/hostel\//);
    await expect(page.getByRole('heading', { name: 'Sunrise Student Living' })).toBeVisible();

    // 5. Add a favourite
    await page.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByRole('button', { name: /^Saved$/i })).toBeVisible();

    // 6. Create a booking & complete simulated dev payment
    await page.getByRole('button', { name: /Reserve Room/i }).click();
    await expect(page).toHaveURL(/\/book\//);
    await page.getByLabel(/Check-in Date/i).fill(futureIsoDate(15));
    await page.getByLabel(/Check-out Date/i).fill(futureIsoDate(45));
    await page.getByRole('button', { name: /Continue to Review/i }).click();

    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Reserve & Proceed to Pay/i }).click();
    await expect(page.getByText(/Development-Only Payment Simulation/i)).toBeVisible();
    await page.getByRole('button', { name: /Simulate Payment Success/i }).click();

    // 7. View booking history
    await expect(page).toHaveURL(/\/bookings/);
    await expect(page.getByText('Sunrise Student Living').first()).toBeVisible();
    await expect(page.getByText(/confirmed/i).first()).toBeVisible();

    // 8. Cancel the booking
    await page.getByRole('button', { name: /Cancel Booking/i }).first().click();
    await page.getByRole('button', { name: /Yes, Cancel Booking/i }).click();
    await expect(page.getByText(/cancelled/i).first()).toBeVisible();

    // Sign out student
    await page.locator('button[aria-haspopup="menu"]').click();
    await page.getByRole('button', { name: /Sign out/i }).click();

    // 9. Access an approved owner account
    await page.goto('/login');
    await page.getByLabel(/Email Address/i).fill('amit@test.com');
    await page.getByLabel(/^Password/i).fill('test123');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 10. Create and manage a property in Owner Console
    await page.goto('/owner');
    await expect(page.getByText('Owner Property Console')).toBeVisible();
    await page.getByRole('button', { name: /Add Property/i }).click();

    await page.getByLabel(/Property Name/i).fill('E2E Horizon Stay');
    await page.getByLabel(/Description/i).fill('Newly added E2E test property with quiet study halls.');
    await page.getByRole('button', { name: /^Pune$/i }).click();
    await page.getByLabel(/Street \/ Locality/i).fill('99 Law College Road');
    await page.getByLabel(/Pincode/i).fill('411004');
    await page.getByRole('button', { name: /Create Property/i }).click();

    await page.getByRole('button', { name: /Properties \(/i }).click();
    await expect(page.getByText('E2E Horizon Stay')).toBeVisible();

    // Manage room availability for the newly created property
    await page.getByRole('button', { name: /Update Availability/i }).first().click();
    await page.getByRole('button', { name: /Save Inventory/i }).click();
    await expect(page.getByText('Room inventory updated')).toBeVisible();

    // Sign out owner
    await page.locator('button[aria-haspopup="menu"]').click();
    await page.getByRole('button', { name: /Sign out/i }).click();

    // 11. Verify admin moderation
    await page.goto('/login');
    await page.getByLabel(/Email Address/i).fill('admin@hostelfinder.com');
    await page.getByLabel(/^Password/i).fill('admin123');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/admin/);

    await expect(page.getByText('Administration Console')).toBeVisible();
    await page.getByRole('button', { name: /Hostels/i }).click();
    const row = page.locator('tr', { hasText: 'E2E Horizon Stay' });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /Approve/i }).click();
    await expect(row.getByText(/active/i)).toBeVisible();
  });
});

