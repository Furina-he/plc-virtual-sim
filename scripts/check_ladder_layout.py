import argparse
import sys
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError, sync_playwright


MEASURE = """course => {
    const find = id => document.querySelector(`[data-testid="${id}"]`)
    const canvas = find('ladder-canvas')
    const bounds = canvas.getBoundingClientRect()
    const issues = []
    if (innerWidth !== 1280 || innerHeight !== 720 || Number(getComputedStyle(canvas.firstElementChild).zoom) !== 1)
        issues.push('unexpected viewport or zoom')
    if (course === 'A-14') {
        const preview = find('workbench-stage').querySelector('.stage-canvas-host canvas')
        if (!preview || preview.clientHeight < 128 || preview.clientWidth < 640)
            issues.push(`reactor preview too small: ${preview?.clientWidth ?? 0}x${preview?.clientHeight ?? 0}`)
        const centerY = element => {
            const rect = element.getBoundingClientRect()
            return rect.y + rect.height / 2
        }
        for (const index of [0, 1]) {
            const body = find(`ladder-left-rail-${index}`).parentElement
            for (const element of body.querySelectorAll('[data-testid^="ld-el-"]')) {
                const glyph = element.querySelector('svg')
                const wire = element.parentElement.querySelector('[data-testid^="ld-slot:"] > div')
                if (glyph && wire && Math.abs(centerY(glyph) - centerY(wire)) > 0.5)
                    issues.push(`misaligned symbol in ${element.dataset.testid}`)
                if ([...element.querySelectorAll('span')].some(label => label.clientWidth && label.scrollWidth > label.clientWidth))
                    issues.push(`clipped label in ${element.dataset.testid}`)
            }
        }
    }
    for (const bar of [document.documentElement, find('stage-top-toolbar'), find('ladder-editor-view').firstElementChild]) {
        if (bar.scrollWidth > bar.clientWidth || bar.scrollHeight > bar.clientHeight) issues.push('window or toolbar overflow')
    }
    for (const index of [0, 1, 2]) {
        const rung = find(`ladder-rung-${index}`)
        const rect = rung.getBoundingClientRect()
        const body = find(`ladder-left-rail-${index}`)?.parentElement
        if (!body || rect.top < bounds.top || rect.bottom > bounds.bottom || body.scrollWidth > body.clientWidth)
            issues.push(`network ${index + 1} clipped or collapsed`)
    }
    for (const row of document.querySelectorAll('[data-testid^="ladder-var-row-"]')) {
        const value = row.lastElementChild
        if (value.scrollWidth > value.clientWidth || value.getBoundingClientRect().right > row.getBoundingClientRect().right)
            issues.push(`value clipped in ${row.dataset.testid}`)
    }
    return issues
}"""


def check_view(page: Page, course: str, mode: str, theme: str) -> list[str]:
    path = f'/?view=workbench&scene={course}&preset=plc_coding&plcMode={mode}&mode={mode}&theme={theme}&drawer=closed'
    page.goto(urljoin(page.url, path))
    page.get_by_test_id('ladder-rung-2').wait_for()
    if mode == 'demo':
        page.locator('[data-testid^="ld-el-"][data-energized="true"], [data-testid^="ld-live-"]').first.wait_for(state='attached')
    page.evaluate('''async () => {
        await document.fonts.ready
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }''')
    issues = page.evaluate(MEASURE, course)
    if course not in page.get_by_test_id('topbar-project-trigger').inner_text().splitlines():
        issues.append('unexpected course')
    if page.get_by_test_id('ladder-editor-view').get_attribute('data-ladder-mode') != mode:
        issues.append('unexpected mode')
    if page.evaluate("document.documentElement.classList.contains('dark')") != (theme == 'dark'):
        issues.append('unexpected theme')
    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description='Check 1280x720 ladder layouts in an isolated pnpm dev:mock window.')
    parser.add_argument('--port', required=True, type=int, help='Local Electron REMOTE_DEBUGGING_PORT')
    parser.add_argument('--screenshots', type=Path, help='Optional directory for full-size PNGs')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('invalid port')
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp(f'http://127.0.0.1:{args.port}')
        pages = [page for context in browser.contexts for page in context.pages
                 if urlsplit(page.url).hostname in ('localhost', '127.0.0.1') and urlsplit(page.url).scheme == 'http']
        if len(pages) != 1:
            parser.error('expected one local Electron development window')
        page = pages[0]
        info = page.evaluate('async () => window.plcDesktop?.getRuntimeInfo()')
        if not info or info['mode'] != 'mock' or info.get('isPackaged') or not info.get('isolatedPreview'):
            parser.error('refusing to navigate without an isolated mock profile')
        page.set_viewport_size({'width': 1280, 'height': 720})
        page.set_default_timeout(12000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda message: errors.append(message.text)
                if message.type == 'error' or (message.type == 'warning' and 'WebGLShadowMap:' in message.text) else None)
        checked = failures = 0
        for theme in ['light', 'dark']:
            for number in range(1, 21):
                course = f'A-{number:02}'
                for mode in ['demo', 'guided']:
                    errors.clear()
                    try:
                        issues = check_view(page, course, mode, theme)
                    except PlaywrightTimeoutError as error:
                        print(course, mode, theme, str(error), *errors, file=sys.stderr, flush=True)
                        return 1
                    if args.screenshots:
                        page.screenshot(path=args.screenshots / f'{course}-{mode}-{theme}.png')
                    issues.extend(errors)
                    checked += 1
                    if issues:
                        failures += 1
                        print(course, mode, theme, issues, file=sys.stderr, flush=True)
                    if mode == 'demo' and page.get_by_test_id('ladder-phase2-badge').count():
                        break
            print(f'{theme} complete, {checked} checks, {failures} failures', flush=True)
        return int(checked != 72 or failures > 0)


if __name__ == '__main__':
    sys.exit(main())
