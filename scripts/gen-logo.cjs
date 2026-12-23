/**
 * Generates every ExiWave logo asset from one vector description (run in a place with Playwright:
 *   node scripts/gen-logo.cjs). Outputs to ./assets: icon.png, android-icon-foreground.png,
 *   android-icon-monochrome.png, splash-icon.png, notification-icon.png, favicon.png, logo-mark.png
 */
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const WAVE = 'M 190 530 C 270 800, 420 800, 512 570 C 604 800, 754 800, 834 530'
const defs = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3F2FC8"/><stop offset="0.55" stop-color="#7C5CFF"/><stop offset="1" stop-color="#B26CFF"/></linearGradient>
  <radialGradient id="glow" cx="0.3" cy="0.2" r="0.8"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.30"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
  <linearGradient id="wave" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#67E8F9"/><stop offset="0.5" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F9A8D4"/></linearGradient>
  <linearGradient id="cyan" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A5F3FC"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>
  <linearGradient id="pink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FBCFE8"/><stop offset="1" stop-color="#F472B6"/></linearGradient>
</defs>`
const art = (mono) => mono
  ? `<g fill="#fff" stroke="none"><circle cx="360" cy="300" r="76"/><circle cx="664" cy="300" r="76"/></g>
     <path d="${WAVE}" fill="none" stroke="#fff" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>`
  : `<path d="${WAVE}" transform="translate(0 46)" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>
     <circle cx="360" cy="300" r="76" fill="url(#cyan)"/><circle cx="664" cy="300" r="76" fill="url(#pink)"/>
     <path d="${WAVE}" fill="none" stroke="url(#wave)" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>`
const tile = (rx = 232) => `<rect width="1024" height="1024" rx="${rx}" fill="url(#bg)"/><rect width="1024" height="1024" rx="${rx}" fill="url(#glow)"/>`
const wrap = (inner, vb = '0 0 1024 1024') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="1024" height="1024">${defs}${inner}</svg>`
// Adaptive/monochrome layers keep the artwork inside the central ~62% (Android masks the outer ring).
const scaled = (inner, s) => `<g transform="translate(512 512) scale(${s}) translate(-512 -540)">${inner}</g>`

const assets = {
  'icon.png': { size: 1024, svg: wrap(tile(0) + art(false)), bg: true },                       // store icon: square, system masks it
  'android-icon-foreground.png': { size: 1024, svg: wrap(scaled(art(false), 0.66)) },
  'android-icon-monochrome.png': { size: 1024, svg: wrap(scaled(art(true), 0.66)) },
  'splash-icon.png': { size: 512, svg: wrap(tile(232) + art(false)) },
  'notification-icon.png': { size: 96, svg: wrap(scaled(art(true), 0.9)) },
  'favicon.png': { size: 96, svg: wrap(tile(232) + art(false)) },
  'logo-mark.png': { size: 256, svg: wrap(tile(232) + art(false)) }
}

;(async () => {
  const out = path.join(__dirname, '..', 'assets'); fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch(); const page = await browser.newPage()
  for (const [file, a] of Object.entries(assets)) {
    await page.setViewportSize({ width: a.size, height: a.size })
    await page.setContent(`<html><body style="margin:0;background:transparent">${a.svg.replace('width="1024" height="1024"', `width="${a.size}" height="${a.size}"`)}</body></html>`)
    await page.screenshot({ path: path.join(out, file), omitBackground: true, clip: { x: 0, y: 0, width: a.size, height: a.size } })
    console.log('wrote', file)
  }
  await browser.close()
})()
