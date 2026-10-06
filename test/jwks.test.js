// Google 공개키 캐시(src/lib/jwks.js) — 불러오기·시계를 주입해 네트워크 없이 확인한다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JWKS_FAIL_BACKOFF_MS, JWKS_MAX_AGE_MS, JWKS_RETRY_MS, JwksError, createJwksCache, fetchGoogleJwks,
} from '../src/lib/jwks.js';

const KEY = { kid: 'k1', kty: 'RSA' };
const KEYS = new Map([['k1', KEY]]);

/** failOn: 몇 번째 불러오기를 실패시킬지(1부터). */
function setup(failOn = []) {
  const state = { now: 1_000_000, loads: 0 };
  const getJwk = createJwksCache({
    clock: () => state.now,
    load: async () => {
      state.loads += 1;
      if (failOn.includes(state.loads)) throw new JwksError();
      return KEYS;
    },
  });
  return { state, getJwk };
}

describe('createJwksCache', () => {
  it('처음에는 키를 받아 오고, 아는 kid 는 다시 받지 않는다', async () => {
    const { state, getJwk } = setup();

    expect(await getJwk('k1')).toBe(KEY);
    expect(await getJwk('k1')).toBe(KEY);
    expect(state.loads).toBe(1);
  });

  it('모르는 kid 로는 1분에 한 번만 다시 받는다', async () => {
    const { state, getJwk } = setup();
    await getJwk('k1');

    expect(await getJwk('k9')).toBeNull();          // 방금 받았다 — 다시 받지 않는다
    expect(state.loads).toBe(1);

    state.now += JWKS_RETRY_MS + 1;
    expect(await getJwk('k9')).toBeNull();          // 다시 받는다(2회째)
    expect(await getJwk('k8')).toBeNull();          // 1분 안 — 받지 않는다
    expect(state.loads).toBe(2);
  });

  it('Object 프로토타입 이름과 문자열이 아닌 kid 는 null 이다', async () => {
    const { getJwk } = setup();

    for (const kid of ['constructor', '__proto__', 'toString', undefined, null, 1]) {
      expect(await getJwk(kid)).toBeNull();
    }
  });

  it('키가 있는 동안 다시 받기에 실패하면 던지고, 1분 동안은 다시 시도하지 않는다', async () => {
    const { state, getJwk } = setup([2]);
    await getJwk('k1');

    state.now += JWKS_RETRY_MS + 1;
    await expect(getJwk('k9')).rejects.toBeInstanceOf(JwksError);
    expect(await getJwk('k9')).toBeNull();
    expect(await getJwk('k1')).toBe(KEY);           // 가진 키는 그대로 쓴다
    expect(state.loads).toBe(2);
  });

  it('키가 없는 상태에서 실패하면 잠깐 쉬었다가 다시 받는다(Google 장애 때 요청마다 두드리지 않는다)', async () => {
    const { state, getJwk } = setup([1]);

    await expect(getJwk('k1')).rejects.toBeInstanceOf(JwksError);
    await expect(getJwk('k1')).rejects.toBeInstanceOf(JwksError);      // 쉬는 동안 — 받으러 가지 않는다
    expect(state.loads).toBe(1);

    state.now += JWKS_FAIL_BACKOFF_MS + 1;
    expect(await getJwk('k1')).toBe(KEY);
    expect(state.loads).toBe(2);
  });

  it('늦게 끝난 옛 응답이 더 새 키를 덮어쓰지 않는다', async () => {
    const OLD = new Map([['old', { kid: 'old' }]]);
    const NEW = new Map([['new', { kid: 'new' }]]);
    const state = { now: 1_000_000 };
    const pending = [];
    const getJwk = createJwksCache({
      clock: () => state.now,
      load: () => new Promise((resolve) => { pending.push(resolve); }),
    });

    const first = getJwk('old');             // 먼저 시작한 요청(느리다)
    state.now += 1000;
    const second = getJwk('new');            // 나중에 시작한 요청
    pending[1](NEW);
    await second;
    pending[0](OLD);                         // 옛 응답이 뒤늦게 도착
    await first;

    expect(await getJwk('new')).toEqual({ kid: 'new' });
  });

  it('6시간이 지난 키는 쓰지 않고 다시 받으며, 그때 실패하면 던진다', async () => {
    const { state, getJwk } = setup([3]);
    await getJwk('k1');

    state.now += JWKS_MAX_AGE_MS + 1;
    expect(await getJwk('k1')).toBe(KEY);
    expect(state.loads).toBe(2);

    state.now += JWKS_MAX_AGE_MS + 1;
    await expect(getJwk('k1')).rejects.toBeInstanceOf(JwksError);
  });
});

describe('fetchGoogleJwks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('키 목록을 kid → JWK Map 으로 만들고 kid 없는 항목은 버린다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ keys: [KEY, { kty: 'RSA' }, null] }));

    const byKid = await fetchGoogleJwks();

    expect([...byKid.keys()]).toEqual(['k1']);
    expect(byKid.get('k1')).toEqual(KEY);
  });

  it('응답 오류·네트워크 오류·형식 오류·빈 목록은 모두 JwksError 다', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const cases = [
      () => Promise.resolve(new Response('no', { status: 503 })),
      () => Promise.reject(new TypeError('network')),
      () => Promise.resolve(new Response('not json')),
      () => Promise.resolve(Response.json({ keys: [] })),
      () => Promise.resolve(Response.json(null)),
    ];

    for (const impl of cases) {
      spy.mockImplementationOnce(impl);
      await expect(fetchGoogleJwks()).rejects.toBeInstanceOf(JwksError);
    }
  });
});
