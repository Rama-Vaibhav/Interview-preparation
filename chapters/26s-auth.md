## Authentication at work — 🔴 P1

The first half of this chapter explained the ideas the way interviews test them, with a sign-in you build yourself: bcrypt hashes, JWT access tokens and rotating refresh tokens in cookies. Inside a company with thousands of employees you will rarely build that. The organisation already runs an **identity provider** (IdP). It knows every employee, enforces multi-factor authentication, applies sign-in policies and disables accounts when people leave. Applications hand sign-in over to it, and users sign in once for all of them: **single sign-on** (SSO).

That still leaves a lot of security-critical code for you, and this half builds it:

- the API's check of every access token it receives;
- a web application's sign-in, built so that no token ever reaches JavaScript;
- sessions that resist theft, fixation and cross-site request forgery;
- permissions that depend on what a person does *and* on which plant they work at;
- identities for services, and the ways to take access away again.

The running example is the maintenance work-order API from Chapter 25. Planners create and release work orders. Technicians start and complete the ones assigned to them. Supervisors cancel and reassign. Each person works at one or more plants, and a planner at Nagpur (plant `NGP1`) must not release work at Pune (`PUN1`).

> **Note:** the code is TypeScript on Node.js 24.12 with Express 5.3.0, jose 6.3.1 for JWTs and openid-client 6.9.1 for OpenID Connect. The identity provider in the tests is a small fake written for this chapter (`test/fakeIdp.ts`), so that every flow runs offline and the tests can play the attacker. The project's 79 Vitest tests, including the exercise solutions, all pass. HTTP exchanges are real curl 8.7.1 output with the `Date`, `Connection` and `Keep-Alive` headers removed. Long header lines are wrapped, with the continuation indented, and JSON bodies are indented for print. Facts about standards and products come from the documents named in the text, read in December 2026. Logs inside exercise statements are invented scenarios.

> **Hypothesis:** Chapter 1's hypothesis H3 is that employees sign in with **Microsoft Entra ID** (called Azure Active Directory until 2023), because the company uses Microsoft Teams. Its confidence is medium. No public source says which identity provider internal applications use, or whether some still rely on Windows sign-in against an on-premises Active Directory. The code in this half uses only the open standards, OAuth 2.0 and OpenID Connect, so it works the same with Entra ID, Keycloak, Okta or AD FS. Notes that apply only to Entra ID say so. In your first week, ask: "How do users sign in to our internal applications, and who registers a new application with the identity provider?"

### Who does what

```mermaid
flowchart LR
  I["Identity provider<br/>Entra ID, Keycloak ..."]
  U["Browser<br/>React SPA"] -- "session cookie" --> B["BFF<br/>OIDC client"]
  I -- "user's tokens,<br/>after sign-in" --> B
  I -- "service's token<br/>(client credentials)" --> S["Reliability report<br/>a service"]
  B -- "Bearer access token" --> A["Work-order API<br/>resource server"]
  S -- "Bearer access token" --> A
  I -. "public signing keys (JWKS)" .-> A
```

The arrows show where tokens and keys travel.

The standards name four parties:

| Party | In this chapter | What it holds | What it checks |
|---|---|---|---|
| **Identity provider**: OpenID provider and OAuth authorization server | Entra ID or similar; a fake in the tests | Accounts, MFA, application registrations, private signing keys | The user's credentials; which client is asking; which API a token is for |
| **Client** | The BFF ("backend for frontend"), a *confidential* client: it runs on a server and can keep a secret | Its client secret or certificate; each user's tokens, server-side | `state`, `nonce` and PKCE at sign-in; its session cookie; CSRF |
| **Resource server** | The work-order API | No sessions at all | Every token on every request, then the permissions |
| **Service client** | The nightly reliability report | Its own credentials | Nothing: the API checks the service like any other caller |

A sign-in returns two kinds of token, and mixing them up is a classic mistake:

- The **ID token** tells the *client* who signed in. Its audience is the client: OpenID Connect Core says its `aud` "MUST contain the OAuth 2.0 client_id". It is never sent to an API.
- The **access token** is for the *API*. A client should treat it as opaque, because its format is agreed between the identity provider and the API. Microsoft's documentation says plainly that "you can't validate tokens for Microsoft Graph according to these rules due to their proprietary format".

Two words describe permissions, and they answer different questions:

- A **scope**, or *delegated permission*, says what the *client application* may do on the user's behalf: "the maintenance UI may call the work-order API for this user".
- A **role**, or *app role*, says what the *user* may do in the application. Entra ID's claims reference describes the `roles` claim this way: "For user tokens, this set of values contains the assigned roles of the user on the target application."

A token can carry both. This API exposes a single scope, so checking the audience is enough to know that the client may call it. An API with several scopes, such as `WorkOrders.Read` and `WorkOrders.ReadWrite`, must also check that each operation's scope is present. RFC 6750 answers a missing scope with 403 and `error="insufficient_scope"`.

> **In the enterprise:** older enterprise applications often use **SAML 2.0** for single sign-on instead of OpenID Connect. The roles are the same: an identity provider, a service provider that trusts it, and signed assertions, in XML rather than JWT. New applications should use OpenID Connect. If you inherit a SAML integration, treat assertion validation like token validation: signature, issuer, audience, expiry, and a library that has had its security updates.

## Checking a bearer token — 🔴 P1

An access token is a **bearer token**: whoever holds it can use it, as with cash. The API therefore checks everything a token says before it believes any of it. With a JWT, that check needs no call to the identity provider on each request. The API verifies the signature with the provider's public key, which it downloads from the provider's **JWKS** endpoint (JSON Web Key Set) and caches. The endpoint's address is in the provider's discovery document, at `/.well-known/openid-configuration` under the issuer URL.

This middleware runs in front of every `/api` route:

```ts
// src/bearer.ts: the resource server's check of the access token, on every API request
import type { RequestHandler, Response } from 'express';
import { errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { problem } from './problem.ts';

export interface BearerOptions {
  issuer: string;                  // compared exactly with the token's "iss"
  audience: string;                // this API's identifier at the identity provider
  keys: JWTVerifyGetKey;           // createRemoteJWKSet(new URL(jwksUri)) in production
  algorithms?: string[];           // an allowlist: the token's own "alg" is never trusted
  typ?: string;                    // "at+jwt", if the identity provider sets it (RFC 9068)
  clockToleranceSeconds?: number;  // allowed difference between clocks
  now?: () => Date;
}

/** Who is calling, in the API's terms. Nothing after this middleware reads the token. */
export interface Principal {
  subject: string;                 // "sub": a user, or the client itself for service tokens
  clientId: string | undefined;    // the application that obtained the token
  roles: string[];
  scopes: string[];
}

const REALM = 'work-orders';

/** 401 with the challenge RFC 6750 defines. No credentials at all: no error code. */
function challenge(res: Response, error?: string, description?: string): void {
  const params = [`realm="${REALM}"`];
  if (error !== undefined) params.push(`error="${error}"`);
  if (description !== undefined) params.push(`error_description="${description}"`);
  res.set('WWW-Authenticate', `Bearer ${params.join(', ')}`);
  problem(res, 401);
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string')
    : typeof v === 'string' ? v.split(' ').filter(Boolean) : [];

export function principalOf(claims: JWTPayload): Principal {
  const clientId = claims.client_id ?? claims.azp;
  return {
    subject: String(claims.sub),
    clientId: typeof clientId === 'string' ? clientId : undefined,
    roles: strings(claims.roles),
    scopes: strings(claims.scope ?? claims.scp),
  };
}

/** The keys could not be fetched. The token may be fine, so this must not become a 401. */
function cannotCheck(err: unknown): boolean {
  return !(err instanceof errors.JOSEError)          // the key request itself failed
    || err instanceof errors.JWKSTimeout
    || err.code === 'ERR_JOSE_GENERIC';              // the key endpoint sent no usable keys
}

export function bearerAuth(opts: BearerOptions): RequestHandler {
  return async (req, res, next) => {
    const match = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(req.get('Authorization') ?? '');
    if (match === null) {
      challenge(res);
      return;
    }
    try {
      const { payload } = await jwtVerify(match[1]!, opts.keys, {
        issuer: opts.issuer,
        audience: opts.audience,
        algorithms: opts.algorithms ?? ['RS256', 'ES256'],
        typ: opts.typ,
        clockTolerance: opts.clockToleranceSeconds ?? 30,
        requiredClaims: ['sub', 'exp'],
        currentDate: opts.now?.(),
      });
      res.locals.principal = principalOf(payload);
      next();
    } catch (err) {
      if (cannotCheck(err)) {
        console.error('cannot check access tokens:', err);
        res.set('Retry-After', '5');
        problem(res, 503, 'auth-unavailable', 'Sign-in cannot be checked right now',
          'Try again in a few seconds');
        return;
      }
      // Never log the token. The check that failed, and the token's iss and aud, are safe
      const e = err as errors.JOSEError & { claim?: string; payload?: JWTPayload };
      console.warn('token rejected:', e.code, e.claim ?? '-',
        JSON.stringify({ iss: e.payload?.iss, aud: e.payload?.aud }));
      challenge(res, 'invalid_token', err instanceof errors.JWTExpired
        ? 'The access token expired' : 'The access token is not valid');
    }
  };
}
```

Each option of `jwtVerify` stops a different attack:

**Signature, with a key the provider published.** `keys` finds the public key named by the token's `kid` header (key ID). A token signed with any other key, or changed after signing, fails here.

**An algorithm allowlist.** The `alg` header of a token is chosen by whoever made the token, so the API must not let it decide how the token is checked. RFC 8725 (JWT Best Current Practices) requires that "Libraries MUST enable the caller to specify a supported set of algorithms and MUST NOT use any other algorithms". List the algorithms your provider uses, and nothing else.

**The issuer, compared exactly.** `iss` must equal the configured issuer string, character for character. Copy it from the discovery document: a missing or extra trailing slash is a different issuer.

**The audience.** The provider issues tokens for many APIs. Without this check, a token the user obtained for another API, say payroll, would work here. Worse, every API that receives tokens could replay them against yours. Microsoft's documentation names the problem: "Validating and accepting tokens meant for another resource is an example of the confused deputy problem". RFC 9700, the OAuth 2.0 Security Best Current Practice, says access tokens "SHOULD be audience-restricted", and that is only useful if APIs check it.

**The token type.** RFC 9068 gives JWT access tokens the header `typ: at+jwt`. A resource server "MUST verify that the "typ" header value is "at+jwt" or "application/at+jwt" and reject tokens carrying any other value". This keeps out ID tokens, which come from the same issuer and are signed with the same keys. Not every provider sets this type yet. If yours does not, leave `typ` unset and rely on the audience, because an ID token's audience is the client and never the API.

**Time.** `exp` (expiry) and `nbf` (not before) are checked with 30 seconds of tolerance for clocks that differ slightly. RFC 9068 allows a leeway of "usually no more than a few minutes". A large tolerance quietly extends the life of every stolen token.

**Required claims.** A token without `sub` names nobody, so it is refused even if everything else is correct.

The answer to a refused token is deliberately vague: "The access token is not valid". A legitimate client cannot fix a forged token anyway, and telling an attacker which check failed helps them. The server's log says exactly what happened, without the token itself. This test pins down the log line for a token issued for another API:

```ts
// test/bearer.test.ts (excerpt)
it("logs the check that failed and the token's iss and aud, never the token", async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const wrong = await token({ aud: '6e1f0c55-0000-4000-8000-000000000001' });
  await call(api(), `Bearer ${wrong}`).expect(401);
  const logged = warn.mock.calls.map((args) => args.join(' ')).join('\n');
  warn.mockRestore();
  expect(logged).toBe('token rejected: ERR_JWT_CLAIM_VALIDATION_FAILED aud '
    + `{"iss":"${ISSUER}","aud":"6e1f0c55-0000-4000-8000-000000000001"}`);
  expect(logged).not.toContain(wrong.split('.')[2]);
});
```

### Nine ways to forge a token

The tests make tokens the way an attacker would and check that each is refused with the same 401:

```ts
// test/bearer.test.ts (excerpt)
const attacks: [string, () => Promise<string>][] = [
  ['that is not valid yet', () => token({ nbf: now() + 300 })],
  ['issued for another API', () => token({ aud: 'api://payroll' })],
  ['from another issuer', () => token({ iss: 'https://login.example.net/other' })],
  ['without a subject', () => token({ sub: undefined })],
  ['signed with a key the API does not trust', () => token({}, {}, attackerKey)],
  ['that is an ID token, not an access token', () => token({}, { typ: 'JWT' })],
  ['with no signature at all (alg "none")', async () =>
    new UnsecuredJWT({ iss: ISSUER, aud: AUDIENCE, sub: 'u-1001', exp: now() + 300 })
      .encode()],
  ['signed with HS256, using the public key as the secret', () =>
    new SignJWT({ iss: ISSUER, aud: AUDIENCE, sub: 'u-1001', exp: now() + 300 })
      .setProtectedHeader({ alg: 'HS256', kid: 'k1', typ: 'at+jwt' })
      .sign(new TextEncoder().encode(JSON.stringify(goodJwk)))],
  ['whose roles were changed after signing', async () => {
    const [header, , signature] = (await token()).split('.');
    const payload = Buffer.from(JSON.stringify({
      iss: ISSUER, aud: AUDIENCE, sub: 'u-1001', roles: ['NGP1.Supervisor'], exp: now() + 300,
    })).toString('base64url');
    return `${header}.${payload}.${signature}`;
  }],
];

it.each(attacks)('refuses a token %s', async (_, make) => {
  const res = await call(api(), `Bearer ${await make()}`).expect(401);
  expect(res.headers['www-authenticate']).toBe(INVALID);
});
```

| Forged token | Stopped by |
|---|---|
| Not valid yet (`nbf` in the future) | The time check |
| Issued for another API | `audience` |
| From another issuer | `issuer` |
| Without a subject | `requiredClaims` |
| Signed with the attacker's own key | The signature: the key named by `kid` does not match |
| An ID token presented as an access token | `typ` |
| `alg: none`, with no signature at all | The allowlist; jose also never verifies `none` |
| HS256 with the provider's *public* key as the shared secret | The allowlist; jose's key sets also accept only public-key algorithms |
| Roles edited after signing | The signature |

