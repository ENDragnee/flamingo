/**
 * The stored claim is JSON: `f` the request's fingerprint, `c` when it was
 * claimed and `e` when it expires (epoch ms, on the caller's clock), and `a`
 * the answer once there is one (`s` status, `b` body, `t` content type).
 *
 * A new key is taken with a plain `SET NX PX`; these scripts handle a key
 * that already exists, where reading the claim and replacing it must be one
 * step so two retries never both run.
 */

/**
 * Claim over an existing key. Takes it over when it expired on the caller's
 * clock, or when it is still running and was claimed before `staleBefore`;
 * otherwise reports it. Sets it as well when it vanished since the `SET NX`.
 *
 * KEYS[1] the key. ARGV: the new claim, now, staleBefore, fingerprint, PX.
 * Returns `{ "claimed" }`, `{ "mismatch" }`, `{ "in_progress" }` or
 * `{ "replay", stored }`.
 */
export const CLAIM_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current then
  local held = cjson.decode(current)
  local now = tonumber(ARGV[2])
  local free = held.e <= now or (held.a == nil and held.c < tonumber(ARGV[3]))
  if not free then
    if held.f ~= ARGV[4] then return { 'mismatch' } end
    if held.a == nil then return { 'in_progress' } end
    return { 'replay', current }
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'PX', tonumber(ARGV[5]))
return { 'claimed' }
`;

/**
 * Stores the answer on a running claim, keeping its expiry. An answered or
 * missing claim is left alone. KEYS[1] the key; ARGV[1] the answer as JSON.
 */
export const COMPLETE_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local held = cjson.decode(current)
if held.a ~= nil then return 0 end
held.a = cjson.decode(ARGV[1])
redis.call('SET', KEYS[1], cjson.encode(held), 'KEEPTTL')
return 1
`;

/** Deletes a running claim; an answered one stays. KEYS[1] the key. */
export const RELEASE_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local held = cjson.decode(current)
if held.a ~= nil then return 0 end
return redis.call('DEL', KEYS[1])
`;
