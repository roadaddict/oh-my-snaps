import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAppHistory,
  normalizeRoute,
  routesEqual,
  routeTitle,
} from '../../src/ts/app-history.ts';

function createMockWindow() {
  const stack = [null];
  let index = 0;
  const calls = { replaceState: 0, pushState: 0, go: [], back: 0 };
  const listeners = new Set();
  const doc = { title: '' };

  const firePop = () => {
    const ev = { state: stack[index] };
    for (const fn of listeners) fn(ev);
  };

  return {
    calls,
    doc,
    get stackLength() {
      return stack.length;
    },
    get index() {
      return index;
    },
    get currentState() {
      return stack[index];
    },
    win: {
      document: doc,
      history: {
        replaceState(data) {
          calls.replaceState++;
          stack[index] = data;
        },
        pushState(data) {
          calls.pushState++;
          stack.splice(index + 1);
          stack.push(data);
          index = stack.length - 1;
        },
        go(delta = 0) {
          calls.go.push(delta);
          const next = index + delta;
          if (next < 0 || next >= stack.length) return;
          index = next;
          firePop();
        },
        back() {
          calls.back++;
          if (index <= 0) return;
          index -= 1;
          firePop();
        },
      },
      addEventListener(type, fn) {
        if (type === 'popstate') listeners.add(fn);
      },
      removeEventListener(type, fn) {
        if (type === 'popstate') listeners.delete(fn);
      },
    },
    browserBack() {
      if (index <= 0) return false;
      index -= 1;
      firePop();
      return true;
    },
    browserForward() {
      if (index >= stack.length - 1) return false;
      index += 1;
      firePop();
      return true;
    },
  };
}

test('normalizeRoute, routesEqual, and routeTitle handle defaults cleanly', () => {
  assert.deepEqual(normalizeRoute({ view: 'gallery', mode: 'all' }), {
    view: 'gallery',
    mode: 'all',
    selecting: false,
  });
  assert.deepEqual(normalizeRoute({ view: 'editor', photoId: 'p1', tab: 'fix', sub: 'whole' }), {
    view: 'editor',
    photoId: 'p1',
    tab: 'fix',
  });
  assert.deepEqual(normalizeRoute({ view: 'editor', photoId: 'p1', tab: 'colour', sub: 'basic' }), {
    view: 'editor',
    photoId: 'p1',
    tab: 'colour',
  });
  assert.deepEqual(normalizeRoute({ view: 'editor', photoId: 'p1', tab: 'crop', sub: 'curves' }), {
    view: 'editor',
    photoId: 'p1',
    tab: 'crop',
  });

  assert.equal(
    routesEqual(
      { view: 'editor', photoId: 'p1', tab: 'fix', sub: 'whole' },
      { view: 'editor', photoId: 'p1', tab: 'fix' },
    ),
    true,
  );
  assert.equal(
    routesEqual(
      { view: 'editor', photoId: 'p1', tab: 'colour', sub: 'wheels' },
      { view: 'editor', photoId: 'p1', tab: 'colour', sub: 'match' },
    ),
    false,
  );

  assert.equal(routeTitle({ view: 'gallery', mode: 'all' }), 'Oh My Snaps');
  assert.equal(routeTitle({ view: 'gallery', mode: 'fav' }), 'Oh My Snaps · Favourites');
  assert.equal(routeTitle({ view: 'gallery', mode: 'all', selecting: true }), 'Oh My Snaps · Select');
  assert.equal(routeTitle({ view: 'editor', photoId: 'p1', tab: 'film' }), 'Oh My Snaps · Looks');
  assert.equal(routeTitle({ view: 'editor', photoId: 'p1', tab: 'fix', sub: 'curves' }), 'Oh My Snaps · Light · Curves');
  assert.equal(routeTitle({ view: 'editor', photoId: 'p1', tab: 'colour', sub: 'wheels' }), 'Oh My Snaps · Colour · Wheels');
});