> **Verified:** as an experiment, the `algorithms` option was deleted and the tests were run again. All nine attacks were still refused. jose's key sets reject `none` and HS256 outright ("Unsupported "alg" value for a JSON Web Key Set"), and given a single EC public key for an HS256 token, jose throws instead of using the key as an HMAC secret. Older libraries in other languages were not this careful, and "algorithm confusion" attacks, such as the HS256 forgery in the table, worked against them. Keep the allowlist. It costs one line, it does not depend on a library's internals, and RFC 8725 requires libraries to offer it for exactly this reason.

### What the client sees

A request without a token gets a challenge with no error code. RFC 6750 says that when a request has no credentials, the server "SHOULD NOT include an error code":

```text
$ curl -si "$API/v1/work-orders/WO-1"
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="work-orders"
Content-Type: application/problem+json; charset=utf-8
Content-Length: 58
ETag: W/"3a-a7BYnzZ4yxIpf5nYT8Va3g7L4yw"

{
  "type": "about:blank",
  "title": "Unauthorized",
  "status": 401
}
```

An expired token gets `error="invalid_token"`. The description tells a client like the BFF that refreshing will help:

```text
$ curl -si "$API/v1/work-orders/WO-1" \
    -H "Authorization: Bearer $EXPIRED"
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="work-orders", error="invalid_token",
    error_description="The access token expired"
Content-Type: application/problem+json; charset=utf-8
Content-Length: 58
ETag: W/"3a-a7BYnzZ4yxIpf5nYT8Va3g7L4yw"

{
  "type": "about:blank",
  "title": "Unauthorized",
  "status": 401
}
```

RFC 6750 defines three error codes: `invalid_request` with 400 for a malformed request, `invalid_token` with 401, and `insufficient_scope` with 403. The `realm` names the protected area. Clients that understand the challenge use it to decide what to do next; everyone else sees a plain 401.

### The principal: the only thing the API reads

After the checks, `principalOf` turns the claims into a `Principal`: subject, client, roles and scopes. Nothing after the middleware reads the token. Providers differ in small ways: some name the client `azp` instead of `client_id`, and the scopes `scp` instead of `scope`. `principalOf` accepts both spellings, so the rest of the API does not depend on which provider issued the token.

> **Common mistake:** using the user's email address or display name as their identity. Both change: people marry, departments rename their mail domains, and two people can share a name. Store and compare the `sub` claim, which the provider keeps stable. Show the name; never key data on it.

### Keys rotate

Identity providers replace their signing keys from time to time. The new key appears in the JWKS before it signs anything, and the old one stays published for a while afterwards. An API that fetched the keys once at start-up works perfectly until the day the provider signs with the new key. From that moment it refuses every token.

jose's remote key set handles rotation. Checked in its 6.3.1 source, the defaults are: the downloaded keys are reused for up to 10 minutes (`cacheMaxAge`), and a token whose `kid` is not in the cached set triggers a new download, but at most once every 30 seconds (`cooldownDuration`), so a flood of forged tokens with random key IDs cannot make the API flood the provider. A download that takes more than 5 seconds fails (`timeoutDuration`). Microsoft's documentation for Entra ID says that its keys rotate periodically and that "A reasonable frequency to check for updates to the public keys … is every 24 hours".

The test serves a key set from a local server, rotates it, and uses a cooldown of 300 milliseconds so the test stays fast:

```ts
// test/bearer.test.ts (excerpt)
it('finds a new signing key, but not before the refetch cooldown ends', async () => {
  served = [goodJwk];
  const app = api(createRemoteJWKSet(url, { cooldownDuration: 300 }));
  await call(app, `Bearer ${await token()}`).expect(200);              // keys fetched now
  const next = await generateKeyPair('ES256');
  served = [goodJwk, { ...(await exportJWK(next.publicKey)), kid: 'k2', alg: 'ES256' }];
  const rotated = await token({}, {}, next.privateKey, 'k2');
  await call(app, `Bearer ${rotated}`).expect(401);                     // still cooling down
  await new Promise((resolve) => setTimeout(resolve, 350));
  await call(app, `Bearer ${rotated}`).expect(200);                     // fetched again
});
```

> **Production failure:** a team copied the provider's JWKS into a configuration file "to avoid a network call at start-up". Eleven months later, the provider rotated its keys during the night shift. From then on, every token was refused with 401. The BFF treated each 401 as a signal to sign the user out, so every user across three plants was signed out within minutes, and the help desk took calls until the morning, when the on-call engineer found the stale key file. **Fix:** fetch the keys from the `jwks_uri` in the discovery document, cache them, and refetch when an unknown `kid` arrives. A library's remote key set does all three.

### When the keys cannot be fetched: 503, not 401

If the API cannot download the keys, it cannot know whether a token is valid. Answering 401 would be a lie, with serious consequences: the token is probably fine. `cannotCheck` recognises the three ways the download fails in jose: a network error, which surfaces as a plain `TypeError`, a timeout, which is `JWKSTimeout`, and a response with no usable keys, which is a generic `JOSEError`. The API answers 503 with `Retry-After`. Clients retry, and nobody is signed out because of a network problem.

```ts
// test/bearer.test.ts (excerpt)
it('answers 503, not 401, when the keys cannot be fetched', async () => {
  served = [goodJwk];
  status = 500;
  const res = await call(api(createRemoteJWKSet(url)), `Bearer ${await token()}`).expect(503);
  expect(res.headers['retry-after']).toBe('5');
  status = 200;
  const nobody = createRemoteJWKSet(new URL('http://127.0.0.1:9/jwks'));   // nothing listens
  await call(api(nobody), `Bearer ${await token()}`).expect(503);
});
```

> **Production failure:** an API caught every error from its token check and answered 401. A firewall change blocked the servers' outbound access to the identity provider for 40 minutes. Every API call failed with 401, the frontend tried to refresh, the refresh also failed because the provider was unreachable, and the frontend sent everyone to the sign-in page, which could not load either. Users lost unsaved work-order notes. **Fix:** tell "the token is bad" (401) from "I cannot check tokens right now" (503 with `Retry-After`). Alert on the 503s, and test the outage path as this chapter's tests do.

## Signing users in: a backend for frontend — 🔴 P1

The API checks tokens. Where does a browser application get them, and where should it keep them? JavaScript-readable storage is out: the first half showed that any script injected into the page (XSS) can read it. RFC 10017, *OAuth 2.0 for Browser-Based Applications*, published in August 2026 as a Best Current Practice, compares three architectures and presents them "in decreasing order of security":

| Pattern | Where the tokens are | What a script injected into the page can do | RFC 10017 |
|---|---|---|---|
| **Backend for frontend** (BFF) | Only on the BFF's server. The browser holds an HttpOnly session cookie | Call the BFF as the user while the page is open | "strongly recommended for business applications, sensitive applications, and applications that handle personal data" |
| **Token-mediating backend** | A backend obtains the tokens and hands the access token to the browser, which calls APIs directly | Steal the access token and use it elsewhere until it expires | Consider a full BFF first |
| **Browser-only client** | In the browser, which does the whole OAuth flow itself | Steal the tokens, or quietly obtain new ones | "not recommended for business applications" |

With a BFF, as the RFC puts it, "there are simply no tokens to be stolen". XSS is still serious, because an injected script can make requests through the BFF while the user has the page open. But it cannot carry a credential away to use for days from somewhere else. A maintenance application is a business application that handles personal data, so it uses a BFF.

The BFF is an OpenID Connect client: a small server, on the same origin as the SPA, that signs users in, keeps their tokens in a server-side session and forwards the SPA's API calls with the access token added. The whole sign-in looks like this:

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant F as BFF
    participant I as Identity provider
    participant A as Work-order API
    B->>F: GET /bff/login?returnTo=/work-orders/WO-1
    F->>F: new state, nonce and PKCE verifier, kept on the server
    F-->>B: 303 to the provider, and a login cookie (Lax, 10 min)
    B->>I: GET /authorize with client_id, redirect_uri, state, nonce, code_challenge
    I->>B: sign-in page, MFA
    B->>I: credentials
    I-->>B: 302 to /bff/callback with a one-time code and the state
    B->>F: GET /bff/callback, with the login cookie
    F->>I: POST /token with the code, PKCE verifier and client secret
    I-->>F: ID token, access token, refresh token
    F->>F: check state and nonce, start a session
    F-->>B: 303 to /work-orders/WO-1, and a session cookie (Strict)
    B->>F: GET /bff/api/v1/work-orders/WO-1, with the session cookie
    F->>A: the same request, with Authorization Bearer and the access token
    A-->>F: 200
    F-->>B: 200
```

The BFF's settings come from configuration, never from the request:

```ts
// src/bff.ts (excerpt)
export const LOGIN_COOKIE = '__Host-Http-login';
const LOGIN_TTL_MS = 10 * 60_000;
const REFRESH_BEFORE_MS = 60_000;          // refresh a minute before the access token expires
const FORWARDED = ['Accept', 'Content-Type', 'If-Match', 'If-None-Match'];
const RETURNED = ['Content-Type', 'ETag', 'Retry-After'];

interface PendingLogin {
  state: string; nonce: string; verifier: string; returnTo: string; expiresAt: number;
}

/** Lets several BFF instances take turns at refreshing one session (Exercise 6). */
export interface RefreshLock {
  run<T>(key: string, work: () => Promise<T>): Promise<T>;
}

export interface BffOptions {
  oidc: oidc.Configuration;     // from oidc.discovery(issuerUrl, clientId, ...)
  publicOrigin: string;         // e.g. https://maintenance.example.com: configured, not guessed
  scope: string;                // e.g. "openid profile offline_access work-orders"
  apiBase: string;              // the API, no trailing slash: http://work-orders.internal/api
  sessions: Sessions;
  now: () => number;
  refreshLock?: RefreshLock;    // shared by all instances, when there is more than one
}

/** Only a path on this site. "//evil.example", "/\evil.example" and "/<tab>/evil.example"
 *  (browsers drop tabs and line breaks from URLs) would all leave it. */
export function safeReturnTo(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : '/';
}
```

### Starting the sign-in

```ts
// src/bff.ts (excerpt)
// A top-level navigation from the SPA: "Sign in"
app.get('/bff/login', async (req, res) => {
  const login: PendingLogin = {
    state: oidc.randomState(), nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(), returnTo: safeReturnTo(req.query.returnTo),
    expiresAt: o.now() + LOGIN_TTL_MS,
  };
  const id = randomBytes(32).toString('base64url');
  pending.set(id, login);
  res.cookie(LOGIN_COOKIE, id, { ...loginCookie, maxAge: LOGIN_TTL_MS });
  const url = oidc.buildAuthorizationUrl(o.oidc, {
    redirect_uri: redirectUri, scope: o.scope, state: login.state, nonce: login.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(login.verifier),
    code_challenge_method: 'S256',
  });
  res.redirect(303, url.href);
});
```

Each value in the redirect protects one step:

- **`state`** ties the callback to the sign-in this browser started. An attacker cannot make a victim's browser complete a sign-in the attacker started, because the attacker's callback would carry a state the victim's pending sign-in does not have.
- **`nonce`** ties the ID token to this sign-in. The provider copies it into the ID token, and OpenID Connect Core says "Clients MUST verify that the nonce Claim Value is equal" to the value sent. openid-client checks it when given `expectedNonce`.
- **PKCE** (Proof Key for Code Exchange) ties the authorization code to the client that asked for it. The BFF sends a hash of a random verifier now and the verifier itself when it exchanges the code, so a stolen code is useless to anyone else. RFC 9700 makes PKCE mandatory for public clients and recommends it for confidential ones like this BFF. Of the challenge methods that do not expose the verifier, it says: "Currently, S256 is the only such method."
- **`redirect_uri`** must match a registered URI exactly. RFC 9700 says providers "MUST utilize exact string matching except for port numbers in localhost redirection URIs of native apps". The BFF builds it from `publicOrigin`, which is configured, never from the `Host` header of the request.

The pending sign-in stays on the server. The browser receives only a random ID in a short-lived cookie:

```text
$ curl -s -D - -o /dev/null "$BFF/bff/login?returnTo=/work-orders/WO-1"
HTTP/1.1 303 See Other
Set-Cookie: __Host-Http-login=sG8XYdoa0YNdFpSVDN5N7lLNtA4S-s2kKYKBa51j9kI; Max-Age=600; Path=/;
    Expires=Sat, 19 Dec 2026 19:11:07 GMT; HttpOnly; Secure; SameSite=Lax
Location: http://127.0.0.1:5001/authorize
    ?redirect_uri=http%3A%2F%2F127.0.0.1%3A5003%2Fbff%2Fcallback
    &scope=openid+profile+offline_access+work-orders
    &state=daFg5JKPUGG1LNZfOtN6rvFxxZB1mhMd-ITDB0gIqqk
    &nonce=hq_UZH4hK667m1kWDiJfFlohB7s8i0vxaBC0d3JXVyI
    &code_challenge=5QeXtQ1JVK1pUpj4ddi86CipI1y6LSNWu0DwzcfXe3A
    &code_challenge_method=S256
    &client_id=maintenance-ui
    &response_type=code
