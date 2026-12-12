"""Local WebKit UI checks. All Supabase traffic is intercepted: no live test posts."""
import json
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('KFICS_UI_BASE', 'http://127.0.0.1:4173')
OUT = Path(os.environ.get('KFICS_UI_ARTIFACTS', '/tmp/kfics-ui-checks'))
OUT.mkdir(exist_ok=True)
OWNER = '4534a69c-0247-4618-8435-62c8963efb79'
USER = '52fbc827-1996-4982-9155-37b9ef2d5acf'
STORY = dict(id=19, author_id=OWNER, title='Browser test book', summary='Mocked integration data only.', genre='Mystery', content_type='book', status='published', age_label='G', profiles=dict(id=OWNER, display_name='Author'))
ROOT = dict(id=100, story_id=19, author_id=OWNER, username='Author', body='A comment', created_at='2026-12-12T05:00:00Z', parent_id=None, reply_to=None, like_count=0, liked_by_me=False, profiles=dict(id=OWNER, display_name='Author'))

with sync_playwright() as p:
    browser = p.webkit.launch()
    for width in [320, 600, 758, 1024]:
        context = browser.new_context(viewport=dict(width=width, height=1024))
        context.route('https://*.supabase.co/**', lambda route: route.fulfill(status=200, content_type='application/json', body='[]'))
        page = context.new_page()
        page.goto(BASE + '/account.html')
        toggle = page.locator('[data-nav-more]')
        expect(toggle).to_have_attribute('aria-expanded', 'false')
        initial_height = page.locator('.site-nav').bounding_box()['height']
        logo = page.locator('.brand')
        expect(logo).to_have_text('K-fics')
        style = logo.evaluate('(e) => {const s=getComputedStyle(e);return {background:s.backgroundColor,color:s.color,radius:s.borderRadius,align:s.textAlign}}')
        assert style == dict(background='rgb(0, 0, 0)', color='rgb(255, 255, 255)', radius='8px', align='center'), style
        toggle.click()
        expect(toggle).to_have_attribute('aria-expanded', 'true')
        assert page.locator('.site-nav').bounding_box()['height'] > initial_height
        expect(page.locator('[data-nav="notifications"]')).to_be_visible()
        for target in page.locator('.site-nav > a, [data-nav-more], .nav-more-panel a:not([data-nav-admin])').all():
            assert target.bounding_box()['height'] >= 44
        assert page.locator('[data-nav-more-panel]').evaluate('(e)=>getComputedStyle(e).position') == 'static'
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), width
        page.locator('[data-nav="notifications"]').focus()
        page.keyboard.press('Escape')
        expect(toggle).to_be_focused()
        expect(toggle).to_have_attribute('aria-expanded', 'false')
        if width == 600:
            page.screenshot(path=str(OUT/'menu-logo-webkit.png'), full_page=False)
        context.close()
    print('WebKit menu/brand/normal-flow tests passed at 320, 600, 758, 1024px.', flush=True)
    context = browser.new_context(java_script_enabled=False, viewport=dict(width=600,height=1024))
    page = context.new_page(); page.goto(BASE+'/account.html')
    expect(page.locator('[data-nav="profile"]')).to_be_visible()
    expect(page.locator('[data-nav="notifications"]')).to_be_visible()
    expect(page.locator('[data-nav-more]')).not_to_be_visible()
    context.close(); print('No-JavaScript navigation fallback passed.', flush=True)

    state = dict(comments=[dict(ROOT)], likes=[], posts=[], mark=[], reads=[], notice_read=False)
    def mock(route):
        request = route.request; path = urlparse(request.url).path
        try: args = json.loads(request.post_data or '{}')
        except ValueError: args = {}
        result = []
        if path == '/rest/v1/stories': result = [STORY]
        elif path == '/rest/v1/chapters': result = [dict(id=14,title='First chapter',chapter_order=1,content='Readable text.',stories=STORY)]
        elif path == '/rest/v1/profiles': result = [dict(id=USER,display_name='Reader',is_admin=False,is_owner=False)]
        elif path.endswith('/kfics_story_stats'): result = [dict(story_id=19,read_count=2,comment_count=len(state['comments']))]
        elif path.endswith('/kfics_list_story_comments'): result = state['comments'][args.get('p_offset',0):args.get('p_offset',0)+50]
        elif path.endswith('/kfics_set_comment_like'):
            state['likes'].append(args); state['comments'][0]['liked_by_me'] = args['p_liked']; state['comments'][0]['like_count'] = int(args['p_liked'])
            result = dict(liked=args['p_liked'],like_count=int(args['p_liked']))
        elif path == '/rest/v1/story_comments' and request.method == 'POST':
            state['posts'].append(args); row=dict(ROOT); row.update(args,id=101,username='Reader',reply_to='Author',parent_id=args.get('parent_id')); state['comments'].append(row); result=[row]
        elif path.endswith('/kfics_notification_count'): result = 0 if state['notice_read'] else 1
        elif path.endswith('/kfics_list_notifications'): result = [dict(id=1,story_id=19,comment_id=100,kind='comment',created_at=ROOT['created_at'],read_at=ROOT['created_at'] if state['notice_read'] else None,actor_name='Reader',story_title=STORY['title'],body='<script>safe text</script>')]
        elif path.endswith('/kfics_mark_notifications_read'): state['mark'].append(args);state['notice_read']=True;result=1
        elif path.endswith('/kfics_record_story_read'): state['reads'].append(args);result=dict(recorded=True,read_count=2)
        elif path.endswith('/is_feature_banned') or path.endswith('/kfics_has_upgrade'): result=False
        elif path.endswith('/kfics_overwrite_status'): result=dict(can_open_editor=False,is_creator=False,is_overwriter=False)
        elif path == '/rest/v1/reader_settings': result=[dict(words_per_page=750,max_pages_per_chapter=10)]
        route.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(result))
    context=browser.new_context(viewport=dict(width=600,height=1024))
    context.route('https://*.supabase.co/**',mock)
    context.route('**/api/cubedash-link',lambda route:route.fulfill(status=200,content_type='application/json',body='{"notifications":[]}'))
    context.add_init_script('localStorage.setItem("kfics.session", '+json.dumps(json.dumps(dict(access_token='mock-token',user=dict(id=USER))))+');window.fetch=undefined;window.Promise=undefined;')
    page=context.new_page(); errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(BASE+'/story.html?id=19#comment-100')
    expect(page.locator('#comment-100')).to_be_visible()
    expect(page.locator('[data-book-stat-id="19"]')).to_have_text('2 reads · 1 comment')
    like=page.locator('[data-kfics-like="100"]');like.click();expect(like).to_have_text('Unlike (1)');expect(like).to_have_attribute('aria-pressed','true')
    like.click();expect(like).to_have_text('Like (0)')
    page.locator('[data-kfics-reply="100"]').click()
    expect(page.locator('[data-kfics-reply-label]')).to_contain_text('Reply to Author')
    page.locator('[data-kfics-comment-form] textarea').fill('A reply from the browser test')
    page.locator('[data-kfics-comment-form] button[type=submit]').click()
    expect(page.locator('#comment-101')).to_contain_text('A reply from the browser test')
    assert state['posts'][0]['parent_id']=='100',state['posts']
    expect(page.locator('[data-book-stat-id="19"]')).to_have_text('2 reads · 2 comments')
    page.locator('[data-kfics-bookmark]').click();expect(page.locator('[data-kfics-bookmark]')).to_have_attribute('aria-pressed','true')
    page.screenshot(path=str(OUT/'comments-webkit.png'),full_page=True)
    page.goto(BASE+'/notifications.html')
    expect(page.locator('.kfics-notification-body')).to_have_text('<script>safe text</script>')
    expect(page.locator('.kfics-notification-actions a')).to_have_attribute('href','/story?id=19#comment-100')
    page.locator('.kfics-notification-actions button').click();expect(page.locator('[data-notifications-count]')).to_have_text('0 unread')
    page.locator('[data-notifications-mark-all]').click();assert state['mark'][-1]['p_ids'] is None
    page.screenshot(path=str(OUT/'notifications-webkit.png'),full_page=False)
    assert not errors,errors
    print('WebKit comments, like/unlike, reply, bookmark, real counts and notifications passed with fetch/Promise absent and no page errors.',flush=True)
    context.close();browser.close()
