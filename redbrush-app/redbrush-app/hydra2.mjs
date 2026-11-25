import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 1500)));
await page.goto('http://localhost:8410/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
console.log(errors[0] || 'no pageerror');
await browser.close();