Vary: Accept
Content-Type: text/plain; charset=utf-8
Content-Length: 395
```

The `Location` header is the authorization request. `offline_access` in the scope asks for a refresh token. The response body, a line of text saying "Redirecting", was discarded by `-o /dev/null`.

### Finishing it: the callback

```ts
// src/bff.ts (excerpt)
// The identity provider sends the browser back here with a one-time code
app.get('/bff/callback', async (req, res) => {
  const id = readCookie(req, LOGIN_COOKIE);
  const login = id === undefined ? undefined : pending.get(id);
  if (id !== undefined) pending.delete(id);                // a pending login is used once
  res.clearCookie(LOGIN_COOKIE, loginCookie);
  if (login === undefined || login.expiresAt < o.now()) {
    problem(res, 400, 'login-expired', 'The sign-in has expired', 'Start the sign-in again');
    return;
  }
  let tokens;
  try {
    tokens = await oidc.authorizationCodeGrant(o.oidc,
      new URL(req.originalUrl, o.publicOrigin), {      // the public URL, as the IdP saw it
        pkceCodeVerifier: login.verifier, expectedState: login.state,
        expectedNonce: login.nonce, idTokenExpected: true,
      });
  } catch (err) {
    console.warn('sign-in failed:', err);
    problem(res, 400, 'login-failed', 'The sign-in could not be completed',
      'Start the sign-in again');
    return;
  }
  const claims = tokens.claims()!;
  await o.sessions.start(req, res, {
    userId: claims.sub, name: String(claims.name ?? claims.sub),
    accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
    accessTokenExpiresAt: o.now() + (tokens.expires_in ?? 300) * 1000,
  });
  res.redirect(303, login.returnTo);
});
```

The pending sign-in is deleted before anything else happens, so a callback cannot be replayed. `authorizationCodeGrant` checks the state, exchanges the code with the PKCE verifier and the client's secret, verifies the ID token and checks its nonce. openid-client takes the `redirect_uri` for the exchange from the URL it is given, which is why the BFF passes the *public* URL of the callback. Then the BFF starts a session and sends the browser where it wanted to go.

The transcript continues the sign-in above, after the user signed in at the provider:

```text
# After sign-in, the provider sends the browser back to this address (CALLBACK):
#   http://127.0.0.1:5003/bff/callback?code=gTlUi56qjIVMJ3SlbReA_gFg51c8dT28M9Txcpz_H3s
#     &state=daFg5JKPUGG1LNZfOtN6rvFxxZB1mhMd-ITDB0gIqqk

$ curl -s -D - -o /dev/null "$CALLBACK" \
    -H 'Cookie: __Host-Http-login=sG8XYdoa0YNdFpSVDN5N7lLNtA4S-s2kKYKBa51j9kI'
HTTP/1.1 303 See Other
Set-Cookie: __Host-Http-login=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure;
    SameSite=Lax
Set-Cookie: __Host-Http-session=F2uu2Kqf_2pMWlEM4yhr-Dmr5FSzfc_cL3iPOnK_izs; Max-Age=28800;
    Path=/; Expires=Sun, 20 Dec 2026 03:01:07 GMT; HttpOnly; Secure; SameSite=Strict
Location: /work-orders/WO-1
Vary: Accept
Content-Type: text/plain; charset=utf-8
Content-Length: 43
```

The login cookie is deleted; the session cookie arrives. The session cookie's name and attributes are explained in the next section.

> **Production failure:** a security review asked for `SameSite=Strict` on every cookie, and the login cookie was changed with the rest. Afterwards, every sign-in in every browser ended with "The sign-in has expired", while all automated tests still passed. The callback is a navigation that comes from the identity provider's site, so it is cross-site, and browsers do not send `Strict` cookies with cross-site requests. The tests set the `Cookie` header themselves, as curl does above, so they could not notice. **Fix:** the login cookie is `Lax`: browsers send `Lax` cookies with top-level `GET` navigations from other sites, which is exactly what a callback is. It costs nothing, because the cookie only points at a single-use record that expires in ten minutes. The session cookie stays `Strict`. Make sure the first page after sign-in does not need the session cookie to render: here it is the SPA's static HTML, and the SPA's own calls to the BFF come from the BFF's origin. Test sign-in in real browsers before every release that changes cookies.

### Where the user goes afterwards

`returnTo` comes from the query string, so an attacker controls it. A BFF that redirects to any value is an **open redirect**: a phishing mail could link to the real sign-in page, and after the real sign-in the user would land on the attacker's look-alike site. `safeReturnTo` accepts only a path on the same site:

```ts
// test/bff.test.ts (excerpt)
describe('the return address after sign-in', () => {
  it.each([
    ['/work-orders/WO-1?tab=parts', '/work-orders/WO-1?tab=parts'],
    ['//evil.example/x', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example', '/'],
    ['/\t/evil.example', '/'],                  // browsers drop the tab: "//evil.example"
    [undefined, '/'],
    [['/a', '/b'], '/'],                         // ?returnTo=/a&returnTo=/b
  ])('%j becomes %j', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });
});
```

`//evil.example` is a URL on another host with the scheme left out, and browsers treat `/\evil.example` the same way. A tab or line break inside a URL is dropped by browsers, which turns the fifth case into the second. Rather than listing what is dangerous, the rule lists what is allowed: a slash, then no second slash or backslash, and no whitespace or backslashes anywhere.

### Calling the API through the BFF

Every call from the SPA goes to `/bff/api/...`. The BFF loads the session, makes sure the access token has more than a minute left, and forwards the request:

```ts
// src/bff.ts (excerpt)
// Everything under /bff/api goes to the API, with the user's access token added here
app.use('/bff/api', guard, express.raw({ type: () => true, limit: '100kb' }),
  async (req, res) => {
    // To the URL parser "%2e%2e" is "..": /bff/api/%2e%2e/admin would reach /admin
    const target = new URL(o.apiBase + req.url);
    if (target.origin !== apiRoot.origin
        || !target.pathname.startsWith(`${apiRoot.pathname}/`)) {
      return problem(res, 400, 'bad-path', 'This address is not part of the API');
    }
    const session = await freshSession(req, res);
    if (session === undefined) return signedOut(res);
    const headers = new Headers({ authorization: `Bearer ${session.accessToken}` });
    for (const name of FORWARDED) {
      const value = req.get(name);
      if (value !== undefined) headers.set(name, value);
    }
    const body = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;
    const upstream = await fetch(target, {
      method: req.method, headers, body, redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    res.status(upstream.status);
    for (const name of RETURNED) {
      const value = upstream.headers.get(name);
      if (value !== null) res.set(name, value);
    }
    res.send(Buffer.from(await upstream.arrayBuffer()));
  });
```

Three details matter:

- **Allowlists in both directions.** Only four request headers go to the API, and only three response headers come back. The browser's `Cookie` header never reaches the API, and nothing from the API can set a cookie on the BFF's origin.
- **No redirects, and a timeout.** `redirect: 'manual'` stops the BFF from following a redirect to a host it was never meant to call, with the user's token attached. `AbortSignal.timeout` keeps one slow request from holding a connection forever.
- **The path stays under the API.** To the URL parser, `%2e%2e` is the same as `..`. Concatenating `/bff/api/%2e%2e/admin` to the API's base gives `/admin` on the API's host, outside `/api`.

> **Security:** the first version of this proxy had no path check. A test written for this chapter showed that a signed-in user could read `/internal/settings` on the API's host, a page that was never meant to leave the internal network, by sending `/bff/api/%2e%2e/internal/settings` with `curl --path-as-is`. Browsers clean such paths before sending them, so only someone using a different tool could do it, but an employee with curl is exactly that someone. The fix compares the resolved URL with the API's base:

```ts
// test/bff.test.ts (excerpt)
it('refuses a path that would leave the API on its host', async () => {
  const { app } = bff();
  const { session } = await signIn(app, 'planner-ngp');
  // A signed-in user with curl --path-as-is. To the URL parser, "%2e%2e" is ".."
  const res = await request(app).get('/bff/api/%2e%2e/internal/settings')
    .set(fromSpa(session)).expect(400);
  expect(res.body.type).toBe('https://errors.example.com/bad-path');
  expect(res.text).not.toContain('not-for-users');
});
```

A signed-in planner's call, through the BFF:

```text
# Asha, a planner at NGP1, through the BFF
$ curl -si "$BFF/bff/api/v1/work-orders/WO-1" \
    -H 'Cookie: __Host-Http-session=F2uu2Kqf_2pMWlEM4yhr-Dmr5FSzfc_cL3iPOnK_izs' \
    -H 'X-Requested-By: maintenance-ui' -H 'Sec-Fetch-Site: same-origin'
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
ETag: W/"2d-7k/YPFYevcsazIIL+BMqoiCwW7w"
Content-Length: 45

{
  "id": "WO-1",
  "plant": "NGP1",
  "status": "DRAFT"
}
```

### Refreshing tokens, one at a time

Access tokens from the provider live for five minutes in the tests, and often about an hour in production. The BFF refreshes them shortly before they expire:

```ts
// src/bff.ts (excerpt)
const refreshing = new Map<string, Promise<Session | undefined>>();

async function refresh(session: Session, key: string): Promise<Session | undefined> {
  if (session.refreshToken === undefined) return undefined;
  try {
    const t = await oidc.refreshTokenGrant(o.oidc, session.refreshToken);
    const next: Session = {
      ...session, accessToken: t.access_token,
      refreshToken: t.refresh_token ?? session.refreshToken,
      accessTokenExpiresAt: o.now() + (t.expires_in ?? 300) * 1000,
    };
    await o.sessions.replace(key, next);
    return next;
  } catch (err) {
    console.warn('token refresh failed; the user must sign in again:', err);
    return undefined;
  }
}

/** The session with an access token that is not about to expire, or undefined. */
async function freshSession(req: Request, res: Response): Promise<Session | undefined> {
  const session = res.locals.session as Session | undefined;
  if (session === undefined) return undefined;
  if (session.accessTokenExpiresAt - o.now() > REFRESH_BEFORE_MS) return session;
  const key = res.locals.sessionKey as string;
  let pendingRefresh = refreshing.get(key);
  if (pendingRefresh === undefined) {      // one refresh, however many requests are waiting
    const work = async () => {
      const latest = await o.sessions.read(key);   // refreshed while we waited for the lock?
      if (latest === undefined) return undefined;
      if (latest.accessTokenExpiresAt - o.now() > REFRESH_BEFORE_MS) return latest;
      return refresh(latest, key);
    };
    pendingRefresh = (o.refreshLock?.run(key, work) ?? work())
      .finally(() => refreshing.delete(key));
    refreshing.set(key, pendingRefresh);
  }
  const next = await pendingRefresh;
  if (next === undefined) await o.sessions.end(req, res);
  return next;
}
```

Many requests often arrive together, for example when a dashboard opens and makes six calls at once. If each of them refreshed, the provider would receive the same refresh token six times. With **refresh token rotation**, each refresh returns a new refresh token and invalidates the old one, so the second use of the old token looks exactly like theft. The provider's reuse detection then revokes the whole family of tokens, and the user is signed out. The `refreshing` map makes the waiting requests share one refresh:

```ts
// test/bff.test.ts (excerpt)
it('refreshes the access token once for many requests that arrive together', async () => {
  const { app, advance } = bff();
  const { session } = await signIn(app, 'planner-ngp');
  const before = idp.stats.refreshGrants;
  advance(10);                                          // the five-minute token is now old
  const results = await Promise.all(Array.from({ length: 6 }, () =>
    request(app).get('/bff/api/v1/work-orders/WO-1').set(fromSpa(session))));
  expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
  expect(idp.stats.refreshGrants - before).toBe(1);
});
```

Before refreshing, `work` reads the session from the store again: if it already holds fresh tokens, there is nothing to do. With one instance that never happens, because the map lives in the process. With several BFF instances behind a load balancer, two of them can still refresh the same session at the same moment, and the optional `refreshLock` exists for that case. Exercise 6 shows the failure and the fix.

## Sessions — 🔴 P1

The BFF's session is server-side state. The browser holds only a random ID; everything else, including the user's tokens, stays in the session store:

```ts
// src/session.ts: server-side sessions. The browser holds only a random ID in a cookie.
import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';

export const SESSION_COOKIE = '__Host-Http-session';

export interface Session {
  userId: string;
  name: string;
  accessToken: string;             // the BFF's copies: they never leave the server
  refreshToken?: string;
  accessTokenExpiresAt: number;
  createdAt: number;
  lastSeenAt: number;
}

/** Redis in production (Chapter 23): a hash per session, with the idle timeout as its TTL. */
export interface SessionStore {
  get(key: string): Promise<Session | undefined>;
  set(key: string, session: Session, ttlMs: number): Promise<void>;
  /** Records activity and nothing else (HSET of one field, then PEXPIRE, in Redis). */
  touch(key: string, lastSeenAt: number, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/** For tests and demos. It hands out copies, as a networked store would. */
export class MemoryStore implements SessionStore {
  readonly map = new Map<string, Session>();
  async get(key: string) {
    const s = this.map.get(key);
    return s === undefined ? undefined : { ...s };
  }
  async set(key: string, session: Session) { this.map.set(key, { ...session }); }
  async touch(key: string, lastSeenAt: number) {
    const s = this.map.get(key);
    if (s !== undefined) s.lastSeenAt = lastSeenAt;
  }
  async delete(key: string) { this.map.delete(key); }
}

export interface SessionPolicy { idleMs: number; absoluteMs: number; now: () => number }

/** Thirty idle minutes; at most eight hours, one shift, even while the user is active. */
export const SHIFT = { idleMs: 30 * 60_000, absoluteMs: 8 * 3_600_000 };

/** The store sees only a hash of the ID: a copy of the store cannot be replayed as cookies. */
const keyOf = (id: string) => createHash('sha256').update(id).digest('base64url');

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.get('Cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

export function sessions(store: SessionStore, policy: SessionPolicy) {
  const cookie: CookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };

  /** Sets res.locals.session when the cookie names a live session; expires stale ones. */
  const load: RequestHandler = async (req, res, next) => {
    const id = readCookie(req, SESSION_COOKIE);
    const session = id === undefined ? undefined : await store.get(keyOf(id));
    if (id !== undefined && session !== undefined) {
      const now = policy.now();
      const idle = now - session.lastSeenAt > policy.idleMs;
      const tooOld = now - session.createdAt > policy.absoluteMs;
      if (idle || tooOld) {
        await store.delete(keyOf(id));
        res.clearCookie(SESSION_COOKIE, cookie);
      } else {
        // Only the time: rewriting the whole session here could undo a token refresh that
        // another request saved after this one read the session
        await store.touch(keyOf(id), now, policy.idleMs);
        res.locals.session = { ...session, lastSeenAt: now };
        res.locals.sessionKey = keyOf(id);
      }
    }
    next();
  };

  /** After a successful sign-in. Always a new ID: an ID planted earlier is worthless. */
  async function start(req: Request, res: Response,
                       data: Omit<Session, 'createdAt' | 'lastSeenAt'>): Promise<void> {
    const old = readCookie(req, SESSION_COOKIE);
    if (old !== undefined) await store.delete(keyOf(old));
    const id = randomBytes(32).toString('base64url');        // 256 random bits
    const now = policy.now();
    await store.set(keyOf(id), { ...data, createdAt: now, lastSeenAt: now }, policy.idleMs);
    res.cookie(SESSION_COOKIE, id, { ...cookie, maxAge: policy.absoluteMs });
  }

  /** Stores new data under the current session, for example after a token refresh. */
  async function replace(key: string, session: Session): Promise<void> {
    await store.set(key, session, policy.idleMs);
  }

  /** The session as stored now: another instance may have changed it since `load`. */
  const read = (key: string): Promise<Session | undefined> => store.get(key);

  async function end(req: Request, res: Response): Promise<void> {
    const id = readCookie(req, SESSION_COOKIE);
    if (id !== undefined) await store.delete(keyOf(id));
    res.clearCookie(SESSION_COOKIE, cookie);
  }

  return { load, start, replace, read, end };
}

export type Sessions = ReturnType<typeof sessions>;
```

