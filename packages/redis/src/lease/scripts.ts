/**
 * Acquire, as one script rather than `SET NX` plus a write.
 *
 * Two reasons it cannot be two commands. A holder must never exist without the
 * metadata that names them — a reader landing between the two would see a
 * lease held by nobody and have nothing to display. And **re-acquiring by the
 * same holder extends** rather than refuses, which needs the stored holder
 * read and compared inside the same atomic step: a client that reconnects and
 * asks again would otherwise be told it is contending with itself.
 *
 * The same-holder path **keeps the original `a`** — when the claim was first
 * taken. A re-acquire is an extension of one editing session, so resetting it
 * would make "held for" restart every time a tab reconnected, which is
 * precisely when it matters.
 *
 * Returns `{ 1, storedValue, ttl }` on acquisition, or `{ 0, storedValue, ttl }`
 * when someone else holds it.
 */
export const ACQUIRE_SCRIPT = `
local value = ARGV[1]
local current = redis.call('GET', KEYS[1])
if current then
  local holder = cjson.decode(current)
  if holder.u ~= ARGV[2] then
    return { 0, current, redis.call('PTTL', KEYS[1]) }
  end
  if holder.a then
    local taking = cjson.decode(value)
    taking.a = holder.a
    value = cjson.encode(taking)
  end
end
redis.call('SET', KEYS[1], value, 'PX', tonumber(ARGV[3]))
return { 1, value, redis.call('PTTL', KEYS[1]) }
`;

/**
 * Renew and release both compare the **token**, not the holder.
 *
 * A holder comparison would let a second tab belonging to the same person
 * renew or release a claim it does not hold, which is exactly the confusion a
 * fencing token exists to prevent.
 */
export const RENEW_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current then
  local holder = cjson.decode(current)
  if holder.t == ARGV[1] then
    return redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
  end
end
return 0
`;

export const RELEASE_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current then
  local holder = cjson.decode(current)
  if holder.t == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
end
return 0
`;

/**
 * Value and remaining TTL in one call.
 *
 * Two round trips would be two answers about different instants: a lease that
 * expired between the `GET` and the `PTTL` reads back as a holder with a
 * negative expiry, which a client would render as "held, already expired" —
 * a state that has never existed.
 */
export const READ_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if not value then
  return nil
end
return { value, redis.call('PTTL', KEYS[1]) }
`;
