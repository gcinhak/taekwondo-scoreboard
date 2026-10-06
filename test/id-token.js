// 테스트용 Google ID 토큰 서명 — 테스트 안에서 만든 RSA 키로 서명한다(네트워크·실제 키 없음).
import { b64urlFromBytes } from '../src/lib/google-auth.js';

const te = new TextEncoder();
export const TEST_KID = 'k1';
export const TEST_HEADER = Object.freeze({ alg: 'RS256', kid: TEST_KID, typ: 'JWT' });

/** JSON 값을 JWT 조각(base64url)으로 만든다. */
export const encodePart = (value) => b64urlFromBytes(te.encode(JSON.stringify(value)));

/** @returns {Promise<{ jwk: object, sign: (claims: object, header?: object) => Promise<string>, getJwk: (kid: string) => Promise<object|null> }>} */
export async function createTokenSigner() {
  const keys = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: TEST_KID };
  const sign = async (claims, header = TEST_HEADER) => {
    const input = `${encodePart(header)}.${encodePart(claims)}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, te.encode(input));
    return `${input}.${b64urlFromBytes(new Uint8Array(signature))}`;
  };
  return { jwk, sign, getJwk: async (kid) => (kid === TEST_KID ? jwk : null) };
}