**The ID.** 32 bytes from the operating system's cryptographic random generator, which is 256 bits. OWASP's Session Management Cheat Sheet asks for at least 64 bits of entropy. Never build session IDs from user IDs, timestamps or `Math.random()`.

**The store sees only a hash of the ID.** A copy of the session store, from a backup, a debugging dump or a misconfigured Redis, then contains no usable session IDs, because nobody can turn a hash back into the cookie value.

**The cookie.** Each attribute follows RFC 10017's list for BFF cookies:

| Attribute | RFC 10017 | Effect |
|---|---|---|
| `Secure` | MUST | Sent only over HTTPS |
| `HttpOnly` | MUST | Scripts cannot read it, so XSS cannot steal it |
| `SameSite=Strict` | SHOULD | Not sent with requests that other sites start |
| `Path=/` and no `Domain` | SHOULD, SHOULD NOT | Sent only to this exact host, not to sibling subdomains |
| Name prefix `__Host-Http-` | SHOULD | Browsers that know the prefix reject the cookie unless it has the attributes above, including `HttpOnly` |

MDN documents the older `__Host-` prefix: such a cookie must be `Secure`, must have no `Domain` and must have `Path=/`. A browser that does not know the newer `__Host-Http-` prefix still sees a name that starts with `__Host-` and applies those rules.

The demo runs over plain HTTP on 127.0.0.1 so that curl can show the traffic; curl does not enforce cookie rules. In production the BFF is served only over HTTPS, which `Secure` and the prefix require anyway.

```ts
// test/session.test.ts (excerpt)
it('sets a cookie that scripts cannot read and other sites cannot send', async () => {
  const { app } = setup();
  const res = await request(app).post('/login').expect(204);
  expect(setCookie(res)).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; `
    + 'Max-Age=28800; Path=/; Expires=[^;]+; HttpOnly; Secure; SameSite=Strict$'));
});
```

**Timeouts.** OWASP gives common values: an idle timeout of 2 to 5 minutes for high-value applications and 15 to 30 minutes for low-risk ones, and an absolute timeout of 4 to 8 hours. The BFF uses 30 idle minutes and 8 hours, one shift. When a session ends, the browser is told to delete the cookie.

> **Trade-off:** a technician may not touch the tablet for an hour while working on a pump, so a short idle timeout means signing in again often. With single sign-on that is usually cheap: while the identity provider's own session is alive, "signing in" is a redirect and back, with no password prompt. How long the provider's session lasts, and when it asks for MFA again, is a policy the security team sets, not the application. Agree the application's timeouts with them, and write the decision down.

**A new ID at every sign-in.** `start` always creates a new ID and deletes the session the browser had before. This defeats **session fixation**, where an attacker plants a known session ID in the victim's browser and waits for the victim to sign in with it. OWASP's rule is to renew the session ID whenever privileges change, and signing in is the biggest change.

**Recording activity without losing updates.** On every request, `load` updates `lastSeenAt`. An earlier version did that by writing the whole session back. With a networked store, a request can read the session, a token refresh can save new tokens, and then the first request can write the old tokens back over them. The next refresh then uses a refresh token that was already used, the provider sees reuse, and the user is signed out, at random, a few times a day. `touch` updates one field, which in Redis is one `HSET` of one hash field and a `PEXPIRE`. The test holds a request between its read and its write to recreate the race:

```ts
// test/session.test.ts (excerpt)
it('does not undo a token refresh that happened while a request was loading', async () => {
  const inner = new MemoryStore();
  let reached!: () => void;
  let release!: () => void;
  const atGate = new Promise<void>((r) => { reached = r; });
  const gate = new Promise<void>((r) => { release = r; });
  let slow = false;
  const store: SessionStore = {             // a request reads now and writes a moment later
    get: async (key) => {
      const snapshot = await inner.get(key);
      if (slow) { reached(); await gate; }
      return snapshot;
    },
    set: (key, s) => inner.set(key, s),
    touch: (key, at) => inner.touch(key, at),
    delete: (key) => inner.delete(key),
  };
  const s = sessions(store, { ...SHIFT, now: Date.now });
  const app = express();
  app.use(s.load);
  app.post('/login', async (req, res) => {
    await s.start(req, res, { userId: 'u-1001', name: 'Asha Rao', accessToken: 'at-1',
      refreshToken: 'rt-1', accessTokenExpiresAt: Date.now() + 300_000 });
    res.sendStatus(204);
  });
  app.get('/me', (req, res) => { res.sendStatus(res.locals.session ? 200 : 401); });
  const id = cookie(await request(app).post('/login'));
  const [key] = [...inner.map.keys()];

  slow = true;
  const loading = request(app).get('/me').set('Cookie', id).then((r) => r.status);
  await atGate;                                       // it has read the old tokens...
  const old = (await inner.get(key!))!;
  await s.replace(key!, { ...old, accessToken: 'at-2', refreshToken: 'rt-2' });  // refresh
  release();                                          // ...and now it carries on
  expect(await loading).toBe(200);
  expect(inner.map.get(key!)?.refreshToken).toBe('rt-2');
});
```

Against the version that wrote the whole session, the test fails with `expected 'rt-1' to be 'rt-2'`.

**Signing out is instant.** Deleting the session from the store ends it on the next request, in every tab, which is the main advantage over self-contained tokens. The section on revocation covers the provider's side.

> **In the enterprise:** with more than one BFF instance, the store must be shared, and Chapter 23 showed Redis as a session store: no eviction, persistence on, and a TTL equal to the idle timeout. Keep the access and refresh tokens in it encrypted if the store is shared with other applications or backed up outside your control. RFC 10017 also asks that tokens stored in client-side cookies, instead of a server-side store, be encrypted.

## Cross-site request forgery — 🔴 P1

The BFF authenticates with a cookie, and browsers attach cookies to requests that other sites start. The first half described the attack. RFC 10017 is direct about it: "The BFF MUST implement a proper CSRF defense". `SameSite=Strict` already stops other sites' requests from carrying the session cookie, but it is defence in depth, not the defence. OWASP's CSRF Prevention Cheat Sheet notes that "Chromium-based browsers treat cookies without a SameSite attribute as Lax, but Firefox and Safari do not", and the attribute does not help at all against a page on a sibling subdomain, which counts as the same site.

The BFF combines two checks:

```ts
// src/csrf.ts: the BFF's defence against cross-site request forgery
import type { Request, RequestHandler } from 'express';
import { problem } from './problem.ts';

export const CSRF_HEADER = 'X-Requested-By';
export const CSRF_VALUE = 'maintenance-ui';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Did the request come from one of our own pages? Missing headers are not evidence. */
function fromOwnPage(req: Request, appOrigin: string): boolean {
  const site = req.get('Sec-Fetch-Site');           // Fetch Metadata, from modern browsers
  if (site !== undefined) return site === 'same-origin';
  return req.get('Origin') === appOrigin;            // the fallback for the others
}

export function csrfGuard(appOrigin: string): RequestHandler {
  return (req, res, next) => {
    // A static header on every request. A form on another site cannot add it, and a script
    // there cannot send it without a CORS preflight, which the BFF never approves.
    const header = req.get(CSRF_HEADER) === CSRF_VALUE;
    if (!header || (!SAFE.has(req.method) && !fromOwnPage(req, appOrigin))) {
      problem(res, 403, 'csrf', 'The request did not come from the application',
        'Reload the page and try again');
      return;
    }
    next();
  };
}
```

**A static header on every request.** RFC 10017 says the BFF "SHOULD require that the browser-based application includes a custom request header", and that it "MUST ensure that every incoming request carries this static header". A form on another site cannot add a header at all. A script on another site can only send a custom header to the BFF if the BFF approves a CORS preflight, and the BFF never approves one.

**Fetch Metadata, with a fallback.** Modern browsers add a `Sec-Fetch-Site` header to every request: `same-origin`, `same-site`, `cross-site`, or `none` for navigations the user started by typing or from a bookmark. OWASP treats it as the primary signal, but makes a fallback to the `Origin` header mandatory for browsers that do not send it. It also warns that missing headers and `Origin: null` "are not evidence of a same-origin request". The guard therefore refuses a state-changing request that has neither header.

> **Discussion:** Go 1.25 added `http.CrossOriginProtection` to its standard library, which uses the same two headers, comparing `Origin` with `Host` when `Sec-Fetch-Site` is missing. It always allows safe methods. Unlike OWASP's rule, it also allows requests that carry neither header. Such requests do not come from a current browser, and CSRF needs a browser, so that reading is defensible too. This BFF serves only its own SPA, so refusing such requests costs nothing, and it follows OWASP.

The cases, as a table of tests:

```ts
// test/csrf.test.ts (excerpt)
const marked = { [CSRF_HEADER]: CSRF_VALUE };
const cases: [string, 'get' | 'post', Record<string, string>, number][] = [
  ['a change from our page, current browser', 'post',
    { ...marked, 'Sec-Fetch-Site': 'same-origin' }, 204],
  ['a change from our page, older browser', 'post', { ...marked, Origin: APP }, 204],
  ['a read from our page', 'get', marked, 204],
  ['a form on another site', 'post',
    { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }, 403],
  ['a page on a sibling subdomain', 'post', { ...marked, 'Sec-Fetch-Site': 'same-site' }, 403],
  ['another origin, older browser', 'post', { ...marked, Origin: 'https://evil.example' }, 403],
  ['an opaque origin', 'post', { ...marked, Origin: 'null' }, 403],
  ['a change with no evidence of its origin', 'post', marked, 403],
  ['a read without the static header', 'get', {}, 403],
];

it.each(cases)('%s', async (_, method, headers, status) => {
  const res = await request(app)[method]('/bff/api/x').set(headers);
  expect(res.status).toBe(status);
});
```

A sibling subdomain is refused even with the static header: another intranet application at `canteen.plant.example` is the same *site* as `maintenance.plant.example`, and if it has an XSS hole, `SameSite` will not stop it. The session cookie of the earlier transcripts, sent without the static header:

```text
# Asha's session cookie, but without the header the application always sends
$ curl -si -X POST "$BFF/bff/api/v1/work-orders/WO-1/transitions" \
    -H 'Cookie: __Host-Http-session=F2uu2Kqf_2pMWlEM4yhr-Dmr5FSzfc_cL3iPOnK_izs' \
    -H 'Content-Type: application/json' -d '{"to": "RELEASED"}'
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json; charset=utf-8
Content-Length: 152
ETag: W/"98-I4WxN8scVyVxHEJulO1V1u6kxP8"

{
  "type": "https://errors.example.com/csrf",
  "title": "The request did not come from the application",
  "status": 403,
  "detail": "Reload the page and try again"
}
```

> **Common mistake:** "we use JSON, so CSRF does not apply". A cross-site form cannot send `Content-Type: application/json`, but a cross-site script can send a JSON body as `text/plain` without a preflight, and a server that parses bodies whatever their `Content-Type` will accept it. Some frameworks also accept form-encoded bodies on the same routes. Check the request's origin; do not rely on what a body looks like.
## Authorization: who may do what, and where — 🔴 P1

Authentication establishes who is calling. Authorization decides, on every request, whether this caller may do this thing to this record. Chapter 25 listed the OWASP API Security Top 10: its first entry, broken object level authorization, is an API that checks *who* you are but not *which records* you may touch. Its fifth, broken function level authorization, is an API that lets a user call an operation their role must not use. A maintenance application has both kinds of rule. Only planners release work orders, and only at their own plants.

### Where roles come from

| Source | How it works | Strengths | Weaknesses |
|---|---|---|---|
| **App roles at the identity provider**, in the token | An administrator assigns `NGP1.Planner` to a person or a group; tokens carry it in the `roles` claim | One place to manage access; leavers lose everything with their account; auditors look in one place | A change takes effect when the next token is issued; the IdP's administrators own the assignments |
| **The application's database** | A `role_assignments` table keyed by the user's `sub` | Fine-grained, can have start and end dates, can be managed by the business, for example a plant's maintenance manager | A second place to clean up when people leave; needs its own audit log and administration screens |
| **Both** | The IdP decides who may use the application at all; the database holds plant-level detail | Common in practice | Two sources to reason about when access looks wrong |

This chapter uses app roles in the token, named `<plant>.<Role>`. In Entra ID, app roles are defined on the API's application registration and assigned to users or groups, and access tokens carry the assigned values in `roles`. Prefer app roles to group membership claims for authorization: group claims list every group, and for people in many groups Entra ID replaces the list with an overage indicator. The claims reference documents it under "Groups overage claim".

### The policy

```ts
// src/policy.ts: who may do what to which work order. Nothing is allowed unless a rule says so.
export type Role = 'viewer' | 'planner' | 'technician' | 'supervisor';
export type Action =
  | 'view' | 'create' | 'edit' | 'release' | 'start' | 'complete' | 'cancel' | 'assign';

export interface Assignment { plant: string; role: Role }
export interface Subject { id: string; assignments: readonly Assignment[] }
export interface Target { plant: string; assignedTo?: string }

export const GRANTS: Readonly<Record<Role, readonly Action[]>> = {
  viewer: ['view'],
  planner: ['view', 'create', 'edit', 'release', 'cancel'],
  technician: ['view', 'start', 'complete'],
  supervisor: ['view', 'release', 'cancel', 'assign'],
};

/** An attribute rule on top of the roles: these need the work order to be assigned to you. */
const OWN_WORK: ReadonlySet<Action> = new Set<Action>(['start', 'complete']);

