# SPDX-License-Identifier: GPL-3.0-or-later
"""Run real browser E2E against the locally built static app."""
import functools
import io
import os
import re
import zipfile
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

class Handler(SimpleHTTPRequestHandler):
    # Exercise uhttpd-like generic WASM MIME handling.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.wasm': 'application/octet-stream'}
    def log_message(self, *_args):
        pass


def fixture():
    img = Image.new('RGBA', (100, 80), 'white')
    img.paste((200, 30, 40, 255), (25, 20, 75, 60))
    f = io.BytesIO()
    img.save(f, format='PNG')
    return {'name': 'fixture.png', 'mimeType': 'image/png', 'buffer': f.getvalue()}



def assert_desktop_layout(page):
    # Compare real layout boxes, not hard-coded header/footer heights.
    for width, height in ((1440, 1080), (1280, 850), (1024, 600),
                          (900, 700), (768, 600), (621, 480)):
        page.set_viewport_size({'width': width, 'height': height})
        for scheme in ('light', 'dark'):
            page.emulate_media(color_scheme=scheme)
            boxes = page.evaluate("""() => Object.fromEntries(
                ['.header', '.studio', '.tools', '.workspace-column', '.workspace', '.inspector',
                 '.workspace-footer', '.footer'].map(selector => {
                    const {top, bottom, height} = document.querySelector(selector).getBoundingClientRect();
                    return [selector, {top, bottom, height}];
                }))""")
            footer_top = boxes['.footer']['top']
            for selector in ('.studio', '.workspace-column', '.inspector', '.workspace-footer'):
                assert abs(boxes[selector]['bottom'] - footer_top) <= 1, (width, height, scheme, selector, boxes)
            assert abs(boxes['.footer']['bottom'] - height) <= 1, boxes
            assert abs(boxes['.header']['bottom'] - boxes['.studio']['top']) <= 1, boxes
            if width > 900:
                assert abs(boxes['.tools']['bottom'] - footer_top) <= 1, boxes
            else:
                assert abs(boxes['.tools']['bottom'] - boxes['.workspace']['top']) <= 1, boxes
            assert abs(boxes['.workspace']['bottom'] - boxes['.workspace-footer']['top']) <= 1, boxes
            assert boxes['.workspace']['height'] > 0, boxes
            assert page.locator('.workspace').evaluate("node => !node.contains(document.querySelector('.workspace-footer'))"), boxes
            assert page.evaluate('document.documentElement.scrollHeight <= innerHeight + 1'), boxes
            # A long inspector must scroll internally, not push the footer away.
            scrollable = page.locator('.inspector').evaluate("""node => {
                if (node.scrollHeight <= node.clientHeight) return true;
                node.scrollTop = node.scrollHeight;
                const reachesEnd = node.scrollHeight - node.clientHeight - node.scrollTop <= 1;
                node.scrollTop = 0;
                return reachesEnd;
            }""")
            assert scrollable, boxes
    page.set_viewport_size({'width': 1280, 'height': 850})


def unexpected_requests(requests, url):
    # Object URLs refer to browser-local data, not HTTP transfers. Only allow
    # blobs belonging to the same origin as this test server; the trailing
    # slash in url also prevents accepting a different host or port by prefix.
    return [(method, target) for method, target in requests
            if method != 'GET' or not target.startswith((url, 'blob:' + url))]


def test_request_policy():
    url = 'http://127.0.0.1:38373/'
    allowed = [
        ('GET', url),
        ('GET', url + 'engine.wasm'),
        ('GET', 'blob:' + url + 'e5309759-52d5-4696-8e57-897d9806a6a5'),
    ]
    blocked = [
        ('POST', url + 'upload'),
        ('PUT', url + 'upload'),
        ('POST', 'blob:' + url + 'object'),
        ('GET', 'https://example.invalid/image.png'),
        ('GET', 'blob:https://example.invalid/object'),
        ('GET', 'http://127.0.0.1:38374/image.png'),
        ('GET', 'blob:http://127.0.0.1:38374/object'),
        ('GET', 'http://127.0.0.1:383730/image.png'),
        ('GET', 'blob:http://127.0.0.1:38373@example.invalid/object'),
        ('GET', 'blob:null/object'),
        ('GET', 'data:image/png;base64,AAAA'),
    ]
    for request in allowed:
        assert unexpected_requests([request], url) == [], request
    for request in blocked:
        assert unexpected_requests([request], url) == [request], request
    assert unexpected_requests(allowed + blocked, url) == blocked


