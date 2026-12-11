import {test, expect} from '@playwright/test';

const NAV = ['Home', 'My Garage', 'Compare', 'Investment', 'Import & Review', 'Analytics', 'Settings'];

function navButton(page, name) {
  return page.getByRole('navigation', {name: 'Garage sections'})
    .getByRole('button', {name, exact: true});
}

test.describe('GarageLedger primary workspaces', () => {
  test.beforeEach(async ({page}) => {
    // Playwright gives each test a fresh browser context. Leave its storage
    // intact across reloads so persistence is exercised.
    await page.goto('/');
    await page.getByRole('button', {name: /Open local workspace/i}).click();
    await expect(page.getByRole('heading', {name: 'Import & Review', level: 1})).toBeVisible();
  });

  test('exposes app navigation including Settings when no account menu is present', async ({page}) => {
    for (const label of NAV) {
      await expect(page.getByRole('button', {name: label, exact: true}).first()).toBeVisible();
    }
    await expect(page.getByRole('button', {name: 'Onboarding', exact: true})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Quick configuration', exact: true})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Data sources', exact: true})).toHaveCount(0);
  });

  test('browser path follows navigation, reload, and back', async ({page}) => {
    await expect(page).toHaveURL(/\/app\/import$/);
    await navButton(page, 'Compare').click();
    await expect(page).toHaveURL(/\/app\/compare$/);
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Compare', level: 1})).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', {name: 'Import & Review', level: 1})).toBeVisible();
    await expect(page).toHaveURL(/\/app\/import$/);
    await page.goBack();
    await expect(page.getByRole('button', {name: /Open local workspace/i})).toBeVisible();
  });

  test('My Garage hosts collection, quick config and parts', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'My Garage'})).toBeVisible();
    for (const tab of ['Collection', 'Bulk edit', 'Completion', 'Quick config', 'Parts']) {
      await expect(page.getByRole('button', {name: tab, exact: true}).first()).toBeVisible();
    }
    await page.getByRole('button', {name: 'Quick config', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Individual', exact: true})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Batch', exact: true})).toBeVisible();
    await page.getByRole('button', {name: 'Parts', exact: true}).click();
    await expect(page.getByText(/Record installed parts manually/i)).toBeVisible();
  });

  test('Compare workspace offers explicit modes and empty state', async ({page}) => {
    await page.getByRole('button', {name: 'Compare', exact: true}).click();
    await expect(page.getByLabel('Compare mode')).toBeVisible();
    const modes = await page.getByLabel('Compare mode').locator('option').allTextContents();
    expect(modes.join(' ')).toMatch(/Current vs current/i);
    expect(modes.join(' ')).toMatch(/Current vs stock/i);
    expect(modes.join(' ')).toMatch(/Current vs gold-max/i);
    expect(modes.join(' ')).toMatch(/Reference profile vs reference/i);
    expect(modes.join(' ')).toMatch(/Tracker-displayed vs tracker-displayed/i);
    expect(modes.join(' ')).toMatch(/Calculated candidate vs calculated candidate/i);
    await expect(page.getByText(/Select two or more cars to compare/i)).toBeVisible();
  });

  test('Import & Review unifies acquire, review, file import, sources, history', async ({page}) => {
    await page.getByRole('button', {name: 'Import & Review', exact: true}).click();
    for (const section of ['Acquire', 'Review queue', 'File import', 'Sources', 'History']) {
      await expect(page.getByRole('tab', {name: section})).toBeVisible();
    }
    await page.getByRole('tab', {name: 'File import'}).click();
    await expect(page.getByRole('heading', {name: 'Import garage file'})).toBeVisible();
    await page.getByRole('tab', {name: 'History'}).click();
    await expect(page.getByText('No historical observations yet.')).toBeVisible();
  });

  test('Investment never invents exact remaining cost without coverage', async ({page}) => {
    await page.getByRole('button', {name: 'Investment', exact: true}).click();
    await expect(page.getByText(/Reference schedule totals do not require installed parts/i)).toBeVisible();
    await expect(page.getByText(/Exact remaining · reference/i)).toBeVisible();
    await expect(page.getByText(/Reference schedule coverage/i)).toBeHidden();
    await page.locator('summary', {hasText: 'Technical tallies'}).click();
    await expect(page.getByText(/Reference schedule coverage/i)).toBeVisible();
    await expect(page.getByText(/Exact remaining coverage/i)).toBeVisible();
    await expect(page.getByText(/Stock config recorded/i)).toBeVisible();
  });

  test('Analytics empty state points to import', async ({page}) => {
    await navButton(page, 'Analytics').click();
    await expect(page.getByRole('heading', {name: 'No cars yet'})).toBeVisible();
    await page.getByRole('button', {name: /Start import & review/i}).click();
    await expect(page.getByRole('heading', {name: 'Import & Review', level: 1})).toBeVisible();
  });

  test('Garage Completion exposes stock installed-configuration confirmation controls', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await page.getByRole('button', {name: 'Completion', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Garage completion'})).toBeVisible();
    await page.getByLabel('Completion category').selectOption('stock_profile_confirmation');
    await expect(page.getByRole('heading', {name: /Stock installed-configuration confirmation/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Select eligible shown/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Confirm stock parts/i})).toBeVisible();
    await expect(page.getByText(/do not authorize confirmation/i)).toBeVisible();
  });

  test('Garage Completion exposes gold-max installed-configuration confirmation controls', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await page.getByRole('button', {name: 'Completion', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Garage completion'})).toBeVisible();
    await page.getByLabel('Completion category').selectOption('gold_max_configuration_confirmation');
    await expect(page.getByRole('heading', {name: /Gold-max installed-configuration confirmation/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Select eligible shown/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Confirm gold-max parts/i})).toBeVisible();
    await expect(page.getByText(/do not authorize confirmation/i)).toBeVisible();
  });

  test('Garage Completion exposes No-EIP confirmation and operator reconfirmation controls', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await page.getByRole('button', {name: 'Completion', exact: true}).click();
    await page.getByLabel('Completion category').selectOption('no_eip_configuration_confirmation');
    await expect(page.getByRole('heading', {name: /No-EIP installed-configuration confirmation/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Confirm No-EIP parts/i})).toBeVisible();
    await expect(page.getByText(/do not authorize confirmation/i)).toBeVisible();
    await page.getByLabel('Completion category').selectOption('operator_reconfirmation');
    await expect(page.getByRole('heading', {name: /Operator reconfirmation/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Promote to operator confirmation/i})).toBeVisible();
    await expect(page.getByText(/not personal operator approval/i)).toBeVisible();
  });

  test('Garage Completion exposes selected upgrade-profile confirmation controls', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await page.getByRole('button', {name: 'Completion', exact: true}).click();
    await page.getByLabel('Completion category').selectOption('selected_profile_configuration_confirmation');
    await expect(page.getByRole('heading', {name: /Selected upgrade-profile confirmation/i})).toBeVisible();
    await expect(page.getByLabel('Selected profile EIP default')).toBeVisible();
    await expect(page.getByRole('button', {name: /Confirm selected profiles/i})).toBeVisible();
    await expect(page.getByText(/Owned stars alone do not authorize/i)).toBeVisible();
  });

  test('Garage Completion exposes manual configuration assistance controls', async ({page}) => {
    await page.getByRole('button', {name: 'My Garage', exact: true}).click();
    await page.getByRole('button', {name: 'Completion', exact: true}).click();
    await page.getByLabel('Completion category').selectOption('manual_configuration_assistance');
    await expect(page.getByRole('heading', {name: /Manual configuration assistance/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Confirm zero-EIP manual configs/i})).toBeVisible();
    await expect(page.getByText(/Rank residuals are diagnostic only/i)).toBeVisible();
  });

  test('Settings exposes personal workspace copy controls', async ({page}) => {
    await navButton(page, 'Settings').click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();
    await expect(page.getByRole('heading', {name: /Personal workspace copy/i})).toBeVisible();
    await expect(page.getByLabel('Destination workspace id')).toBeVisible();
    await expect(page.getByRole('button', {name: /Preview copy/i})).toBeVisible();
    await expect(page.getByRole('button', {name: /Authorize and create copy/i})).toBeVisible();
  });

  test('Investment shows recorded configuration coverage without implying operator confirmation', async ({page}) => {
    await page.getByRole('button', {name: 'Investment', exact: true}).click();
    await page.locator('summary', {hasText: 'Technical tallies'}).click();
    await expect(page.getByText(/Gold-max config recorded/i)).toBeVisible();
    await expect(page.getByText(/No-EIP config recorded/i)).toBeVisible();
    await expect(page.getByText(/Selected-profile recorded/i)).toBeVisible();
    await expect(page.getByText(/Manual config recorded/i)).toBeVisible();
    await expect(page.getByText(/Acceptance-prepared \(tooling\)/i).last()).toBeVisible();
    await expect(page.getByText(/Operator-confirmed/i).last()).toBeVisible();
    await expect(page.getByText(/Exact remaining coverage/i)).toBeVisible();
  });

  test('synthetic import then compare selection flow', async ({page}) => {
    const garage = {
      schema: 'garageledger-1',
      cars: [
        {
          raw: {carId: 'car-a', car: 'Alpha Test', star: 3, locked: false, evo: true},
          active: true,
          status: 'verified',
          class: 'B',
          maxStars: 5,
          revision: 1,
          current: {rank: 1800, top_speed_mph: 210, acceleration: 70, handling: 60, nitro: 55},
          history: [],
          parts: {},
          evoParts: {},
        },
        {
          raw: {carId: 'car-b', car: 'Beta Test', star: 2, locked: false},
          active: true,
          status: 'verified',
          class: 'B',
          maxStars: 4,
          revision: 1,
          current: {rank: 1600, top_speed_mph: 200, acceleration: 65, handling: 58, nitro: 50},
          history: [],
          parts: {},
          evoParts: {},
        },
        {
          raw: {carId: 'car-c', car: 'Gamma Test', star: 1, locked: false},
          active: true,
          status: 'draft',
          class: 'D',
          maxStars: 3,
          revision: 1,
          current: {rank: 1200, top_speed_mph: null, acceleration: 50, handling: 40, nitro: null},
          history: [],
          parts: {},
          evoParts: {},
        },
      ],
      imports: [],
      catalog: {},
    };

    await page.getByRole('button', {name: 'Import & Review', exact: true}).click();
    await page.getByRole('tab', {name: 'File import'}).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'synthetic-garage.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(garage)),
    });
    await expect(page.getByText(/Preview: 3 active cars/i)).toBeVisible();
    await page.getByRole('button', {name: 'Apply import'}).click();
    await expect(page.getByText(/Saved locally/i)).toBeVisible();

    await navButton(page, 'My Garage').click();
    await page.getByLabel('Search cars').fill('Gamma');
    await page.getByLabel('Sort collection').selectOption('name');

    await navButton(page, 'Analytics').click();
    await expect(page.getByRole('heading', {name: 'Garage progression'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Unlocked: 3 cars', exact: true})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Operator confirmed: 0 cars', exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Resources remaining'})).toBeVisible();
    const desktop = page.viewportSize();
    for (const width of [768, 390]) {
      await page.setViewportSize({width, height: 844});
      const {clientWidth, scrollWidth} = await page.locator('html').evaluate(({clientWidth, scrollWidth}) => ({clientWidth, scrollWidth}));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
      await expect(page.getByRole('table', {name: 'Garage progression by class'})).toBeVisible();
    }
    await page.setViewportSize(desktop);
    await expect(page.getByText(/2 of 3 cars show stats in Auto/i)).toBeHidden();
    await expect(page.getByRole('heading', {name: 'Data coverage'})).toBeHidden();
    await page.locator('summary', {hasText: 'Technical coverage diagnostics'}).click();
    await expect(page.getByText(/2 of 3 cars show stats in Auto/i)).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Data coverage'})).toBeVisible();

    await page.getByRole('button', {name: 'EVO installed: 1 car', exact: true}).click();
    await expect(page.locator('.collection-results strong')).toHaveText('1 car');
    await expect(page.getByRole('heading', {name: 'Alpha Test'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeHidden();
    await expect(page.getByLabel('Sort collection')).toHaveValue('name');
    await page.getByRole('button', {name: 'Clear Analytics filter: EVO installed'}).click();
    await expect(page.getByLabel('Search cars')).toHaveValue('Gamma');
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeVisible();
    await page.getByLabel('Search cars').fill('');

    await navButton(page, 'Analytics').click();
    await page.getByRole('button', {name: 'Class D · Not recorded gold-max: 1 car', exact: true}).click();
    const classDChip = page.getByRole('button', {name: 'Clear Analytics filter: Class D · Not recorded gold-max'});
    await expect(classDChip).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeVisible();
    await navButton(page, 'Analytics').click();
    await page.getByRole('button', {name: 'Class B · Not recorded gold-max: 2 cars', exact: true}).click();
    await expect(page.locator('.collection-results strong')).toHaveText('2 cars');
    await expect(page.getByRole('heading', {name: 'Beta Test'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeHidden();
    await page.goBack();
    await expect(page.getByRole('heading', {name: 'Garage progression'})).toBeVisible();
    await page.goBack();
    await expect(classDChip).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeVisible();
    await page.reload();
    await expect(classDChip).toBeVisible();
    await expect(page.locator('.collection-results strong')).toHaveText('1 car');
    await expect(page.getByRole('heading', {name: 'Gamma Test'})).toBeVisible();
    await classDChip.click();
    await expect(page.locator('.collection-results strong')).toHaveText('3 cars');

    await navButton(page, 'Compare').click();
    await expect(page.getByLabel('Compare mode')).toHaveValue('auto_vs_auto');
    await page.locator('summary', {hasText: 'Bulk select'}).click();
    await page.getByRole('button', {name: 'Select filtered'}).click();
    await expect(page.getByText(/Bulk select \(3\)/)).toBeVisible();
    await page.getByLabel('Compare mode').selectOption('current_vs_current');
    await page.getByRole('button', {name: 'Table', exact: true}).click();
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('cell', {name: 'Alpha Test'})).toBeVisible();
    await expect(page.getByRole('cell', {name: 'Beta Test'})).toBeVisible();
    await expect(page.getByRole('cell', {name: 'Gamma Test'})).toBeVisible();
  });

  test('mobile nav remains reachable', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    const topnav = page.locator('.app-topnav');
    expect(await topnav.evaluate((element) => getComputedStyle(element).position)).toBe('sticky');
    const menuToggle = page.getByRole('button', {name: 'Toggle primary navigation'});
    await menuToggle.click();
    await navButton(page, 'Analytics').click();
    await expect(page.getByRole('heading', {name: 'Analytics'})).toBeVisible();
    await page.goto('/app/settings');
    await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible();
    await page.evaluate(() => {
      document.querySelector('.app-main').style.minHeight = '1800px';
      window.scrollTo(0, 600);
    });
    expect(await topnav.evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBe(0);
  });
});