/** A Map, not an object: "NGP1.constructor" must not find Object.prototype.constructor. */
const ROLE_NAMES = new Map<string, Role>([
  ['Viewer', 'viewer'], ['Planner', 'planner'],
  ['Technician', 'technician'], ['Supervisor', 'supervisor'],
]);

const ANY_PLANT = '*';                 // never a plant code: the pattern below needs [A-Z0-9]

/** App permissions: what a service calling as itself (client credentials) may hold. */
const APP_PERMISSIONS = new Map<string, Assignment>([
  ['WorkOrders.Read.All', { plant: ANY_PLANT, role: 'viewer' }],      // every plant, read only
]);

/** "NGP1.Planner" → planner at NGP1. Anything else is ignored, never guessed. */
export function assignmentsFrom(roles: readonly string[]): Assignment[] {
  return roles.flatMap((name) => {
    const app = APP_PERMISSIONS.get(name);
    if (app !== undefined) return [app];
    const m = /^([A-Z0-9]{4})\.([A-Za-z]+)$/.exec(name);
    const role = m === null ? undefined : ROLE_NAMES.get(m[2]!);
    return m !== null && role !== undefined ? [{ plant: m[1]!, role }] : [];
  });
}

const covers = (a: Assignment, plant: string) => a.plant === plant || a.plant === ANY_PLANT;

/** Anything at this plant visible? If not, the API answers 404, as if nothing were there. */
export const canSee = (who: Subject, plant: string): boolean =>
  who.assignments.some((a) => covers(a, plant));

export function can(who: Subject, action: Action, target: Target): boolean {
  return who.assignments.some((a) => covers(a, target.plant)
    && GRANTS[a.role].includes(action)
    && (!OWN_WORK.has(action) || target.assignedTo === who.id));
}
```

The design follows a few rules worth copying:

- **Deny by default.** An action is allowed only if some assignment grants it. A role nobody listed in `GRANTS` grants nothing.
- **Never guess.** `NGP1.Admin`, `ngp1.planner` and `*.Planner` match no known role and are ignored. `ROLE_NAMES` is a `Map`: had it been an object literal, `NGP1.constructor` would have found `Object.prototype.constructor` and could have crashed the check, or worse.
- **Roles are scoped to a plant.** An assignment is a pair, a plant and a role, and `can` compares the plant of the work order. A planner at `PUN1` has no rights at `NGP1`.
- **Attribute rules sit on top of roles.** A technician may start and complete only the work assigned to them. That is attribute-based access control (ABAC) added to role-based access control (RBAC), and most real systems need some of both.
- **Services get their own permission.** `WorkOrders.Read.All` lets a reporting service read every plant and change nothing. The wildcard plant `*` cannot come from a role name, because plant codes must match `[A-Z0-9]{4}`.

The rules as a table of tests:

```ts
// test/policy.test.ts (excerpt)
const who = (roles: readonly string[], id = 'u-1') =>
  ({ id, assignments: assignmentsFrom(roles) });
const pumpJob = { plant: 'NGP1', assignedTo: 'u-7' };        // assigned to technician u-7

describe('plant roles', () => {
  it.each([
    [['NGP1.Planner'], 'release', true],
    [['NGP1.Planner'], 'complete', false],
    [['NGP1.Technician'], 'release', false],
    [['NGP1.Technician'], 'complete', false],                 // not their job
    [['PUN1.Planner'], 'release', false],                      // right role, wrong plant
    [['NGP1.Viewer'], 'view', true],
    [['NGP1.Viewer', 'PUN1.Supervisor'], 'cancel', false],
  ] as const)('%j may %s: %s', (roles, action, allowed) => {
    expect(can(who(roles), action, pumpJob)).toBe(allowed);
  });
```

### Using it in the API: 404 or 403

```ts
// src/api.ts (excerpt)
/** The work order, if it exists and its plant is visible to the caller; else a 404. */
function visible(id: string, res: Response): WorkOrder | undefined {
  const wo = orders.get(id);
  if (wo !== undefined && canSee(subjectOf(res), wo.plant)) return wo;
  problem(res, 404, 'not-found', 'The resource does not exist', `No work order ${id}`);
  return undefined;
}

app.get('/api/v1/work-orders/:id', (req, res) => {
  const wo = visible(req.params.id, res);
  if (wo !== undefined) res.json(wo);
});

app.post('/api/v1/work-orders/:id/transitions', (req, res) => {
  const wo = visible(req.params.id, res);
  if (wo === undefined) return;
  const action = ACTION_FOR.get(req.body?.to);
  if (action === undefined) {
    problem(res, 400, 'validation', 'The request is not valid', 'Send {"to": "<status>"}');
    return;
  }
  if (!can(subjectOf(res), action, wo)) {
    problem(res, 403, 'forbidden', 'You may not do this',
      `Your roles at ${wo.plant} do not allow this action: ${action}`);
    return;
  }
  wo.status = req.body.to;
  res.json(wo);
});
```

Two answers, deliberately different:

- **A plant you cannot see answers 404**, exactly as if the work order did not exist. Answering 403 would confirm that `WO-9` exists at Pune, and an attacker could enumerate work orders, and plants, one ID at a time.
- **A work order you can see but may not change answers 403**, with a detail that names the action. The user is entitled to know they can see it, and the detail tells them which permission to ask their manager for. It reveals nothing they could not already see.

The technician's session from the sign-in tests, trying to release a work order:

```text
# Imran, a technician at NGP1, tries to release a work order
$ curl -si -X POST "$BFF/bff/api/v1/work-orders/WO-1/transitions" \
    -H 'Cookie: __Host-Http-session=qSB9XPFw8PCBaNtMgp6WYJc2G_4Ekt-LCZlf5kw1dVY' \
    -H 'X-Requested-By: maintenance-ui' -H 'Sec-Fetch-Site: same-origin' \
    -H 'Content-Type: application/json' -d '{"to": "RELEASED"}'
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json; charset=utf-8
ETag: W/"9a-7Rr+pCWKNZdkWEdBKsQE++a06rw"
Content-Length: 154

{
  "type": "https://errors.example.com/forbidden",
  "title": "You may not do this",
  "status": 403,
  "detail": "Your roles at NGP1 do not allow this action: release"
}
```

The status comes from the API. The BFF passed it through, with the API's `Content-Type` and `ETag`.

### Where the checks live

The API's checks are the only ones that count, because they are the only ones an attacker cannot skip. The SPA may hide the Release button from technicians, and should, so that people are not offered actions that will fail. But Chapter 13 made the point about route guards that applies to every frontend check: the code runs on the user's machine, so it is user experience, not security. Row-level security in the database, from Chapter 21, is a useful second line. If a query in the application forgets its plant filter, the database still returns only the plant's rows.

> **Production failure:** a planner moved from Nagpur to Pune, and the administrator removed `NGP1.Planner` from their account at 10:00. At 10:20 they released a Nagpur work order. The API had done nothing wrong: the roles in an access token are a snapshot taken when the token was issued, and this application's tokens lived for an hour. **Fix:** decide how quickly each kind of change must take effect, and design for it. Short access-token lifetimes bound the delay for everything. A change that must be immediate, such as a dismissal, needs more: the identity provider's "revoke sessions" (covered with revocation below), and for the most sensitive operations, a check against current data in the application's database at the time of the operation.

### When the rules outgrow a function

`can()` and its table of tests will carry an application a long way. Some situations need more:

| Tool | What it is | Fits when |
|---|---|---|
| **Open Policy Agent** (OPA) | A general policy engine with its own language, Rego, run as a service or a library | Many services, in several languages, must share the same rules; platform teams also use it for Kubernetes and infrastructure policies |
| **Cedar** | An open-source policy language from AWS, also behind Amazon Verified Permissions | Rules that administrators read and change, with tools to analyse the policies |
| **OpenFGA** | Relationship-based access control, modelled on Google's Zanzibar paper | Permissions follow relationships: teams, hierarchies, sharing, delegation |
| **Casbin** | A library with ACL, RBAC and ABAC models, ported to many languages | A single application wants configurable rules without running another service |

> **When not to use:** adopting a policy engine for four roles and eight actions adds a language, a deployment and a new way to fail, and gives nothing back. Start with a function and a table of tests. Move when several services must share rules, when non-developers must change them, or when relationships dominate the rules.

## Passwords, when you must store them — 🟡 P2

With an identity provider, the application stores no passwords at all, and that is the goal. Exceptions remain. A portal for suppliers or contractors may serve people who are not in the company's directory, although guest accounts in the company's identity provider, or a separate identity service for external users, are usually better. A system that must work when the identity provider cannot be reached may keep a local emergency account. If you must store passwords, the first half's rules apply: a slow, salted, memory-hard hash, compared in constant time. This is the current version of them.

```ts
// src/passwords.ts: password hashing with Argon2id, built into Node.js since version 24.7
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

export interface Argon2Params { memory: number; passes: number; parallelism: number }

/** OWASP's minimum for Argon2id: 19 MiB of memory (in KiB here), 2 passes, 1 lane. */
export const PARAMS: Argon2Params = { memory: 19_456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;
const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');     // PHC: no padding

const derive = (password: string, salt: Buffer, p: Argon2Params, length: number) =>
  argon2Async('argon2id', {
    message: password, nonce: salt, parallelism: p.parallelism, tagLength: length,
    memory: p.memory, passes: p.passes,
  });

/** "$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>": the PHC format other libraries read. */
export async function hashPassword(password: string, p = PARAMS): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, p, HASH_BYTES);
  const settings = `m=${p.memory},t=${p.passes},p=${p.parallelism}`;
  return `$argon2id$v=19$${settings}$${b64(salt)}$${b64(hash)}`;
}

function parse(stored: string) {
  const m = PHC.exec(stored);
  if (m === null) return undefined;
  return {
    params: { memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]) },
    salt: Buffer.from(m[4]!, 'base64'),
    hash: Buffer.from(m[5]!, 'base64'),
  };
}

/** Hashes the attempt with the stored salt and settings, and compares in constant time. */
export async function verifyPassword(stored: string, attempt: string): Promise<boolean> {
  const s = parse(stored);
  if (s === undefined) return false;
  const again = await derive(attempt, s.salt, s.params, s.hash.length);
  return timingSafeEqual(again, s.hash);
}

/** Stored with other settings than today's? Then rehash at the next successful sign-in. */
export function needsRehash(stored: string, p = PARAMS): boolean {
  const s = parse(stored)?.params;
  return s === undefined
    || s.memory !== p.memory || s.passes !== p.passes || s.parallelism !== p.parallelism;
}
```

**The algorithm and its settings.** OWASP's Password Storage Cheat Sheet lists Argon2id first, with a minimum of 19 MiB of memory, 2 iterations and 1 degree of parallelism. It also lists equivalent settings that trade memory for time: 46 MiB with 1 iteration, 12 MiB with 3, 9 MiB with 4 and 7 MiB with 5. Its other options are scrypt with N=2^17, r=8, p=1; bcrypt with a work factor of at least 10; and PBKDF2-HMAC-SHA256 with 600,000 iterations where FIPS-140 compliance requires PBKDF2. bcrypt reads only the first 72 bytes of a password, so a long passphrase is silently truncated. Node.js has Argon2 in its `crypto` module from version 24.7, so no native add-on is needed.

**The stored format.** `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` is the PHC string format. It names the algorithm and its settings, so other libraries read it. The test proves that in both directions with `@node-rs/argon2`, a widely used library, which matters when another service or a later rewrite in another language must verify the same hashes.

**Upgrading.** When the settings change, old hashes still verify, because each records its own settings, and `needsRehash` reports them. The password is available only at sign-in, so that is when the new hash is computed and saved. Exercise 5 builds it.

**A pepper.** OWASP describes a pepper, a secret added to every password and kept outside the database, as defence in depth: a stolen database alone is then not enough to test guesses. Node's Argon2 takes it as the `secret` parameter. Keep it in a secrets manager, and plan how to rotate it before you adopt it.

NIST SP 800-63B-4 (2025) sets the rules for the passwords themselves:

| Rule | NIST SP 800-63B-4 |
|---|---|
| Minimum length | 15 characters when the password is the only factor; 8 when it is used with another factor |
| Maximum length | Permit at least 64 characters |
| Composition | No rules requiring digits, capitals or symbols |
| Expiry | No periodic changes |
| Blocklist | Compare new passwords with "Passwords obtained from previous breach corpuses", "Dictionary words" and "Context-specific words, such as the name of the service, the username, and derivatives thereof" |
| Counting | "Each Unicode code point SHALL be counted as a single character when evaluating password length." |
| Normalization | Apply Unicode normalization form NFC (a SHOULD) |
| Truncation | "SHALL verify the entire submitted password (e.g., not truncate it)." |
| Failed attempts | Rate-limited |

> **Common mistake:** policies such as "at least 8 characters with a digit, a capital and a symbol, changed every 90 days" produce `Welcome@2026`, then `Welcome@2027`. NIST forbids both the composition rules and the forced changes because they make passwords more predictable. Length and a blocklist do more.

**Throttling sign-in attempts.** Chapter 16 limited sign-in attempts per IP address and username, and noted that attackers rotate addresses. Count failures per *account* as well, across all addresses, and slow down that account's attempts progressively: a short delay after a few failures, longer after more. Alert when one account, or one password tried against many accounts, fails often. Avoid hard lockouts that anyone can trigger, because an attacker who knows usernames could then lock a whole shift out. Answer every failure with the same message, so the response does not reveal whether the account exists.

## Services that call APIs — 🟡 P2

The nightly reliability report reads every work order at every plant. No user is present, so no user can sign in. The service gets its own identity with the OAuth **client credentials** grant: it authenticates to the provider as itself and receives an access token whose subject is the service.

In Entra ID, the request asks for the API's `.default` scope. Microsoft's documentation says the scope "should be the resource identifier (application ID URI) of the resource you want, suffixed with `.default`", here `api://work-orders/.default`. The permissions the API's owner granted to the service arrive in the `roles` claim: "The client credential flow uses this set of permission in place of user scopes for application tokens." The same documentation warns that "app-only tokens can be issued without a `roles` claim", which is why the policy treats a token without roles as allowed to do nothing. The test of the policy checks exactly that.

How the service proves who it is matters as much as the grant:

