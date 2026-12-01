"""Spec 27/28 interaction checks, with all cross-origin traffic intercepted."""
import json
import re
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect
from headless_atlas import ROOT, browser_options, pages

fixture = ROOT / 'test/fixtures/live'
load = lambda file: json.loads(file.read_text())
history = load(fixture / 'timeline.json')
transitions = load(fixture / 'transitions.json')
published = load(ROOT / 'graphs/index.json')
spec = load(ROOT / 'desk/items/r004.json')
before = dict(published, graphs=[g for g in published['graphs'] if g['id'] != 'r004'],
              open=[spec] + published['open'])
fake_module = """
export async function join(project,{onChange}) {
  window.joins=(window.joins||0)+1;
  onChange({enabled:true,count:2,selfKey:'self',visitors:[
    {key:'self',slot:'r004',x:350,y:50},{key:'peer',slot:'r007',x:650,y:50,handle:'reader'}
  ]});
  return {move(p){window.lastPoint=p;},leave(){window.leaves=(window.leaves||0)+1;}};
}
"""


def exercise(page, url, width):
    errors, methods, cursors = [], [], []
    reads = dict(index=0, timeline=0)
    mode = dict(index=before, activity=transitions[0], timeline=history)
    page.on('pageerror', lambda error: errors.append(str(error)))
    def remote(route):
        req = route.request
        methods.append(req.method)
        path = urlsplit(req.url)
        action = parse_qs(path.query).get('action', [''])[0]
        if path.path == '/js/world-presence.js':
            return route.fulfill(content_type='application/javascript', body=fake_module, headers={'Access-Control-Allow-Origin': '*'})
        assert req.method == 'GET' and parse_qs(path.query)['project'] == ['ramsey-atlas']
        if action == 'timeline':
            reads['timeline'] += 1
            return route.fulfill(json=mode['timeline']) if mode['timeline'] else route.abort()
        assert action == 'activity'
        cursors.append(parse_qs(path.query).get('since'))
        if mode['activity'] is None:
            return route.abort()
        route.fulfill(json=mode['activity'])

    def index(route):
        reads['index'] += 1
        if mode['index'] is None:
            return route.abort()
        route.fulfill(json=mode['index'])

    page.route('https://**/*', remote)
    page.route('**/graphs/index.json', index)
    page.clock.install()
    # The desk and publication resolve independently. Advance virtual time only
    # after both responses have completed and the viewer has scheduled its next read.
    page.add_init_script("""
      window.pollCycles=0;
      const schedule=window.setTimeout;
      window.setTimeout=function(fn,delay,...args){
        if (fn?.name==='poll') window.pollCycles++;
        return schedule.call(this,fn,delay,...args);
      };
    """)
    def next_poll():
        cycle=page.evaluate('window.pollCycles')
        page.clock.fast_forward(15100)
        page.wait_for_function('cycle=>window.pollCycles>cycle',arg=cycle)

    page.goto(url)
    drawer = page.locator('#drawer-r004')
    expect(drawer).to_have_attribute('data-state','claimed')
    expect(drawer).to_have_accessible_name(re.compile('Claimed by ~ada'))
    drawer.focus()
    page.keyboard.press('Enter')
    dialog = page.get_by_role('dialog')
    expect(dialog).to_contain_text('Claimed by ~ada')
    assert dialog.get_by_text('Claim this spot').count() == 0
    page.keyboard.press('Escape')
    expect(drawer).to_be_focused()
    open_tile = page.locator('#drawer-r007')
    open_tile.focus()
    page.keyboard.press('Enter')
    item = next(i for i in published['open'] if i['item_id'] == 'r007')
    expect(dialog).to_contain_text(item['title'])
    expect(dialog).to_contain_text(item['detail']['tier'])
    expect(dialog).to_contain_text(str(item['detail']['effort']['minutes'])+' min')
    expect(dialog).to_contain_text('How it works')
    expect(dialog.locator('img')).to_have_attribute('src','./'+item['detail']['preview'])
    expect(dialog.get_by_role('link',name='Claim this spot')).to_have_attribute('href','https://loopfunder.com/help-build/ramsey-atlas?claim=r007')
    page.keyboard.press('Escape')

    if width == 375:
        assert page.evaluate('window.joins||0') == 0
        page.get_by_role('button',name='Show visitors').click()
    expect(page.locator('#people-count')).to_have_text('2 people here')
    expect(open_tile.locator('.drawer-marker')).to_have_count(1)
    open_tile.focus()
    page.clock.fast_forward(300)
    assert page.evaluate('window.lastPoint.slot') == 'r007'
    page.get_by_role('button',name='Hide visitors').click()
    expect(page.locator('.drawer-marker')).to_have_count(0)
    assert page.evaluate('window.leaves') == 1

    # Each read is the authoritative live snapshot, with incremental events.
    page.wait_for_function('window.pollCycles>0')
    for i, state in [(1,'open'),(2,'claimed'),(3,'submitted'),(4,'checked'),(5,'agreeing'),(6,'open'),(7,'claimed'),(8,'submitted'),(9,'accepted')]:
        mode['activity'] = transitions[i]
        next_poll()
        expect(drawer).to_have_attribute('data-state',state)
        if state in ('checked','agreeing'):
            expect(page.locator('#activity-list')).to_contain_text('Being checked')
            if width == 375:
                assert drawer.evaluate('e=>getComputedStyle(e).animationName') == 'none'
    assert cursors[1] == [transitions[0]['cursor']]
    assert page.locator('.graph-link[href="#r004"]').count() == 0
    mode['index']=published
    next_poll()
    expect(drawer).to_have_attribute('data-state','built')
    expect(page.locator('.graph-card[data-slot=r004]')).to_contain_text('Placed by ~ada')
    drawer.click()
    expect(page.locator('#graph-title')).to_be_visible()
    page.get_by_role('button', name='Back to the atlas').click()
    expect(page.locator('#atlas')).to_be_visible()

    mode['activity']=transitions[-1]
    next_poll()
    expect(drawer).to_have_attribute('data-state','open')
    expect(page.locator('.graph-link[href="#r004"]')).to_have_count(0)
    mode.update(index=before, activity=None)
    next_poll()
    page.wait_for_timeout(100)
    n=len(cursors)
    mode['index']=published
    next_poll()
    expect(drawer).to_have_attribute('data-state','built')
    assert len(cursors)==n, 'desk backoff must leave published polling active'
    page.evaluate("""Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))""")
    n=reads['index']
    page.clock.fast_forward(60000)
    assert reads['index']==n
    page.evaluate("""delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))""")

    page.emulate_media(reduced_motion='reduce')
    page.goto(url+'?replay=1#drawers')
    expect(page.locator('#replay-panel')).to_have_attribute('data-ready','true')
    expect(page.locator('.graph-card')).to_have_count(0)
    expect(page.locator('#feature')).to_be_hidden()
    expect(page.locator('#commissions')).to_be_hidden()
    scrub=page.get_by_role('slider',name='Replay position')
    scrub.focus()
    for _ in range(4): page.keyboard.press('ArrowRight')
    expect(drawer).to_have_attribute('data-state','historical')
    expect(drawer.locator('img')).to_have_count(0)
    page.keyboard.press('ArrowRight')
    expect(drawer).to_have_attribute('data-state','empty')
    page.keyboard.press('ArrowRight')
    expect(drawer).to_have_attribute('data-state','built')
    expect(page.locator('#replay-caption')).to_contain_text('UTC')
    page.keyboard.press('End')
    expect(page.locator('.graph-card')).to_have_count(len(published['graphs']))
    expect(page.locator('#drawer-r007')).to_have_attribute('data-state','open')
    for speed in ['4','16','1']: page.locator('#speed').select_option(speed)
    page.get_by_role('button',name='Play again').click()
    page.get_by_role('button',name='Pause').click()
    page.get_by_role('button',name='Return to live').click()
    expect(page.locator('#replay')).to_be_focused()
    assert 'replay=' not in page.url
    expect(page.locator('#commissions')).to_be_visible()
    page.get_by_role('link',name='Replay',exact=True).click()
    expect(page.locator('#replay-panel')).to_have_attribute('data-ready','true')
    assert reads['timeline']==1
    page.go_back()
    expect(page.locator('#replay-panel')).to_be_hidden()
    assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
    # Fresh offline replay uses only the bundled seed art and keyboard controls.
    mode.update(index=None,timeline=None,activity=None)
    page.goto(url+'?replay=1#drawers')
    expect(page.locator('#replay-panel')).to_have_attribute('data-ready','true')
    expect(page.locator('#atlas-message')).to_be_visible()
    scrub.focus()
    page.keyboard.press('End')
    expect(page.locator('.graph-card')).to_have_count(3)
    expect(page.locator('#replay-caption')).to_contain_text('Published order')
    page.get_by_role('button',name='Return to live').click()
    expect(page.locator('#slots-count')).to_contain_text('unavailable')
    assert not errors, errors
    assert set(methods)=={'GET'}, methods


if __name__ == '__main__':
    options=browser_options()
    with pages() as url, sync_playwright() as runner:
        for width in [375,1440]:
            browser=runner.chromium.launch(**options)
            try:
                context=browser.new_context(viewport={'width':width,'height':900},
                    reduced_motion='reduce' if width==375 else 'no-preference')
                exercise(context.new_page(),url,width)
                print(f'{width}px published-layout live, replay and presence passed')
            finally:
                browser.close()
