// Google ID 토큰 검증(src/lib/google-auth.js). 테스트 안에서 RSA 키를 만들어 서명한다 — 네트워크를 쓰지 않는다.
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeJwt, parseDomains, verifyIdToken } from '../src/lib/google-auth.js';
import { TEST_HEADER, createTokenSigner, encodePart } from './id-token.js';

const NOW = 1_800_000_000;
const CLAIMS = {
  iss: 'https://accounts.google.com', aud: 'cid', exp: NOW + 600,
  email: 't1@gvcs-mg.org', email_verified: true, hd: 'gvcs-mg.org', name: '합성 교사',
};
let signer;

beforeAll(async () => {
  signer = await createTokenSigner();
});

const opts = (over = {}) => ({
  clientId: 'cid', allowedDomains: 'gvcs-mg.org', nowSec: NOW, getJwk: signer.getJwk, ...over,
});
const verify = async (claims, over, header) => verifyIdToken(await signer.sign(claims, header), opts(over));

describe('verifyIdToken', () => {
  it('정상 토큰이면 payload 를 돌려준다', async () => {
    const payload = await verify(CLAIMS);

    expect(payload.email).toBe('t1@gvcs-mg.org');
  });

  it('aud·iss 가 다르거나 만료됐으면 401 로 거부한다', async () => {
    await expect(verify({ ...CLAIMS, aud: 'other' })).rejects.toMatchObject({ status: 401, code: 'bad_aud' });
    await expect(verify({ ...CLAIMS, iss: 'evil.com' })).rejects.toMatchObject({ status: 401, code: 'bad_iss' });
    await expect(verify({ ...CLAIMS, exp: NOW })).rejects.toMatchObject({ status: 401, code: 'expired' });
  });

  it('서명 변조·모르는 kid·RS256 이 아닌 알고리즘은 401 이다', async () => {
    const [h, , s] = (await signer.sign(CLAIMS)).split('.');
    const tampered = [h, encodePart({ ...CLAIMS, email: 'x@gvcs-mg.org' }), s].join('.');

    await expect(verifyIdToken(tampered, opts())).rejects.toMatchObject({ status: 401, code: 'bad_signature' });
    await expect(verify(CLAIMS, {}, { ...TEST_HEADER, kid: 'k9' })).rejects.toMatchObject({ status: 401, code: 'unknown_kid' });
    await expect(verify(CLAIMS, {}, { ...TEST_HEADER, alg: 'none' })).rejects.toMatchObject({ status: 401, code: 'bad_alg' });
  });

  it('형식이 틀린 토큰은 키를 찾기 전에 401 이다', async () => {
    let asked = false;
    const getJwk = async () => { asked = true; return signer.jwk; };

    await expect(verifyIdToken('x', opts({ getJwk }))).rejects.toMatchObject({ status: 401, code: 'malformed_token' });
    expect(asked).toBe(false);
  });

  it('머리·내용이 JSON 객체가 아니면 401 이다', async () => {
    const nullHeader = [encodePart(null), encodePart(CLAIMS), 'AAAA'].join('.');
    const numberPayload = [encodePart(TEST_HEADER), encodePart(7), 'AAAA'].join('.');

    await expect(verifyIdToken(nullHeader, opts())).rejects.toMatchObject({ status: 401, code: 'malformed_token' });
    await expect(verifyIdToken(numberPayload, opts())).rejects.toMatchObject({ status: 401, code: 'malformed_token' });
  });

  it('hd 와 검증된 이메일 도메인이 모두 허용 목록에 있어야 한다', async () => {
    const cases = [
      { hd: 'other.org', email: 'x@other.org' },   // 둘 다 다름
      { hd: 'other.org' },                          // hd 만 다름
      { email: 'x@other.org' },                     // 이메일만 다름
      { email_verified: false },                    // 이메일 미검증
      { hd: undefined },                            // hd 없음 — Workspace 가 관리하지 않는 계정
    ];

    for (const over of cases) {
      await expect(verify({ ...CLAIMS, ...over })).rejects.toMatchObject({ status: 403, code: 'domain_not_allowed' });
    }
  });

  it('hd 는 대소문자를 가리지 않는다', async () => {
    expect((await verify({ ...CLAIMS, hd: 'GVCS-MG.ORG' })).email).toBe('t1@gvcs-mg.org');
  });

  it('clientId·허용 도메인 설정이 비어 있으면 어떤 토큰도 통과시키지 않는다(500)', async () => {
    const { aud, ...noAud } = CLAIMS;

    expect(aud).toBe('cid');
    await expect(verify(noAud, { clientId: undefined })).rejects.toMatchObject({ status: 500, code: 'no_client_id' });
    await expect(verify({ ...CLAIMS, aud: '' }, { clientId: '' })).rejects.toMatchObject({ status: 500, code: 'no_client_id' });
    await expect(verify(CLAIMS, { allowedDomains: '' })).rejects.toMatchObject({ status: 500, code: 'no_allowed_domain' });
  });
});

describe('보조 함수', () => {
  it('decodeJwt 는 조각 수가 틀리면 throw 한다', () => {
    expect(() => decodeJwt('a.b')).toThrow();
  });

  it('parseDomains 는 쉼표 목록·배열을 소문자로 정리한다', () => {
    expect(parseDomains(' A.org, b.ORG ,')).toEqual(['a.org', 'b.org']);
    expect(parseDomains(['X.org'])).toEqual(['x.org']);
  });
});