| Credential | What can leak | Notes |
|---|---|---|
| Client secret | A string in a configuration file, a log, a repository | Keep it in a secrets manager, rotate it, and never commit it |
| Certificate (`private_key_jwt`) | Nothing is sent: the service signs a short-lived assertion with a private key | The private key can live in a key vault or hardware module |
| Managed or workload identity | Nothing: the platform vouches for the workload | Azure managed identities; workload identity federation for Kubernetes and CI pipelines |
| Certificate-bound tokens (mutual TLS, RFC 8705) | A stolen access token is useless without the client's private key | Needs a public-key infrastructure for the clients |

**API keys** identify a calling program; they do not identify a person, and they are long-lived secrets. They are acceptable for low-risk integrations when the platform offers nothing better. Treat them like passwords: store only a hash, give each caller its own key with the narrowest permissions, rotate them, and never put them in URLs, where they end up in logs.

**Calling another API on the user's behalf.** If the work-order API had to call a stores API as the user, it must not forward the token it received, because that token's audience is the work-order API. The OAuth token exchange (RFC 8693), or Entra ID's on-behalf-of flow, swaps it for a token whose audience is the stores API. Every API keeps checking the audience, and none of them can replay what it receives.

Exercise 2 builds the reliability report's side: a token that is fetched once, shared by concurrent calls and renewed before it expires.
## Signing out and taking access away — 🟡 P2

Signing out happens at four layers, and each needs its own step:

| Layer | What ends it | How fast |
|---|---|---|
| The BFF's session | Deleting it from the store and clearing the cookie | At once, in every tab |
| The identity provider's session | The browser visits the provider's end-session endpoint | At once. Without this step, the next "Sign in" succeeds without a password |
| The refresh token | The BFF deleting its copy; the provider's revocation endpoint (RFC 7009), if it offers one; an administrator revoking the user's sessions | At once, for the BFF's copy |
| Access tokens already issued | Nothing: they stay valid until `exp` | Up to the token's lifetime, so keep it short |

```ts
// src/bff.ts (excerpt)
app.post('/bff/logout', guard, async (req, res) => {
  await o.sessions.end(req, res);
  // The SPA navigates here to end the identity provider's session as well
  const endSession = oidc.buildEndSessionUrl(o.oidc, {
    post_logout_redirect_uri: `${o.publicOrigin}/`,
  });
  res.json({ endSessionUrl: endSession.href });
});
```

Sign-out is a `POST` behind the CSRF guard, so another site cannot sign users out. The BFF deletes the session, then returns the provider's end-session URL, and the SPA navigates there. The `post_logout_redirect_uri` must be registered with the provider, like the redirect URI.

> **In the enterprise:** a PC on the shop floor is often shared by a whole shift. If the application signs a technician out but the provider's session stays alive, the next person to press "Sign in" is signed in as the previous one, without a password. End the provider's session on sign-out, and for kiosk-style terminals, ask the provider for a fresh sign-in every time with OpenID Connect's `prompt=login`. Discuss the shared-terminal case with the security team early, because it shapes MFA and timeout policies too.

### What the provider revokes

For Entra ID, Microsoft documents which events revoke refresh tokens, and the table holds surprises. Three rows matter to a BFF, which the table counts as a confidential client:

- An administrator's **Revoke sessions**, on the user's page in the admin center, revokes them: "This action revokes all refresh tokens, including tokens issued through non-password authentication."
- A password change by the user leaves refresh tokens held by confidential clients alive.
- So does single sign-out.

The same page says that "Refresh token lifetime isn't configurable", and lists 90 days for the refresh tokens that confidential clients receive for the organisation's own users. Two consequences follow. First, the BFF's own sign-out must delete its copy of the tokens, because signing out at the provider will not make them useless. This BFF keeps them only in the session, so deleting the session is enough. Second, when someone leaves, disabling the account stops new sign-ins, but stopping the sessions already running needs more. The leaver process should revoke sessions at the provider, and the BFF should be able to delete every session of one user: a set of session keys per subject, such as a Redis set `user-sessions:<sub>`, makes that one operation. How quickly a disabled account's refresh tokens stop working is not stated on that page. Test it with your provider rather than assuming.

**Refresh token rotation with reuse detection.** RFC 9700 says that "Refresh tokens for public clients MUST be sender-constrained or use refresh token rotation". The BFF is a confidential client, so a stolen refresh token is useless without the client's secret as well. Rotation adds a second layer for the case where both leak, for example from a copied configuration and a session store backup. The fake provider implements it, and the test plays the thief:

```ts
// test/bff.test.ts (excerpt)
it('signs the user out when a stolen copy of the refresh token was used', async () => {
  const { app, store, advance } = bff();
  const { session } = await signIn(app, 'planner-ngp');
  const stolen = [...store.map.values()][0]!.refreshToken!;
  const attacker = await oidc.refreshTokenGrant(config, stolen);   // the thief goes first
  advance(10);                                        // later, the BFF refreshes with it too
  const res = await request(app).get('/bff/api/v1/work-orders/WO-1').set(fromSpa(session))
    .expect(401);
  expect(res.body.type).toBe('https://errors.example.com/signed-out');
  await expect(oidc.refreshTokenGrant(config, attacker.refresh_token!)).rejects.toThrow();
});
```

The thief used the stolen token first, and received new tokens. When the BFF later used the same token, the provider saw a used token come back. It cannot tell the thief from the user, so it revoked the whole family: the BFF's refresh failed, the user was signed out, and the thief's new refresh token stopped working too.

## Debugging authentication — 🔴 P1

Start from the status code and the response, then go to the log that knows more:

```mermaid
flowchart LR
  S["A request fails"] --> C{"Status?"}
  C -->|401| W{"Challenge has<br/>an error code?"}
  W -->|"no"| N["No bearer token arrived:<br/>a proxy or the BFF<br/>dropped the header"]
  W -->|"invalid_token"| L["API log: which check failed,<br/>the token's iss and aud"]
  C -->|403| T{"Problem type?"}
  T -->|"csrf"| X["Static header,<br/>Sec-Fetch-Site, Origin"]
  T -->|"forbidden"| R["Decode the token:<br/>which roles, at which plant?"]
  C -->|404| V["Record at a plant the user<br/>cannot see, or really missing"]
  C -->|503| K["The API cannot fetch keys:<br/>network, proxy, DNS"]
  C -->|"400 at /bff/callback"| B["Login cookie, state,<br/>redirect URI"]
```

**Read what the token says.** A JWT is base64url text, readable without the key. This script shows the header and the claims, with the times converted. It checks nothing:

```text
$ node scripts/decode.ts "$TOKEN"

header: {
  "alg": "ES256",
  "kid": "key-1",
  "typ": "at+jwt"
}
claims: {
  "sub": "u-1001",
  "client_id": "maintenance-ui",
  "aud": "api://work-orders",
  "scope": "openid profile offline_access work-orders",
  "roles": [
    "NGP1.Planner"
  ],
  "jti": "68cef00a-50bd-4bf8-8d1e-07c7a9d7373b",
  "iss": "http://127.0.0.1:5001",
  "iat": 1797706867,
  "exp": 1797707167
}
iat: 2026-12-19T19:01:07.000Z
exp: 2026-12-19T19:06:07.000Z
expires in 300 s
```

Compare the claims with what the API expects: `iss` with the configured issuer, `aud` with the API's identifier, `roles` with the permission that failed, and `exp` with the current time.

> **Security:** never paste a production token into a website that decodes JWTs. A token is a credential until it expires, and you do not know who logs what that website receives. Decode locally, as above, or use the API's log line, which records the claims that matter without the token.

The API logs the check that failed. For a token issued for a different audience, the test earlier in the chapter pinned the line down:

```text
token rejected: ERR_JWT_CLAIM_VALIDATION_FAILED aud
    {"iss":"https://login.example.com/plants","aud":"6e1f0c55-0000-4000-8000-000000000001"}
```

Common symptoms and where they usually come from:

| Symptom | Usual cause | Check |
|---|---|---|
| 401 `invalid_token` for everyone, right after a deployment | The new configuration has the wrong issuer or audience | The log line: which claim, and the token's `iss` and `aud` |
| 401 for everyone at once, with no deployment | The provider rotated its keys and the API did not refetch | Is the token's `kid` in the key set the API uses? |
| 401 for some requests only, all from one server | That server's clock is wrong, so `exp` or `nbf` fails | Compare the server's time with NTP |
| 403 for a user who "has the role" | The role was assigned after the token was issued; or the plant code differs; or the role was given to a group the token does not include | Decode the token; sign out and in again |
| Sign-in returns to the provider again and again | The session cookie was not stored, for example `Secure` over plain HTTP | Developer tools: the `Set-Cookie` response header and the stored cookies |
| "The sign-in has expired" on every callback | The login cookie did not come back: `SameSite=Strict`, or a different host name at login and at callback | The host in the address bar at both steps |
| The provider reports a redirect URI mismatch | Scheme, host, port, path or a trailing slash differs from the registration | Exercise 3 |
| 503 `auth-unavailable` | The API cannot reach the key endpoint | `curl` the `jwks_uri` from the API's host, through the same proxy |

> **Tip:** when sign-in breaks in a browser, record it: open the developer tools, tick "Preserve log" in the Network panel, and repeat the sign-in. The chain of redirects, each `Set-Cookie`, and the cookies each request carried are all there, and they usually show which step broke.

## Common mistakes and a review checklist — 🔴 P1

| Mistake | What happens | Instead |
|---|---|---|
| Verifying only the signature | Tokens for other APIs, ID tokens and expired tokens are accepted | Check `iss`, `aud`, `exp`, `nbf`, `typ` and an algorithm allowlist |
| Decoding a token "just to read the roles" | Anyone can write a token with any roles | Read claims only after verification succeeds |
| Signing keys copied into configuration | Every token is refused after the provider rotates keys | Fetch from `jwks_uri`, cache, refetch on an unknown `kid` |
| 401 when the keys cannot be fetched | Users are signed out by a network problem | 503 with `Retry-After` |
| Tokens in `localStorage` | Any XSS steals them | A BFF and an HttpOnly session cookie |
| `redirect_uri` built from the request | Sign-in fails behind proxies; spoofed headers redirect codes | A configured public origin |
| `SameSite=Strict` on the login cookie | Every callback fails in real browsers | `Lax` for the single-use login cookie, `Strict` for the session |
| An unchecked `returnTo` | Phishing through your own sign-in page | Only paths on the same site |
| A proxy that concatenates paths | `%2e%2e` reaches other paths on the API's host | Resolve the URL and compare it with the base |
| Parallel refreshes | Reuse detection signs users out | One refresh per session: in each instance, and across instances |
| Rewriting the whole session on every request | A token refresh is undone, and users are signed out at random | Update only the activity time |
| The same session ID before and after sign-in | Session fixation | A new ID at every sign-in |
| Roles checked, plants not | A planner at one plant releases work at another | Assignments scoped to plants; 404 for plants the user cannot see |
| Composition rules and forced password changes | Predictable passwords | Length, a blocklist, no expiry |
| Tokens or `Authorization` headers in logs | Anyone who reads logs can act as the user | Log the check that failed, never the token |

Before approving a pull request that touches sign-in, tokens or permissions, check:

- every API route sits behind the token check, and a test proves that a request without a token gets 401;
- the token check names the issuer, the audience, the algorithms and, if the provider sets it, `typ`;
- keys come from the provider's key set with caching and refetching, and a failure to fetch them answers 503;
- every handler that reads or changes a record checks the plant, and a test proves that another plant's record answers 404;
- every operation needs a permission that some role grants, and a table of tests covers who may and who may not;
- no token or session ID is logged, put in a URL, or readable by JavaScript;
- cookies are `HttpOnly`, `Secure`, `SameSite` and `__Host-` prefixed, and the login cookie is `Lax` and single-use;
- every BFF route that changes state requires the static header and a same-origin request;
- redirects after sign-in go only to paths on the same site;
- sessions have an idle and an absolute timeout, and get a new ID at sign-in;
- services use their own identities with the narrowest permissions, and no secret is in the repository.

## Exercises

Exercises 2, 5, 6 and 8 involve code. Their solutions are part of the chapter's project, and their tests pass with the rest.

1. **[Design, Easy]** For each request, give the status code, and the `WWW-Authenticate` error code or the problem `type` where there is one. Explain each in one sentence. (a) A call to the API with `Authorization: Basic cGxhbm5lcjpzZWNyZXQ=`. (b) A call to the API with a genuine token whose audience is `api://payroll`. (c) A planner at `PUN1` reads `WO-1`, which belongs to `NGP1`. (d) A technician at `NGP1` tries to release `WO-1`. (e) A valid token arrives while the API cannot reach the provider's key endpoint. (f) A script on `https://canteen.plant.example` posts a transition to the BFF at `https://maintenance.plant.example`, without the static header; the browser sends the session cookie. (g) The SPA calls the BFF nine hours after the user signed in, although they used the application all day. (h) The reliability report, which holds only `WorkOrders.Read.All`, posts a transition for `WO-9`.

2. **[Build, Medium]** The nightly reliability report reads every work order at every plant, as a service with the app permission `WorkOrders.Read.All`. Write `serviceTokens(config, scope, now)`, which returns a function that gives the current access token. It must ask the provider once, however many calls are waiting; reuse the token until a minute before it expires; and then ask again. Test it against the fake identity provider and the API: twenty parallel reads at two plants succeed with one token request, the token is renewed at the right moment, and an attempt to cancel a work order is refused.

3. **[Debug, Medium]** Sign-in works on every developer's machine. In the test environment, the BFF runs behind the company's load balancer at `https://maintenance-test.example.com`, and the provider shows an error page instead of its sign-in page: the redirect URI in the request does not match any registered for the application. The BFF there is an older version, which builds the redirect URI like this:

```ts
const redirectUri = `${req.protocol}://${req.get('host')}/bff/callback`;
```

The load balancer ends TLS and forwards plain HTTP to the BFF on port 8080. It passes the original `Host` header and adds `X-Forwarded-Proto: https`. Express's `trust proxy` setting is off. (a) Which redirect URI does the provider receive, and why does it refuse it? (b) Give two fixes, and say which you prefer. (c) A colleague suggests registering `http://maintenance-test.example.com/bff/callback` as well, or a wildcard such as `https://*.example.com/*`. What do you answer?