def main():
    test_request_policy()
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=ROOT / 'dist'))
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f'http://127.0.0.1:{server.server_port}/'
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN') or None, args=['--no-sandbox'])
            page = browser.new_page(viewport={'width': 1280, 'height': 850}, accept_downloads=True)
            errors, requests = [], []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
            page.on('request', lambda req: requests.append((req.method, req.url)))
            page.goto(url)
            expect(page.locator('#status')).to_have_text('편집 엔진 준비 완료')
            legal = browser.new_page(accept_downloads=True)
            legal.goto(url)
            legal.locator('a[href="legal.html"]').click()
            expect(legal.locator('h1')).to_have_text('Image Studio 라이선스')
            for path in ('LICENSES/GPL-3.0-or-later.txt', 'THIRD_PARTY_NOTICES.txt'):
                assert legal.request.get(url + path).body() == (ROOT / 'dist' / path).read_bytes()
            for path in ('sbom.spdx.json', 'source.tar.gz'):
                with legal.expect_download() as event:
                    legal.locator(f'a[href="{path}"]').click()
                assert event.value.path().read_bytes() == (ROOT / 'dist' / path).read_bytes()
            legal.locator('a[href="./"]').click()
            expect(legal.locator('#status')).to_have_text('편집 엔진 준비 완료')
            legal.close()
            print('PASS: local license page, notices, SBOM and source download')
            # Standalone optimization works without loading an editor image.
            page.locator('[data-tool=optimize]').click()
            expect(page.locator('#opt-run')).to_be_disabled()
            expect(page.locator('#empty')).to_be_visible()
            expect(page.locator('#opt-workspace')).to_be_hidden()
            expect(page.locator('#batch-workspace')).to_be_hidden()
            expect(page.locator('.drop-card')).to_have_count(1)
            page.locator('#opt-file').set_input_files(fixture())
            expect(page.locator('#opt-workspace')).to_be_visible()
            expect(page.locator('#empty')).to_be_hidden()
            expect(page.locator('#opt-cards .file-name')).to_have_text('fixture.png')
            expect(page.locator('#opt-cards .file-thumbnail canvas')).to_be_visible()
            expect(page.locator('#opt-cards .file-details')).to_contain_text('100 × 80 px')
            with page.expect_file_chooser() as chooser:
                page.locator('#open').click()
            chooser.value.set_files({**fixture(), 'name':'header.png'})
            expect(page.locator('#opt-cards .file-name')).to_have_text('header.png')
            page.locator('#opt-clear').click()
            expect(page.locator('#empty')).to_be_visible()
            expect(page.locator('#opt-workspace')).to_be_hidden()
            expect(page.locator('#opt-run')).to_be_disabled()
            with page.expect_file_chooser() as chooser:
                page.locator('#empty-open').click()
            chooser.value.set_files(fixture())
            page.locator('#opt-mode').select_option('lossless')
            with page.expect_download() as event:
                page.locator('#opt-run').click()
            assert event.value.suggested_filename == 'fixture-optimized.png'
            with Image.open(event.value.path()) as out, Image.open(io.BytesIO(fixture()['buffer'])) as src:
                assert out.convert('RGBA').tobytes() == src.convert('RGBA').tobytes()
            expect(page.locator('#opt-result-detail')).to_contain_text('픽셀 일치')
            expect(page.locator('#opt-cards .file-card-result')).to_be_hidden()
            saved_percent = (1 - event.value.path().stat().st_size / len(fixture()['buffer'])) * 100
            expected_percent = '<0.1% 절감' if 0 < saved_percent < 0.1 else f'{saved_percent:.1f}% 절감'
            expect(page.locator('#opt-result-percent')).to_have_text(expected_percent)
            expect(page.locator('#opt-cards .savings-result')).to_have_count(0)
            expect(page.locator('#opt-result-percent')).to_have_count(1)
            assert abs(page.locator('#opt-result-bar').evaluate('(node) => node.value') - saved_percent) < 0.000001
            assert page.locator('.tools button').evaluate_all('(nodes) => nodes.map(node => node.dataset.tool)') == ['geometry', 'adjust', 'background', 'draw', 'effects', 'layers', 'enhance', 'optimize', 'batch', 'project']
            expect(page.locator('.tools .tool-divider')).to_be_visible()
            page.locator('#opt-mode').select_option('smart')
            expect(page.locator('#opt-result')).to_be_hidden()
            expect(page.locator('#opt-cards .file-card-result')).to_be_hidden()
            expect(page.locator('#empty')).to_be_hidden()
            expect(page.locator('#export')).to_be_disabled()
            page.locator('[data-tool=background]').click()
            expect(page.locator('#empty')).to_be_visible()
            page.locator('[data-bg-tab=manual]').click()
            expect(page.locator('#erase')).to_be_visible()
            expect(page.locator('#erase')).to_be_disabled()
            page.locator('[data-bg-tab=color]').click()
            expect(page.locator('#sample')).to_be_visible()
            expect(page.locator('#sample')).to_be_disabled()
            page.locator('[data-tool=draw]').click()
            expect(page.locator('#empty')).to_be_visible()
            expect(page.locator('#draw-pen')).to_be_disabled()
            page.locator('[data-tool=geometry]').click()
            assert_desktop_layout(page)
            print('PASS: desktop/tablet panels align with the footer without gaps')
            # SVG action icons must stay visible and named, even on mobile.
            for width in (1280, 390, 320):
                page.set_viewport_size({'width': width, 'height': 850})
                for scheme in ('light', 'dark'):
                    page.emulate_media(color_scheme=scheme)
                    for selector, label in (('#undo', '실행 취소'), ('#redo', '다시 실행'),
                                            ('[data-action=rotate-left]', '왼쪽 90°'),
                                            ('[data-action=rotate-right]', '오른쪽 90°')):
                        button = page.locator(selector)
                        expect(button).to_have_accessible_name(label)
                        expect(button).to_be_disabled()
                        icon = button.locator('svg.action-icon')
                        expect(icon).to_be_visible()
                        expect(icon).to_have_attribute('aria-hidden', 'true')
                        assert icon.evaluate('(n) => getComputedStyle(n).stroke === getComputedStyle(n).color')
                        bounds = icon.bounding_box()
                        assert bounds['width'] == 18 and bounds['height'] == 18, bounds
            page.set_viewport_size({'width': 1280, 'height': 850})
            print('PASS: action icon visibility and accessible names across themes and screen sizes')
            # Drag feedback must only appear for files, survive child transitions,
            # reset on leave/drop, and keep all menu icons identifiable.
            workspace = page.locator('.workspace')
            expect(page.locator('.drop-idle')).to_be_visible()
            expect(page.locator('.drop-active')).to_be_hidden()
            icons = page.locator('.tools .tool-icon')
            expect(icons).to_have_count(10)
            for scheme in ('light', 'dark'):
                page.emulate_media(color_scheme=scheme)
                colors = icons.evaluate_all('(nodes) => nodes.map(n => getComputedStyle(n).color)')
                assert len(set(colors)) == 10, colors
                assert all(icons.nth(i).is_visible() for i in range(10))
            text_drag = page.evaluate_handle("() => { const d = new DataTransfer(); d.setData('text/plain', 'text'); return d; }")
            workspace.dispatch_event('dragover', {'dataTransfer': text_drag})
            expect(page.locator('.drop-active')).to_be_hidden()
            data = page.evaluate_handle("""bytes => {
                const d = new DataTransfer();
                d.items.add(new File([new Uint8Array(bytes)], 'fixture.png', {type: 'image/png'}));
                return d;
            }""", list(fixture()['buffer']))
            workspace.dispatch_event('dragenter', {'dataTransfer': data})
            expect(page.locator('.drop-active')).to_be_visible()
            expect(page.locator('.drop-idle')).to_be_hidden()
            page.locator('.drop-card').dispatch_event('dragenter', {'dataTransfer': data})
            workspace.dispatch_event('dragleave', {'dataTransfer': data})
            expect(page.locator('.drop-active')).to_be_visible()
            page.locator('.drop-card').dispatch_event('dragleave', {'dataTransfer': data})
            expect(page.locator('.drop-active')).to_be_hidden()
            workspace.dispatch_event('dragenter', {'dataTransfer': data})
            bar = page.locator('.workspace-footer')
            # Crossing into the status bar clears feedback; dropping there must not open a file.
            bar.dispatch_event('dragenter', {'dataTransfer': data})
            expect(workspace).not_to_have_class('workspace dragging')
            bar.dispatch_event('dragover', {'dataTransfer': data})
            assert bar.evaluate("(node, transfer) => !node.dispatchEvent(new DragEvent('drop', {bubbles:true,cancelable:true,dataTransfer:transfer}))", data)
            expect(page.locator('#image-info')).to_have_text('이미지 없음')
            expect(page.locator('#empty')).to_be_visible()
            workspace.dispatch_event('dragenter', {'dataTransfer': data})
            workspace.dispatch_event('drop', {'dataTransfer': data})
            expect(page.locator('#image-info')).to_have_text('100 × 80 px')
            assert_desktop_layout(page)
            expect(page.locator('#empty')).to_be_hidden()
            expect(workspace).not_to_have_class('workspace dragging')
            print('PASS: file drop feedback, nested drag events, image import, and theme-specific icons')
            # Real pixels, not CSS-only effects; no history entry until Apply.
            pixel = "(c) => Array.from(c.getContext('2d').getImageData(50,40,1,1).data)"
            initial = page.locator('#canvas').evaluate(pixel)
            page.locator('[data-tool=draw]').click()
            expect(page.locator('#draw-pen')).to_have_attribute('aria-pressed', 'true')
            palette = page.locator('.draw-palette button')
            expect(palette).to_have_count(12)
            expect(page.locator('[data-draw-color="#375bd2"]')).to_have_attribute('aria-pressed', 'true')
            page.locator('[data-draw-color="#ef4444"]').click()
            expect(page.locator('#draw-color')).to_have_value('#ef4444')
            expect(page.locator('[data-draw-color="#ef4444"]')).to_have_attribute('aria-pressed', 'true')
            page.locator('#draw-color').fill('#00ff00')
            expect(page.locator('.draw-palette [aria-pressed=true]')).to_have_count(0)
            page.locator('[data-draw-color="#22c55e"]').click()
            expect(page.locator('#draw-color')).to_have_value('#22c55e')
            expect(page.locator('.draw-palette [aria-pressed=true]')).to_have_count(1)
            page.locator('#draw-width').fill('12')
            box = page.locator('#overlay').bounding_box()
            page.mouse.move(box['x'] + 40, box['y'] + 40)
            page.mouse.down()
            page.mouse.move(box['x'] + 60, box['y'] + 40, steps=10)
            expect(page.locator('#undo')).to_be_disabled()
            page.mouse.up()
            assert page.locator('#canvas').evaluate(pixel) == [34, 197, 94, 255]
            page.locator('#compare').select_option('original')
            assert page.locator('#canvas').evaluate(pixel) == initial
            assert not page.locator('#overlay').evaluate("node => node.classList.contains('active')")
            page.locator('#compare').select_option('result')
            assert page.locator('#canvas').evaluate(pixel) == [34, 197, 94, 255]
            # The select keeps its native keyboard behavior; focus the tool instead.
            page.locator('#draw-width').focus()
            assert page.locator('#draw-width').evaluate("node => node.dispatchEvent(new KeyboardEvent('keydown', {key:'z', ctrlKey:true, bubbles:true, cancelable:true}))")
            assert page.locator('#canvas').evaluate(pixel) == [34, 197, 94, 255]
            page.locator('#draw-pen').focus()
            page.keyboard.press('Control+z')
            assert page.locator('#canvas').evaluate(pixel) == initial
            expect(page.locator('#undo')).to_be_disabled()
            page.keyboard.press('Control+y')
            assert page.locator('#canvas').evaluate(pixel) == [34, 197, 94, 255]
            page.keyboard.press('Meta+z')
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.keyboard.press('Meta+Shift+z')
            assert page.locator('#canvas').evaluate(pixel) == [34, 197, 94, 255]
            page.locator('#draw-eraser').click()
            expect(page.locator('.draw-palette button:disabled')).to_have_count(12)
            page.locator('#overlay').click(position={'x': 50, 'y': 40})
            assert page.locator('#canvas').evaluate(pixel) == [0, 0, 0, 0]
            page.keyboard.press('Control+s')
            expect(page.locator('#export-dialog')).to_be_visible()
            # A modal must not dispatch app shortcuts or change the history.
            assert page.locator('#export-name').evaluate("node => node.dispatchEvent(new KeyboardEvent('keydown', {key:'z', ctrlKey:true, bubbles:true, cancelable:true}))")
            with page.expect_download() as draw_download:
                page.locator('#export-form button[type=submit]').click()
            assert Image.open(draw_download.value.path()).convert('RGBA').getpixel((50, 40)) == (0, 0, 0, 0)
            page.locator('#undo').click()
            page.locator('#undo').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.locator('#draw-pen').click()
            expect(page.locator('.draw-palette button:disabled')).to_have_count(0)
            expect(page.locator('[data-draw-color="#22c55e"]')).to_have_attribute('aria-pressed', 'true')
            page.mouse.move(box['x'] + 50, box['y'] + 40)
            page.mouse.down()
            page.keyboard.press('Escape')
            page.mouse.up()
            assert page.locator('#canvas').evaluate(pixel) == initial
            expect(page.locator('#undo')).to_be_disabled()
            print('PASS: freehand pen, eraser, stroke undo/redo, cancellation and PNG export')
            page.locator('[data-tool=adjust]').click()
            page.locator('#brightness').fill('30')
            expect(page.locator('#preview-state')).to_have_text('미리보기 · 적용 전')
            changed = page.locator('#canvas').evaluate(pixel)
            assert changed != initial
            expect(page.locator('#undo')).to_be_disabled()
            expect(page.locator('#export')).to_be_disabled()
            page.locator('#compare').select_option('before')
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.locator('#compare').select_option('result')
            assert page.locator('#canvas').evaluate(pixel) == changed
            page.locator('#cancel-preview').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            expect(page.locator('#brightness')).to_have_value('0')
            page.locator('#brightness').fill('30')
            # Apply while the preview is still queued/in flight.
            page.locator('[data-action=adjust]').click()
            expect(page.locator('#status')).to_have_text('편집을 적용했습니다.')
            assert page.locator('#canvas').evaluate(pixel) == changed
            page.locator('#compare').select_option('original')
            assert page.locator('#canvas').evaluate(pixel) == initial
            # Comparison must never affect downloaded pixels.
            page.locator('#export').click()
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            assert list(Image.open(event.value.path()).convert('RGBA').getpixel((50,40))) == changed
            page.locator('#undo').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            expect(page.locator('#undo')).to_be_disabled()
            page.locator('#brightness').fill('20')
            page.locator('[data-tool=background]').click()
            expect(page.locator('#preview-state')).to_have_text('편집 결과')
            assert page.locator('#canvas').evaluate(pixel) == initial
            print('PASS: live preview, comparison, committed export, cancellation, single undo')
            page.locator('[data-tool=background]').click()
            page.locator('[data-bg-tab=color]').click()
            expect(page.locator('#background-preview-title')).to_have_text('색상을 선택하면 자동으로 미리보기가 표시됩니다.')
            expect(page.locator('#background-cancel-preview')).to_be_hidden()
            page.locator('#key-color').fill('#ff0000')
            expect(page.locator('#key-color-value')).to_have_text('선택한 색상: #FF0000')
            expect(page.locator('#background-preview-title')).to_have_text('실시간 미리보기 중')
            page.locator('#background-cancel-preview').click()
            expect(page.locator('#preview-state')).to_have_text('편집 결과')
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.locator('#sample').click()
            page.locator('#overlay').click(position={'x': 3, 'y': 3})
            expect(page.locator('#key-color')).to_have_value('#ffffff')
            expect(page.locator('#key-color-value')).to_have_text('선택한 색상: #FFFFFF')
            expect(page.locator('#background-preview-title')).to_have_text('실시간 미리보기 중')
            expect(page.locator('#export')).to_be_disabled()
            expect(page.locator('#undo')).to_be_disabled()
            expect(page.locator('#background-cancel-preview')).to_be_visible()
            page.locator('#background-cancel-preview').click()
            expect(page.locator('#preview-state')).to_have_text('편집 결과')
            expect(page.locator('#background-cancel-preview')).to_be_hidden()
            assert page.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(0,0,1,1).data[3]') == 255
            page.locator('#sample').click()
            page.locator('#overlay').click(position={'x': 3, 'y': 3})
            page.locator('[data-action=background]').click()
            expect(page.locator('#status')).to_contain_text('배경을 제거했습니다.')
            assert page.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(0,0,1,1).data[3]') == 0
            assert page.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(50,40,1,1).data[3]') == 255
            page.locator('#undo').click()
            assert page.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(0,0,1,1).data[3]') == 255
            page.locator('#redo').click()
            page.locator('[data-tool=geometry]').click()
            page.locator('#resize-w').fill('50')
            expect(page.locator('#resize-h')).to_have_value('40')
            page.locator('[data-action=resize]').click()
            expect(page.locator('#image-info')).to_have_text('50 × 40 px')
            page.locator('#compare').select_option('original')
            expect(page.locator('#image-info')).to_have_text('100 × 80 px')
            page.locator('#compare').select_option('result')
            expect(page.locator('#image-info')).to_have_text('50 × 40 px')
            page.locator('#crop-select').click()
            bounds = page.locator('#overlay').bounding_box()
            page.mouse.move(bounds['x']+5, bounds['y']+5)
            page.mouse.down()
            page.mouse.move(bounds['x']+44, bounds['y']+34, steps=8)
            page.mouse.up()
            expect(page.locator('#crop-w')).to_have_value('40')
            expect(page.locator('#crop-h')).to_have_value('30')
            page.locator('[data-action=crop]').click()
            expect(page.locator('#image-info')).to_have_text('40 × 30 px')
            page.locator('[data-action=rotate-right]').click()
            expect(page.locator('#image-info')).to_have_text('30 × 40 px')
            page.locator('[data-action=rotate-left]').click()
            expect(page.locator('#image-info')).to_have_text('40 × 30 px')
            page.locator('[data-action=rotate-right]').click()
            expect(page.locator('#image-info')).to_have_text('30 × 40 px')
            page.locator('[data-tool=adjust]').click()
            page.locator('[data-action=adjust]').click()
            expect(page.locator('#status')).to_have_text('편집을 적용했습니다.')
            page.locator('[data-tool=effects]').click()
            page.locator('[data-action=gray]').click()
            expect(page.locator('#status')).to_have_text('편집을 적용했습니다.')
            page.locator('#export').click()
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            dl = event.value
            assert dl.suggested_filename == 'fixture-edited.png'
            img = Image.open(dl.path())
            assert img.size == (30, 40) and img.convert('RGBA').getpixel((0, 0))[3] == 0
            page.locator('#export').click()
            page.locator('#format').select_option('image/jpeg')
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            img = Image.open(event.value.path())
            assert img.format == 'JPEG' and img.size == (30, 40)
            page.locator('#export').click()
            page.locator('#format').select_option('image/webp')
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            img = Image.open(event.value.path())
            assert img.format == 'WEBP' and img.size == (30, 40)
            page.locator('#export').click()
            page.locator('#target-kib').fill('4')
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            assert event.value.path().stat().st_size <= 4096
            page.locator('[data-tool=effects]').click()
            for action in ('gaussian', 'edges', 'threshold'):
                page.locator(f'[data-action={action}]').click()
                expect(page.locator('#status')).to_have_text('편집을 적용했습니다.', timeout=95000)
                assert page.locator('#canvas').evaluate('(c) => [c.width,c.height]') == [30,40]
            page.locator('#undo').click()
            expect(page.locator('#status')).to_have_text('실행 취소했습니다.')
            # Layer preview, undo, merge and export; batch does not alter the editor.
            page.locator('#file').set_input_files(fixture())
            expect(page.locator('#image-info')).to_have_text('100 × 80 px')
            page.locator('[data-tool=layers]').click()
            page.locator('#layer-add-rect').click()
            page.locator('#layer-color').fill('#00ff00')
            page.locator('#layer-update').click()
            assert page.locator('#canvas').evaluate(pixel) == [0, 255, 0, 255]
            page.locator('#layer-toggle').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.locator('#undo').click()
            assert page.locator('#canvas').evaluate(pixel) == [0, 255, 0, 255]
            page.locator('[data-tool=draw]').click()
            expect(page.locator('#draw-pen')).to_be_disabled()
            expect(page.locator('#layer-block-note')).to_be_visible()
            page.locator('[data-tool=geometry]').click()
            expect(page.locator('[data-action=resize]')).to_be_disabled()
            page.locator('#export').click()
            page.locator('#format').select_option('image/tiff')
            with page.expect_download() as event:
                page.locator('#export-form button[type=submit]').click()
            with Image.open(event.value.path()) as out:
                assert out.format == 'TIFF' and out.convert('RGBA').getpixel((50,40)) == (0,255,0,255)
            page.locator('[data-tool=layers]').click()
            page.locator('#layer-merge').click()
            page.locator('#undo').click()
            expect(page.locator('#layer-list option')).to_have_count(1)
            page.locator('[data-tool=batch]').click()
            # No selected batch files: show the same entry card, not the editor canvas.
            expect(page.locator('#empty')).to_be_visible()
            expect(page.locator('#batch-workspace')).to_be_hidden()
            expect(page.locator('#canvas-area')).to_be_hidden()
            with page.expect_file_chooser() as chooser:
                page.locator('#empty-open').click()
            chooser.value.set_files([fixture(), {**fixture(), 'name':'second.png'}])
            expect(page.locator('#empty')).to_be_hidden()
            expect(page.locator('#batch-workspace')).to_be_visible()
            expect(page.locator('#canvas-area')).to_be_hidden()
            expect(page.locator('#batch-cards .file-card')).to_have_count(2)
            expect(page.locator('#batch-cards .file-name')).to_have_text(['fixture.png','second.png'])
            expect(page.locator('#batch-cards .file-thumbnail canvas:visible')).to_have_count(2)
            expect(page.locator('#batch-selection')).to_contain_text('2개 이미지')
            page.locator('#batch-clear').click()
            expect(page.locator('#empty')).to_be_visible()
            expect(page.locator('#batch-workspace')).to_be_hidden()
            expect(page.locator('#canvas-area')).to_be_hidden()
            page.locator('[data-tool=geometry]').click()
            expect(page.locator('#canvas-area')).to_be_visible()
            expect(page.locator('#empty')).to_be_hidden()
            page.locator('[data-tool=batch]').click()
            expect(page.locator('#empty')).to_be_visible()
            # The workspace drop is routed to the batch list, not to history.
            batch_drop = page.evaluate_handle("""() => { const t=new DataTransfer();
                t.items.add(new File(['bad'],'unreadable.png',{type:'image/png'}));
                t.items.add(new File(['bad'],'second-unreadable.png',{type:'image/png'}));
                return t; }""")
            page.locator('.workspace').dispatch_event('drop', {'dataTransfer': batch_drop})
            expect(page.locator('#batch-cards .file-name')).to_have_text(['unreadable.png','second-unreadable.png'])
            expect(page.locator('#batch-cards .file-thumbnail span:visible')).to_have_text(['미리보기 없음','미리보기 없음'])
            page.locator('#batch-files').set_input_files([fixture(), {**fixture(), 'name':'second.png'}])
            page.locator('#batch-format').select_option('image/bmp')
            page.locator('#batch-max').fill('50')
            with page.expect_download() as event:
                page.locator('#batch-run').click()
            with zipfile.ZipFile(event.value.path()) as archive:
                assert archive.testzip() is None
                assert sorted(archive.namelist()) == ['fixture.bmp','second.bmp']
                with Image.open(io.BytesIO(archive.read('fixture.bmp'))) as out:
                    assert out.format == 'BMP' and out.size == (50,40)
            expect(page.locator('#batch-cards .file-card-result')).to_have_text([re.compile('변환 완료'),re.compile('변환 완료')])
            assert page.locator('#canvas').evaluate(pixel) == [0,255,0,255]
            print('PASS: layers, TIFF export, batch ZIP conversion and editor isolation')
            # Local optimization must preserve dimensions and remove embedded metadata.
            from PIL.PngImagePlugin import PngInfo
            text = PngInfo()
            text.add_text('GPS', 'private-location')
            src = Image.new('RGBA', (128, 96), (20, 40, 60, 255))
            src.paste((0, 0, 0, 0), (0, 0, 32, 32))
            buf = io.BytesIO()
            src.save(buf, format='PNG', pnginfo=text, compress_level=0)
            raw = buf.getvalue()
            page.locator('#batch-files').set_input_files({'name':'private.png','mimeType':'image/png','buffer':raw})
            for mode in ('metadata', 'lossless', 'smart'):
                page.locator('#batch-mode').select_option(mode)
                expect(page.locator('#batch-convert-controls')).to_be_hidden()
                with page.expect_download() as event:
                    page.locator('#batch-run').click()
                with zipfile.ZipFile(event.value.path()) as archive:
                    data = archive.read('private.png')
                    assert len(data) < len(raw) and b'private-location' not in data
                    with Image.open(io.BytesIO(data)) as out:
                        assert out.size == src.size and out.format == 'PNG'
                        assert out.convert('RGBA').tobytes() == src.tobytes()
                expect(page.locator('#batch-results')).to_contain_text('픽셀 일치')
            assert page.locator('#canvas').evaluate(pixel) == [0,255,0,255]
            page.locator('#batch-mode').select_option('convert')
            page.locator('[data-tool=optimize]').click()
            page.locator('#opt-file').set_input_files({'name':'private.png','mimeType':'image/png','buffer':raw})
            page.locator('#opt-mode').select_option('smart')
            with page.expect_download() as event:
                page.locator('#opt-run').click()
            data = event.value.path().read_bytes()
            assert b'private-location' not in data and len(data) < len(raw)
            assert page.locator('#canvas').evaluate(pixel) == [0,255,0,255]
            # Export metadata control operates on newly encoded output, not the source file.
            page.locator('[data-tool=geometry]').click()
            expect(page.locator('#canvas-area')).to_be_visible()
            expect(page.locator('#batch-workspace')).to_be_hidden()
            for remove in (False, True):
                page.locator('#export').click()
                page.locator('#format').select_option('image/png')
                expect(page.locator('#export-strip-metadata')).to_be_enabled()
                page.locator('#export-strip-metadata').set_checked(remove)
                with page.expect_download() as event:
                    page.locator('#export-form button[type=submit]').click()
                with Image.open(event.value.path()) as out:
                    assert out.convert('RGBA').getpixel((50,40)) == (0,255,0,255)
                if remove:
                    assert b'pHYs' not in event.value.path().read_bytes()
            page.locator('#export').click()
            page.locator('#format').select_option('image/tiff')
            expect(page.locator('#export-strip-metadata')).to_be_disabled()
            page.locator('#cancel-export').click()
            print('PASS: metadata removal and lossless local optimization')
            # Save the editable project from any ordinary editing tool.
            with page.expect_download() as event:
                page.keyboard.press('Control+Shift+s')
            project = event.value.path().read_bytes()
            page.locator('[data-tool=project]').click()
            assert event.value.suggested_filename.endswith('.sshimg')
            page.locator('#file').set_input_files(fixture())
            expect(page.locator('#status')).to_have_text('이미지를 열었습니다.')
            page.once('dialog', lambda dialog: dialog.accept())
            page.locator('#project-file').set_input_files({'name':'fixture.sshimg','mimeType':'application/octet-stream','buffer':project})
            expect(page.locator('#status')).to_have_text('프로젝트를 열었습니다.')
            assert page.locator('#canvas').evaluate(pixel) == [0,255,0,255]
            page.locator('[data-tool=layers]').click()
            expect(page.locator('#layer-list option')).to_have_count(1)
            expect(page.locator('#undo')).to_be_disabled()
            page.locator('#layer-add-text').click()
            expect(page.locator('#layer-list option')).to_have_count(2)
            page.locator('#file').set_input_files(fixture())
            expect(page.locator('#status')).to_have_text('이미지를 열었습니다.')
            page.locator('[data-tool=enhance]').click()
            for key,val in [('x','25'),('y','20'),('w','50'),('h','40')]:
                page.locator('#object-'+key).fill(val)
            page.locator('#object-run').click()
            expect(page.locator('#enhance-apply')).to_be_enabled(timeout=30000)
            assert page.locator('#canvas').evaluate(pixel) == [255,255,255,255]
            page.locator('#enhance-cancel').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            page.locator('#object-run').click()
            expect(page.locator('#enhance-apply')).to_be_enabled(timeout=30000)
            page.locator('#enhance-apply').click()
            expect(page.locator('#status')).to_have_text('편집을 적용했습니다.')
            assert page.locator('#canvas').evaluate(pixel) == [255,255,255,255]
            page.locator('#undo').click()
            assert page.locator('#canvas').evaluate(pixel) == initial
            print('PASS: project save/restore, editable layers, object removal preview/cancel/apply/undo')
            unexpected = unexpected_requests(requests, url)
            assert not unexpected, unexpected
            assert not errors, errors
            print('PASS: desktop import, sample, remove, undo/redo, resize, drag crop, rotate, filters, PNG/JPEG/WebP export, no image upload')
            mobile = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2, color_scheme='dark')
            mobile.goto(url)
            expect(mobile.locator('#status')).to_have_text('편집 엔진 준비 완료')
            expect(mobile.locator('.drop-idle')).to_be_visible()
            expect(mobile.locator('.tools .tool-icon').first).to_be_visible()
            with mobile.expect_file_chooser() as chooser:
                mobile.locator('#empty-open').click()
            chooser.value.set_files(fixture())
            expect(mobile.locator('#image-info')).to_have_text('100 × 80 px')
            mobile.locator('[data-tool=background]').click()
            mobile.locator('[data-bg-tab=color]').click()
            mobile.locator('#tolerance').fill('45')
            expect(mobile.locator('#preview-state')).to_have_text('미리보기 · 적용 전')
            mobile.locator('#compare').select_option('before')
            assert mobile.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(0,0,1,1).data[3]') == 255
            mobile.locator('#compare').select_option('result')
            assert mobile.locator('#canvas').evaluate('(c) => c.getContext("2d").getImageData(0,0,1,1).data[3]') == 0
            mobile.locator('[data-action=background]').click()
            expect(mobile.locator('#status')).to_contain_text('배경을 제거했습니다.')
            assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert mobile.evaluate("""() => {
                const inspector = document.querySelector('.inspector').getBoundingClientRect();
                const footer = document.querySelector('.footer').getBoundingClientRect();
                return Math.abs(inspector.bottom - footer.top) <= 1;
            }""")
            print('PASS: mobile dark theme, background removal, no horizontal page overflow')
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == '__main__':
    main()
