-- Operate strictly within the authenticated user's indexes. Do not scan Redis.
local web, desktop, prefix = unpack(KEYS)
local mode, current, target = unpack(ARGV)
local result = {}
local function visit(index, id, kind)
    local info = prefix .. id
    local refresh, access
    if kind == 'web' then
        refresh = redis.call('HGET', info, 'refresh') or id
        -- Older indexes also contained access JTIs. Those are not separate logins.
        if redis.call('EXISTS', 'auth:refresh:' .. refresh) == 0 then
            redis.call('SREM', web, id)
            redis.call('DEL', info)
            return
        end
        access = redis.call('HGET', info, 'access')
    end
    if mode == 'all' or (mode == 'others' and id ~= current) or (mode == 'one' and id == target) then
        redis.call('SREM', index, id)
        redis.call('DEL', info)
        if refresh then redis.call('DEL', 'auth:refresh:' .. refresh) end
        if access then redis.call('DEL', 'auth:session:' .. access) end
    elseif mode == 'list' then
        local values = redis.call('HMGET', info, 'ip', 'agent', 'login', 'active')
        table.insert(result, cjson.encode({id=id, kind=kind, ip=values[1] or '', agent=values[2] or '',
            login=values[3] or '0', active=values[4] or '0'}))
    end
end
if mode == 'one' then
    if redis.call('SISMEMBER', web, target) == 1 then visit(web, target, 'web') end
    if redis.call('SISMEMBER', desktop, target) == 1 then visit(desktop, target, 'desktop') end
else
    for _, id in ipairs(redis.call('SMEMBERS', web)) do visit(web, id, 'web') end
    for _, id in ipairs(redis.call('SMEMBERS', desktop)) do visit(desktop, id, 'desktop') end
end
return result
