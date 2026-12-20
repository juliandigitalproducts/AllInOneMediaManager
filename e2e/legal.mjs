// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Verify actual page content, navigation and usable width, including expanded licence text. */
export async function checkLegal({ page, go, check, shot, strings }) {
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const main = page.locator('main').first();
    const fits = async route => {
      const overflow = await main.evaluate(el => [...el.querySelectorAll('.card, .page, table, .chip, details, summary'), el]
        .filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.className || node.tagName));
      check(width + ' /' + route + ' fits its viewport', !overflow.length, overflow.join(', '));
      await shot(page, route + '-' + width);
    };
    await go(page, '/about');
    check(width + ' about identifies the app', (await main.innerText()).includes(strings.about.tagline)
      && await main.locator('img').evaluate(img => img.naturalWidth > 0));
    await fits('about');
    for (const route of ['imprint', 'privacyPolicy', 'licenses']) {
      if (route !== 'imprint') await go(page, '/about');
      await main.locator('md-outlined-button').filter({ hasText: strings.page[route] }).click();
      const section = strings.legal[route === 'privacyPolicy' ? 'privacy' : route];
      await main.getByRole('heading', { name: section.title, exact: true }).waitFor();
      const body = await main.innerText();
      if (route === 'imprint') check(width + ' imprint text', body.includes(section.body.trim().split('\n')[0]));
      if (route === 'privacyPolicy') {
        check(width + ' all privacy sections', Object.values(section).filter(s => s.h).every(s => body.includes(s.h) && body.includes(s.p.split('\n')[0])));
        check(width + ' permissions link', await main.locator('a[href="#/permissions"]').count() === 1);
      }
      if (route === 'licenses') {
        check(width + ' dependency list', await main.locator('tbody tr').count() > 0 && body.includes('@material/web'));
        const summary = main.locator('summary').first();
        await summary.focus();
        await summary.press('Enter');
        check(width + ' licence opens with Enter', (await main.locator('details[open] pre').innerText()).length > 100);
      }
      await fits(route);
    }
  }
}
