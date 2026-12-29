-- A late request may update a live record, but cannot restore a revoked grant.
local info, grant = unpack(KEYS)
local uid, id, kind, now, ip, agent, login, access, refresh = unpack(ARGV)
if kind == 'desktop' then
    if redis.call('SISMEMBER', grant, id) == 0 then return 0 end
else
    local owner = redis.call('GET', grant)
    if owner ~= uid .. ':' .. id and owner ~= uid then return 0 end
    if redis.call('EXISTS', info) == 0 then
        redis.call('HSET', info, 'access', access, 'refresh', refresh)
        redis.call('PEXPIRE', info, math.max(redis.call('PTTL', grant), 1))
    end
end
if login ~= '' then redis.call('HSETNX', info, 'login', login) end
if tonumber(redis.call('HGET', info, 'active') or '0') <= tonumber(now) then
    redis.call('HSET', info, 'active', now)
    if ip ~= '' then redis.call('HSET', info, 'ip', ip) end
    if agent ~= '' then redis.call('HSET', info, 'agent', agent) end
end
return 1