4. **[Debug, Medium]** A new API trusts Entra ID with `issuer` set to `https://login.microsoftonline.com/<tenant-id>/v2.0` and `audience` set to `api://work-orders`, the API's application ID URI, as in a tutorial. The API's registration requests version 2.0 access tokens. Every call fails with 401, and the API logs:

```text
token rejected: ERR_JWT_CLAIM_VALIDATION_FAILED aud
    {"iss":"https://login.microsoftonline.com/<tenant-id>/v2.0","aud":"3f0c1d2e-<…>"}
```

(a) What is in `aud`, and why? (b) What is the fix? (c) Why do some tutorials use the application ID URI as the audience? (d) A colleague proposes removing the audience check, "because the tokens are signed by Microsoft anyway". What do you answer?

5. **[Build, Medium]** A supplier portal keeps its own accounts. Write `problemsWith(password, context)`, which returns the reasons a new password is refused, following NIST SP 800-63B-4: at least 15 characters, counted as code points; at most 128; no composition rules; no password from a blocklist, which is given as an async function; and the username and the service's names ("maintenance", "workorders") do not count towards the minimum. Then write `signInWith(stored, attempt)`, which verifies a password and, when the stored hash uses older settings, returns a new hash to save. Normalize passwords to NFC when they are set and when they are checked, and test that a password typed with a decomposed `ñ` still signs in.

6. **[Debug, Hard]** The BFF ran as one instance for months. After it was scaled to three instances behind a round-robin load balancer, users began to be signed out at random, a few dozen times a day, mostly in the hour after a shift starts. The BFF logs lines like this:

```text
07:02:11.417 bff-2 token refresh failed; the user must sign in again:
    ResponseBodyError: invalid_grant
```

The identity provider's audit log shows "refresh token reuse detected" for the same users, at the same seconds. The single-flight test still passes. Explain what happens, fix it, and test the fix. What would sticky sessions at the load balancer change?

7. **[Design, Hard]** Nagpur's maintenance manager asks for three things. (a) A planner from Nagpur must cover Pune for two weeks while Pune's planner is on leave, and the cover must end by itself. (b) Auditors must be able to see who could release work orders at each plant on any past date. (c) When someone leaves the company or moves to another plant, their access must end the same day. Design where role assignments live, how cover expires, what is recorded, and how the API learns about changes. List the questions you would ask the identity team.

8. **[Review, Medium]** A colleague's pull request adds this middleware to a new service. The happy path works, and their tests pass. List every problem, what it allows, and how this chapter's design avoids it. Find at least eight.

```ts
// src/exercises/reviewMe.ts: Exercise 8. A pull request to review. It compiles, and a valid
// token gets through. Find what is wrong before you read the solution. Do not copy it.
import type { RequestHandler } from 'express';
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload } from 'jose';

const JWKS = createRemoteJWKSet(new URL('https://login.example.com/plants/jwks'));

export const requireUser: RequestHandler = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1] ?? String(req.query.access_token);
  console.log(`auth: ${req.method} ${req.originalUrl} ${req.headers.authorization}`);
  try {
    const { payload } = await jwtVerify(token, JWKS);
    res.locals.user = payload;
    next();
  } catch (err) {
    // Grace period: do not throw people out in the middle of a shift when a token expires
    const claims = decodeJwt(token);
    if (claims.exp !== undefined && claims.exp > Date.now() / 1000 - 8 * 3600) {
      res.locals.user = claims;
      return next();
    }
    res.status(403).json({ error: String(err) });
  }
};

export const requireRole = (role: string): RequestHandler => (req, res, next) => {
  const user = res.locals.user as JWTPayload & { roles?: string[] };
  if (user.roles?.some((r) => r.endsWith(role))) return next();
  res.status(401).json({ error: `Missing role ${role}` });
};
```

<!-- SOLUTIONS -->

### Exercise 1 — Status codes and challenges

(a) **401** with `WWW-Authenticate: Bearer realm="work-orders"` and no error code. The request carries no bearer token, and RFC 6750 says that the server then "SHOULD NOT include an error code". The second test in `bearer.test.ts` sends exactly this header.

(b) **401** with `error="invalid_token"` and the generic description. The token is genuine but meant for another API, and the API's log names `aud` as the check that failed.

(c) **404**, type `not-found`. The planner cannot see Nagpur, and a 403 would confirm that `WO-1` exists.

(d) **403**, type `forbidden`, with the detail "Your roles at NGP1 do not allow this action: release". The technician can see the work order, so pretending it does not exist would help nobody.

(e) **503** with `Retry-After: 5`, type `auth-unavailable`. The API cannot tell whether the token is valid, and a 401 would sign the user out because of a network problem.

(f) **403**, type `csrf`. The static header is missing, and `Sec-Fetch-Site: same-site` would fail too, because a sibling subdomain is not the application's origin. Had the script added the header, the browser would first have sent a CORS preflight, which the BFF does not approve, and the request would never have left the browser.

(g) **401**, type `signed-out`, and the response deletes the cookie. Eight hours is the absolute timeout, however active the user was. The SPA sends the user to `/bff/login`; while the provider's session is alive, that is a redirect and back.

(h) **403**, type `forbidden`. The service sees every plant, so the work order exists for it, but its only grant is `view`. An API that checks scopes for each operation would answer the same status, with `error="insufficient_scope"` in the challenge.

### Exercise 2 — A token for a service

```ts
// src/exercises/serviceTokens.ts: Exercise 2. A service that calls the API as itself (client
// credentials) keeps one access token, and asks for a new one shortly before it expires.
import * as oidc from 'openid-client';

const RENEW_BEFORE_MS = 60_000;

export function serviceTokens(config: oidc.Configuration, scope: string, now = Date.now) {
  let current: { token: string; expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;

  return function token(): Promise<string> {
    if (current !== undefined && current.expiresAt - now() > RENEW_BEFORE_MS) {
      return Promise.resolve(current.token);
    }
    pending ??= oidc.clientCredentialsGrant(config, { scope })   // one request, however
      .then((t) => {                                             // many callers are waiting
        current = { token: t.access_token, expiresAt: now() + (t.expires_in ?? 300) * 1000 };
        return t.access_token;
      })
      .finally(() => { pending = undefined; });
    return pending;
  };
}
```

```ts
// test/exercises/serviceTokens.test.ts: Exercise 2. The nightly reliability report reads work
// orders at every plant as a service, and may change none of them.
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRemoteJWKSet } from 'jose';
import * as oidc from 'openid-client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { workOrderApi, type WorkOrder } from '../../src/api.ts';
import { serviceTokens } from '../../src/exercises/serviceTokens.ts';
import { startFakeIdp, type FakeIdp } from '../fakeIdp.ts';

const AUDIENCE = 'api://work-orders';
let idp: FakeIdp;
let api: Server;
let base: string;
let config: oidc.Configuration;

beforeAll(async () => {
  idp = await startFakeIdp({
    audience: AUDIENCE, users: {},
    clients: {
      'reliability-report': {
        secret: 'test-only-secret', redirectUris: [], roles: ['WorkOrders.Read.All'],
      },
    },
  });
  const orders = new Map<string, WorkOrder>([
    ['WO-1', { id: 'WO-1', plant: 'NGP1', status: 'COMPLETED' }],
    ['WO-9', { id: 'WO-9', plant: 'PUN1', status: 'DRAFT' }],
  ]);
  const keys = createRemoteJWKSet(new URL(`${idp.issuer}/jwks`));
  api = workOrderApi({ issuer: idp.issuer, audience: AUDIENCE, keys, typ: 'at+jwt' }, orders)
    .listen(0, '127.0.0.1');
  await once(api, 'listening');
  base = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api/v1/work-orders`;
  config = await oidc.discovery(new URL(idp.issuer), 'reliability-report', undefined,
    oidc.ClientSecretBasic('test-only-secret'), { execute: [oidc.allowInsecureRequests] });
});

afterAll(async () => {
  api.close();
  await idp.close();
});

it('reads every plant with one token, renews it before it expires, and changes nothing',
  async () => {
    let clock = Date.now();
    const token = serviceTokens(config, `${AUDIENCE}/.default`, () => clock);
    const get = async (id: string) => (await fetch(`${base}/${id}`,
      { headers: { Authorization: `Bearer ${await token()}` } })).status;

    const statuses = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      get(i % 2 === 0 ? 'WO-1' : 'WO-9')));
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(idp.stats.serviceGrants).toBe(1);

    clock += 3 * 60_000;                                     // 2 minutes left: keep it
    await get('WO-1');
    expect(idp.stats.serviceGrants).toBe(1);
    clock += 90_000;                                         // 30 seconds left: renew
    await get('WO-1');
    expect(idp.stats.serviceGrants).toBe(2);

    const change = await fetch(`${base}/WO-9/transitions`, {
      method: 'POST', body: JSON.stringify({ to: 'CANCELLED' }),
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    });
    expect(change.status).toBe(403);
  });
```

The structure is the BFF's refresh again: one pending request, shared by everyone who asks while it runs, and a renewal margin, so that no call goes out with a token about to expire. Client credentials have no refresh token; the service simply asks again. Three improvements for production:

- On a 401 from the API, get a new token once and retry, because the provider may have revoked the old one. Never retry more than once, or a misconfiguration becomes a loop.
- Read the client secret from a secrets manager, or better, use a certificate or a managed identity, so that there is no secret to leak.
- Log when a token is fetched and when it expires, never the token itself.

### Exercise 3 — Redirect URI mismatch behind a load balancer

(a) `http://maintenance-test.example.com/bff/callback`. The connection from the load balancer is plain HTTP, and with `trust proxy` off, Express ignores `X-Forwarded-Proto`, so `req.protocol` is `http`. The registered URI starts with `https://`, and RFC 9700 requires providers to compare redirect URIs with exact string matching, so the provider refuses. Had the load balancer rewritten `Host` to the internal address, the host and the port 8080 would differ as well.

(b) The preferred fix is the one this chapter's BFF uses: configure the public origin for each environment, and build every security-relevant URL from configuration. Nothing a client sends can then change it. The alternative is to set `trust proxy` to the exact number of proxies in front of the BFF, as Chapter 16 explained, so that `req.protocol` and `req.hostname` come from the forwarded headers. That works, but it depends on every proxy setting those headers correctly, and a mistake lets clients choose the scheme and host of the redirect. Fix the callback too: openid-client takes the redirect URI for the code exchange from the URL it is given, so the callback must pass the public URL, as `createBff` does. Otherwise the sign-in page appears, and the code exchange then fails with `invalid_grant`.

(c) No to both. An `http://` redirect URI lets the authorization code travel unencrypted; PKCE limits what a thief can do with it, but that is a second line, not a reason to weaken the first. Wildcards are exactly what the exact-matching rule exists to prevent: any page under the pattern could receive codes, including an open redirect or a page whose links leak the URL in the `Referer` header. Register exactly one URI per environment, and keep the list in version control.

### Exercise 4 — Entra ID's version 2.0 audience

(a) A GUID: the API's client ID. Entra ID issues the version of access token that the *API's* registration asks for: `requestedAccessTokenVersion` null or 1 gives version 1.0 tokens, and 2 gives version 2.0. In version 2.0 tokens, the audience "is always the client ID of the API". The issuer ending in `/v2.0` confirms the version, as the `ver` claim does.

(b) Configure the audience as the API's client ID, from its registration. During a migration between versions, jose accepts lists for both settings, for example `audience: [clientId, 'api://work-orders']`. Each value must be exact, so copy issuers from the provider's discovery documents. Remove the extra values when the migration ends.

(c) In version 1.0 tokens, the audience "can be the client ID or the resource URI", depending on how the client asked for the token. Tutorials written for version 1.0 therefore show the application ID URI, and their readers copy it into APIs that receive version 2.0 tokens.

(d) Microsoft's own documentation answers it: "Validating and accepting tokens meant for another resource is an example of the confused deputy problem". Every API in the tenant receives tokens signed with the same keys. Without the audience check, any of those APIs, or anyone holding a token for one of them, can call yours. The signature says who issued a token; the audience says whom it is for.

### Exercise 5 — Password rules and upgrades at sign-in

```ts
// src/exercises/passwordPolicy.ts: Exercise 5. The rules for a new password, after NIST
// SP 800-63B-4, and a sign-in that upgrades hashes stored with older settings.
import { hashPassword, needsRehash, verifyPassword } from '../passwords.ts';

export const MIN_LENGTH = 15;          // the password is the only factor at sign-in
export const MAX_LENGTH = 128;         // NIST: permit at least 64

export interface PasswordContext {
  username: string;
  serviceNames: readonly string[];                   // e.g. ['maintenance', 'workorders']
  blocked: (password: string) => Promise<boolean>;  // breached, common and dictionary words
}

/** Every password goes through this when it is set and when it is checked. */
export const normalized = (password: string) => password.normalize('NFC');

/** Code points, as NIST counts them. "🔧" is one here, but two in String.length. */
const lengthOf = (s: string) => [...s].length;

/** Why a new password is refused; an empty list means it is accepted. */
export async function problemsWith(password: string, c: PasswordContext): Promise<string[]> {
  const pw = normalized(password);
  const problems: string[] = [];
  // The username and the service's name are the first guesses: they count for nothing
  let rest = pw.toLowerCase();
  for (const word of [c.username, ...c.serviceNames]) {
    if (word.length >= 3) rest = rest.split(word.toLowerCase()).join('');
  }
  if (lengthOf(pw) < MIN_LENGTH) {
    problems.push(`Use at least ${MIN_LENGTH} characters`);
  } else if (lengthOf(rest) < MIN_LENGTH) {
    problems.push(`Use at least ${MIN_LENGTH} characters besides your username `
      + 'and the name of this service');
  }
  if (lengthOf(pw) > MAX_LENGTH) problems.push(`Use at most ${MAX_LENGTH} characters`);
  if (await c.blocked(pw)) {
    problems.push('This password is too common, or has appeared in a data breach');
  }
  return problems;                       // and no rules about digits, capitals or symbols
}

export type SignIn = { ok: false } | { ok: true; rehashed?: string };

/** Checks a sign-in. A hash stored with older settings comes back rehashed, to be saved. */
export async function signInWith(stored: string, attempt: string): Promise<SignIn> {
  const pw = normalized(attempt);
  if (!(await verifyPassword(stored, pw))) return { ok: false };
  return needsRehash(stored) ? { ok: true, rehashed: await hashPassword(pw) } : { ok: true };
}
```