test('init uses replaceState only (zero pushState calls on boot)', () => {
  const mock = createMockWindow();
  const h = createAppHistory(mock.win);
  h.init({ view: 'gallery', mode: 'all' }, () => {});
  assert.equal(mock.calls.replaceState, 1);
  assert.equal(mock.calls.pushState, 0);
  assert.equal(mock.doc.title, 'Oh My Snaps');
  assert.equal(h.canGoBack(), false);
  h.dispose();
});

test('natural multi-step Back and Forward through Gallery, Looks, Light, Curves, Colour, Wheels, Crop', () => {
  const mock = createMockWindow();
  const popped = [];
  const h = createAppHistory(mock.win);
  h.init({ view: 'gallery', mode: 'all' }, (r) => {
    popped.push(r);
    // Calling push inside onPop must be ignored
    h.push({ view: 'editor', photoId: 'p1', tab: 'crop' });
  });

  h.push({ view: 'editor', photoId: 'p1', tab: 'film' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'fix' });
  // Duplicate push is deduplicated
  h.push({ view: 'editor', photoId: 'p1', tab: 'fix', sub: 'whole' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'fix', sub: 'curves' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'colour' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'colour', sub: 'wheels' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'crop' });

  assert.equal(mock.stackLength, 7);
  assert.equal(mock.doc.title, 'Oh My Snaps · Crop');
  assert.equal(h.canGoBack(), true);

  for (let i = 0; i < 6; i++) {
    assert.equal(mock.browserBack(), true);
  }
  assert.equal(mock.browserBack(), false);
  assert.deepEqual(
    popped.map((r) => routeTitle(r)),
    [
      'Oh My Snaps · Colour · Wheels',
      'Oh My Snaps · Colour',
      'Oh My Snaps · Light · Curves',
      'Oh My Snaps · Light',
      'Oh My Snaps · Looks',
      'Oh My Snaps',
    ],
  );
  assert.equal(mock.stackLength, 7);

  // Forward × 3 walks cleanly forward
  assert.equal(mock.browserForward(), true);
  assert.equal(mock.doc.title, 'Oh My Snaps · Looks');
  assert.equal(mock.browserForward(), true);
  assert.equal(mock.doc.title, 'Oh My Snaps · Light');
  assert.equal(mock.browserForward(), true);
  assert.equal(mock.doc.title, 'Oh My Snaps · Light · Curves');

  // Branching truncates old forward stack
  h.push({ view: 'editor', photoId: 'p1', tab: 'effects' });
  assert.equal(mock.stackLength, 5);
  assert.equal(mock.browserForward(), false);
  assert.equal(mock.doc.title, 'Oh My Snaps · Film');
  h.dispose();
});

test('backTo jumps directly to Gallery and backIfPrevious prevents ping-pong loops', () => {
  const mock = createMockWindow();
  const popped = [];
  const h = createAppHistory(mock.win);
  h.init({ view: 'gallery', mode: 'all' }, (r) => popped.push(r));

  h.push({ view: 'editor', photoId: 'p1', tab: 'film' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'fix' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'fix', sub: 'curves' });

  // Exiting Curves via backIfPrevious('fix') calls history.back() instead of push
  const pushCountBefore = mock.calls.pushState;
  assert.equal(h.backIfPrevious({ view: 'editor', photoId: 'p1', tab: 'fix' }), true);
  assert.equal(mock.calls.back, 1);
  assert.equal(mock.calls.pushState, pushCountBefore);
  assert.equal(routeTitle(h.getCurrent()), 'Oh My Snaps · Light');

  // Push Colour & Crop, then backTo Gallery jumps delta = -4
  h.push({ view: 'editor', photoId: 'p1', tab: 'colour' });
  h.push({ view: 'editor', photoId: 'p1', tab: 'crop' });
  assert.equal(
    h.backTo((r) => r.view === 'gallery', { view: 'gallery', mode: 'all' }),
    true,
  );
  assert.deepEqual(mock.calls.go, [-4]);
  assert.equal(mock.index, 0);
  assert.equal(h.canGoBack(), false);
  assert.deepEqual(h.getCurrent(), { view: 'gallery', mode: 'all', selecting: false });
  h.dispose();
});
