// Signed client assertions for `factory token oauth --key` (RFC 7523): a short JWT that says "I am this client", signed with the private
// key of a certificate the system already trusts, such as NetSuite's OAuth 2.0 client credentials flow. The key may arrive on one line
// from the Connect form, so its PEM text is rebuilt before use. Only PS and ES algorithms are allowed; the assertion lives five minutes.
import { constants, createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto";

const ALGS = { PS256: "sha256", PS384: "sha384", PS512: "sha512", ES256: "sha256", ES384: "sha384", ES512: "sha512" } as const;
export type Alg = keyof typeof ALGS;

export interface Assertion {
  alg: string;
  kid: string;
  iss: string;
  aud: string;
  scope?: string;
  key: string;
  now: Date;
}

export function privateKey(text: string): KeyObject {
  const found = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!found) throw new Error("the key must be a PEM private key, starting with -----BEGIN PRIVATE KEY-----");
  const body = found[2].replace(/\s+/g, "").replace(/(.{64})/g, "$1\n");
  return createPrivateKey(`-----BEGIN ${found[1]}-----\n${body.trim()}\n-----END ${found[1]}-----\n`);
}

const b64 = (value: object | Buffer) => (Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))).toString("base64url");

export function clientAssertion(a: Assertion): string {
  if (!(a.alg in ALGS)) throw new Error(`--alg must be one of ${Object.keys(ALGS).join(", ")}`);
  const iat = Math.floor(a.now.getTime() / 1000);
  const head = b64({ typ: "JWT", alg: a.alg, kid: a.kid });
  const claims = b64({ iss: a.iss, aud: a.aud, ...(a.scope ? { scope: a.scope.split(",") } : {}), jti: randomUUID(), iat, exp: iat + 300 });
  const key = privateKey(a.key);
  const options = a.alg.startsWith("PS")
    ? { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST }
    : { key, dsaEncoding: "ieee-p1363" as const };
  return `${head}.${claims}.${b64(sign(ALGS[a.alg as Alg], Buffer.from(`${head}.${claims}`), options))}`;
}