```ts
// test/exercises/passwordPolicy.test.ts: Exercise 5. New passwords, and upgrades at sign-in
import { describe, expect, it } from 'vitest';
import {
  normalized, problemsWith, signInWith, type PasswordContext,
} from '../../src/exercises/passwordPolicy.ts';
import { hashPassword } from '../../src/passwords.ts';

const BLOCKED = new Set(['passwordpassword', 'qwertyuiop123456', 'iloveyouiloveyou']);
const context: PasswordContext = {
  username: 'asha.rao', serviceNames: ['maintenance', 'workorders'],
  blocked: async (pw) => BLOCKED.has(pw.toLowerCase()),     // a breach corpus in production
};
const SHORT = 'Use at least 15 characters';

describe('a new password', () => {
  it.each([
    ['gasket torque wrench at dawn', []],
    ['all lower case and no digits', []],                    // no composition rules
    ['Pump#1-Valve!', [SHORT]],
    ['maintenance2026!', [`${SHORT} besides your username and the name of this service`]],
    ['asha.rao.asha.rao.2026', [`${SHORT} besides your username and the name of this service`]],
    ['PasswordPassword', ['This password is too common, or has appeared in a data breach']],
    ['x'.repeat(129), ['Use at most 128 characters']],
  ])('%j: %j', async (password, expected) => {
    expect(await problemsWith(password, context)).toEqual(expected);
  });

  it('counts characters as code points, as NIST does', async () => {
    expect('🔧'.repeat(14).length).toBe(28);                 // UTF-16 code units
    expect(await problemsWith('🔧'.repeat(14), context)).toEqual([SHORT]);
    expect(await problemsWith('🔧'.repeat(15), context)).toEqual([]);
  });
});

describe('signing in', () => {
  it('accepts the password when ñ arrives as n plus a combining tilde', async () => {
    const stored = await hashPassword(normalized('contraseña de la bomba'));
    const typed = 'contraseña de la bomba';
    expect(typed).not.toBe('contraseña de la bomba');
    expect(await signInWith(stored, typed)).toEqual({ ok: true });
  });

  it('upgrades a hash stored with older settings, once, at the next sign-in', async () => {
    const pw = 'gasket torque wrench at dawn';
    const old = await hashPassword(pw, { memory: 9_216, passes: 4, parallelism: 1 });
    const first = await signInWith(old, pw);
    expect(first.ok && first.rehashed).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const again = await signInWith((first as { rehashed: string }).rehashed, pw);
    expect(again).toEqual({ ok: true });
    expect(await signInWith(old, 'gasket torque wrench at dusk')).toEqual({ ok: false });
  });
});
```

Notes on the decisions:

- **Context words count for nothing.** Rather than refusing every password that contains "maintenance", which would refuse good passphrases, the words are removed before the length is measured. `maintenance2026!` has 16 characters, but only five that an attacker would not try first.
- **NFC at both ends.** A password set on one device and typed on another can arrive as different code points for the same letters. Normalizing when the password is set and when it is checked makes them equal. If you add normalization to a system whose existing hashes were made without it, try the attempt as typed when the normalized one fails, and rehash after such a sign-in.
- **The blocklist is a function** because a real one is large. Options are a downloaded corpus of breached passwords, loaded into a database or a Bloom filter, or the Have I Been Pwned "Pwned Passwords" range API, which receives only the first five characters of the password's SHA-1 hash. On a network with restricted internet access, as Chapter 1's hypothesis H5 suggests, the downloaded corpus may be the only option.
- **A maximum** stops a megabyte-long "password" from being hashed. Argon2 handles long inputs without truncating them, as NIST requires, so 128 is generous for people and small for attackers.

### Exercise 6 — Random sign-outs after scaling out

A dashboard opens and makes several calls at once. The round-robin load balancer sends them to different instances. Each instance sees an access token about to expire, and the single-flight map, which lives inside each process, cannot see the other instances. So two instances refresh with the same refresh token within milliseconds. The provider rotates the token for the first, then sees the old token again from the second, which is exactly what theft looks like. It revokes the family, the second instance's refresh fails with `invalid_grant`, and the user is signed out. It clusters after shift start because many users sign in within minutes of each other, so their access tokens expire close together, an hour later, while their dashboards are busy.

The fix makes the instances take turns, and makes the one that waited check whether the work is already done. `createBff` takes a `refreshLock`. Inside it, the refresh reads the session again: if another instance has just refreshed it, there is nothing left to do. This lock lets instances in one process take turns, which is enough to test the idea:

```ts
// src/exercises/refreshLock.ts: Exercise 6. Several BFF instances must take turns at refreshing
// one session's tokens. This lock works between instances in one process, which is enough for
// the tests; production needs one that every instance can see, such as a Redis lease.
import type { RefreshLock } from '../bff.ts';

export function memoryLock(): RefreshLock {
  const tails = new Map<string, Promise<void>>();
  return {
    async run(key, work) {
      const previous = tails.get(key) ?? Promise.resolve();
      const result = previous.then(work);               // after whoever is ahead of us
      const tail = result.then(() => {}, () => {});     // the next one waits only for the end
      tails.set(key, tail);
      try {
        return await result;
      } finally {
        if (tails.get(key) === tail) tails.delete(key);
      }
    },
  };
}
```

The tests run two BFF instances that share a session store. Without a shared lock, the failure appears; with one, a single refresh serves all six calls:

```ts
// test/bff.test.ts (excerpt)
describe('several BFF instances behind a load balancer (Exercise 6)', () => {
  /** Six calls at once, as a dashboard makes them, spread over two instances. */
  async function dashboard(a: Express, b: Express, session: string) {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      request(i % 2 === 0 ? a : b).get('/bff/api/v1/work-orders/WO-1').set(fromSpa(session))));
    return results.map((r) => r.status);
  }

  it('signs the user out when two instances refresh the same session at once', async () => {
    const { instance, advance } = bff();
    const [a, b] = [instance(), instance()];             // each with only its own map
    const { session } = await signIn(a, 'planner-ngp');
    const reuse = idp.stats.reuseDetected;
    advance(10);
    expect(await dashboard(a, b, session)).toContain(401);
    expect(idp.stats.reuseDetected - reuse).toBe(1);
  });

  it('refreshes once when the instances share a lock', async () => {
    const { instance, advance } = bff();
    const lock = memoryLock();
    const [a, b] = [instance(lock), instance(lock)];
    const { session } = await signIn(a, 'planner-ngp');
    const before = idp.stats.refreshGrants;
    advance(10);
    expect(await dashboard(a, b, session)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(idp.stats.refreshGrants - before).toBe(1);
  });
});
```

In production, every instance must see the lock, and Chapter 23's Redis lease fits. A sketch of the adapter, not run in this chapter, using `acquireLease` and `releaseLease` from Chapter 23's tested `src/lease.ts`:

```ts
export function redisRefreshLock(redis: Redis): RefreshLock {
  return {
    async run(key, work) {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        // Longer than the token request's timeout, so a slow refresh keeps its lease
        const lease = await acquireLease(redis, `refresh:${key}`, 15_000);
        if (lease !== null) {
          try {
            return await work();
          } finally {
            await releaseLease(redis, lease);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 100));   // someone is refreshing
      }
      throw new Error('could not take the refresh lease');
    },
  };
}
```

Chapter 23's rule applies: a lease is for efficiency, and correctness must not depend on its timing. Here a duplicate refresh signs a user out rather than corrupting data, so a lease whose TTL comfortably exceeds the token request's timeout is a reasonable design. Rule out the other cause too: a session store that rewrites the whole session on every request can undo a refresh, as the sessions section showed.

**Sticky sessions** make one user's requests usually reach the same instance, so the race becomes rarer, but not impossible. Deployments, scaling and failover move users between instances, and they happen at the busiest moments. Some providers also allow a just-rotated refresh token to be used again for a few seconds. If yours does, it is a useful safety net, but not a design to depend on.

### Exercise 7 — Plant roles over time

**Where assignments live.** Permanent roles belong at the identity provider: one group per plant and role, such as "NGP1 Planners", assigned to the application's app role `NGP1.Planner`. Group membership then follows the company's joiner, mover and leaver process from HR, which the identity team already runs. Temporary cover needs an end date. If the identity platform supports time-limited assignments, use them, and ask the identity team about this first. Otherwise, keep cover in the application's database:

```sql
CREATE TABLE role_assignments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject     text        NOT NULL,                -- the user's sub, never the email
  plant       char(4)     NOT NULL,
  role        text        NOT NULL CHECK (role IN ('viewer', 'planner', 'technician',
                                                   'supervisor')),
  valid_from  timestamptz NOT NULL,
  valid_to    timestamptz NOT NULL,
  granted_by  text        NOT NULL,
  reason      text        NOT NULL,
  CHECK (valid_from < valid_to)
);
```

The API combines the roles in the token with the rows valid now: `valid_from <= now() AND now() < valid_to`. The cover ends because the query stops matching, not because a job runs, so a failed job cannot leave it active.

**What is recorded.** Rows are never deleted. Ending a cover early sets its `valid_to` to the moment it ends, and a trigger writes the old and new values, who changed them and when, to an append-only history table; Chapter 46 covers audit trails in depth. Assignments made at the identity provider leave their own audit log there: arrange for it to be exported and kept as long as the auditors need. The auditors' question, "who could release work orders at PUN1 on 14 March", then has an answer from each source. For this table it is a query; the table and the query were checked on PostgreSQL 19.0:

```sql
SELECT subject, role FROM role_assignments
 WHERE plant = 'PUN1' AND role IN ('planner', 'supervisor')       -- the roles that release
   AND valid_from <= '2027-03-14 12:00+05:30' AND '2027-03-14 12:00+05:30' < valid_to;
``` Granting supervisor rights could also require a second person's approval, the maker-checker rule of Chapter 46.

**The same day.** For a leaver, the identity team disables the account and revokes the user's sessions; the BFF deletes all of that user's sessions; and the remaining access tokens expire within their lifetime, which is why it should be short. For a mover, the group change takes effect with the next token, and any cover rows are ended.

**Questions for the identity team:** which provider and tenant do we use? Who may create app roles and assign them, and through which request process? Can assignments be time-limited? How do joiner, mover and leaver events flow from HR, and how quickly? Where do sign-in and audit logs go, and for how long are they kept? Which access-token lifetime, MFA and session policies apply to our application? Is there an emergency-access procedure for when the provider is down?

### Exercise 8 — A review

Each problem, what it allows, and the fix:

1. **A token from the query string.** `?access_token=` puts tokens into access logs, proxy logs, browser history and `Referer` headers, and RFC 6750 advises against it. Without either, `String(undefined)` turns the word "undefined" into a token. Read only the `Authorization` header, with a strict pattern, as `bearer.ts` does.
2. **The `Authorization` header is logged.** Anyone who can read the logs can act as any user until their tokens expire. Log the check that failed, never the token.
3. **No issuer, audience, algorithms or type.** Tokens for other APIs from the same provider, and ID tokens, are accepted: the confused deputy again.
4. **The "grace period" decodes instead of verifying.** `decodeJwt` checks nothing. Any token that anyone writes, with any roles, passes if its `exp` is in the future or less than eight hours past. Every failure of `jwtVerify` leads here, a bad signature included.
5. **It fails open.** When the key endpoint is down, every token, forged or not, gets in. It should answer 503.
6. **Wrong status codes.** 403 for a failed authentication should be 401 with a `WWW-Authenticate` challenge, so that clients know to sign in again; 401 for a missing role should be 403.
7. **Error details go to the client.** `String(err)` tells an attacker which check failed. Return the generic message and log the details.
8. **An exception inside the error handler.** `decodeJwt` throws on a malformed token, inside the `catch`. Express 5 turns it into a 500; in Express 4 it would be an unhandled rejection.
9. **Roles matched by suffix, plants ignored.** `PUN1.Supervisor` passes as a supervisor at `NGP1`, and `requireRole('Planner')` would also accept a role named `NGP1.ChiefPlanner`. The plant in the URL is never compared. Parse role names exactly and check the plant, as `policy.ts` does.
10. **A crash when used alone.** `requireRole` without `requireUser` in front of it reads a property of `undefined` and answers 500.

Three of these are not just theory. The tests run the middleware, with the key endpoint down and up:

```ts
// test/exercises/reviewMe.test.ts: Exercise 8. Three of the problems, shown by running the code
import express from 'express';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { requireRole, requireUser } from '../../src/exercises/reviewMe.ts';

const app = express();
app.get('/api/plants/:plant/work-orders', requireUser, requireRole('Supervisor'),
  (req, res) => res.json({ plant: req.params.plant, user: res.locals.user.sub }));

/** Signed with the attacker's own key, for a plant where they have the role. */
async function forged() {
  const { privateKey } = await generateKeyPair('ES256');
  return new SignJWT({ sub: 'attacker', roles: ['PUN1.Supervisor'] })
    .setProtectedHeader({ alg: 'ES256' }).setExpirationTime('1h').sign(privateKey);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('lets anyone in while the key endpoint is down, and logs their token', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed'); });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const token = await forged();
  const res = await request(app).get('/api/plants/NGP1/work-orders')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);                         // should have been 503
  expect(res.body).toEqual({ plant: 'NGP1', user: 'attacker' });   // and a PUN1 role at NGP1
  expect(log.mock.calls.flat().join(' ')).toContain(token);
});

it("lets in a token signed with the attacker's key while the endpoint is up", async () => {
  const provider = await generateKeyPair('ES256');      // the key the attacker does not have
  const jwk = { ...(await exportJWK(provider.publicKey)), kid: 'k1', alg: 'ES256' };
  const jwks = { keys: [jwk] };
  vi.stubGlobal('fetch', async () => Response.json(jwks));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const res = await request(app).get('/api/plants/NGP1/work-orders')
    .set('Authorization', `Bearer ${await forged()}`);
  expect(res.status).toBe(200);                         // should have been 401
});
```

The fix is to delete the file and use `bearerAuth` and `policy.ts`, whose tests cover each of these cases.
