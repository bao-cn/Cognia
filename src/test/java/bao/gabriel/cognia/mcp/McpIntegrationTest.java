package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.security.LoginUser;
import bao.gabriel.cognia.security.TokenService;
import bao.gabriel.cognia.system.mapper.UserRoleMapper;
import bao.gabriel.cognia.system.service.MinioStorageService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static bao.gabriel.cognia.mcp.McpOAuth.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.public-base-url=http://localhost:8080")
@Transactional
class McpIntegrationTest {
    @Autowired WebApplicationContext context;
    @Autowired TokenService sessions;
    @Autowired JdbcTemplate db;
    @Autowired MinioStorageService storage;
    @Autowired UserRoleMapper roles;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String ADMIN = "/api/v1/admin/oauth/clients";
    private static final String CALLBACK = "http://127.0.0.1:43215/callback";
    private static final String RESOURCE = "http://localhost:8080/mcp";
    private final long user = UUID.randomUUID().getMostSignificantBits() & Long.MAX_VALUE;
    private final String name = "mcp" + user;
    private MockMvc mvc;
    private String jwt;
    private String client;
    private String verifier;
    private boolean dynamic = true;

    @BeforeEach
    void setup() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        db.update("INSERT INTO sys_user(id,username,email) VALUES(?,?,?)", user,name,name+"@example.invalid");
        db.update("INSERT INTO sys_user_role(id,user_id,role_id) SELECT ?,?,id FROM sys_role WHERE code='USER' AND NOT is_deleted",
                user,user);
        jwt = sessions.issue(LoginUser.builder().userId(user).username(name).build(), false, "127.0.0.1", "test").accessToken();
        client = send(post(API+"/register").contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsBytes(Map.of("client_name","Test","redirect_uris", List.of(CALLBACK),
                        "token_endpoint_auth_method","none"))),201).get("client_id").asString();
    }

    @AfterEach
    void cleanup() {
        if (jwt != null) sessions.revokeAll(user);
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int statusCode) throws Exception {
        byte[] bytes = mvc.perform(request).andExpect(status().is(statusCode)).andReturn().getResponse().getContentAsByteArray();
        return bytes.length == 0 ? JSON.nullNode() : JSON.readTree(bytes);
    }

    private String authorize(List<String> scopes) throws Exception {
        return authorize(scopes, SCOPES);
    }

    private String authorize(List<String> scopes, List<String> requested) throws Exception {
        verifier = random();
        var url = mvc.perform(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("scope",String.join(" ",requested))
                .param("code_challenge_method","S256").param("code_challenge", hash(verifier)).param("state","a&b"))
                .andExpect(status().isFound()).andReturn().getResponse().getRedirectedUrl();
        String path = "/api/v1/auth/mcp/consent/" + url.split("request=")[1];
        send(get(path),401);
        var consent = send(get(path).header("Authorization","Bearer "+jwt),200).get("data");
        assertEquals(name,consent.get("username").asString());
        assertEquals(client,consent.get("clientId").asString());
        assertEquals(dynamic,consent.get("dynamic").asBoolean());
        String target = send(post(path).header("Authorization","Bearer "+jwt).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsBytes(Map.of("username",name,"allow",!scopes.isEmpty(),"scopes",scopes))),200).get("data").asString();
        assertTrue(target.endsWith("&state=a%26b"));
        if (scopes.isEmpty()) {
            assertTrue(target.startsWith(CALLBACK+"?error=access_denied"));
            return null;
        }
        assertTrue(target.startsWith(CALLBACK+"?code="));
        return target.substring(target.indexOf('=')+1, target.indexOf('&'));
    }

    private MockHttpServletRequestBuilder form(String grant) {
        return post(API+"/token").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .formField("grant_type",grant).formField("resource",RESOURCE).formField("client_id",client);
    }

    private MockHttpServletRequestBuilder exchange(String code) {
        return form("authorization_code").formField("code",code).formField("redirect_uri",CALLBACK)
                .formField("code_verifier",verifier);
    }

    private MockHttpServletRequestBuilder rpc(String token, String method, Map<String,?> params) {
        return post("/mcp").contentType(MediaType.APPLICATION_JSON).header("Authorization","Bearer "+token)
                .content(JSON.writeValueAsBytes(Map.of("jsonrpc","2.0","method",method,"params",params,"id",1)));
    }

    private JsonNode call(String token,String tool, Map<String,?> args) throws Exception {
        var result = send(rpc(token,"tools/call",Map.of("name",tool,"arguments",args)),200).get("result");
        assertFalse(result.path("isError").asBoolean(),result.toString());
        return JSON.readTree(result.at("/content/0/text").asString());
    }

    private MockHttpServletRequestBuilder asAdmin(MockHttpServletRequestBuilder request, boolean write) {
        var principal = LoginUser.builder().userId(user).username(name)
                .permissions(write ? List.of("settings:read","settings:update") : List.of("settings:read")).build();
        return request.with(authentication(UsernamePasswordAuthenticationToken.authenticated(principal, null,
                principal.getAuthorities())));
    }

    private MockHttpServletRequestBuilder admin(MockHttpServletRequestBuilder request) {
        return asAdmin(request,true);
    }

    private MockHttpServletRequestBuilder draft(MockHttpServletRequestBuilder request, int revision,
                                                List<String> scopes, String callback, boolean enabled) {
        return request.contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsBytes(
                new McpClients.Draft("Test Admin",List.of(callback),scopes,enabled,revision,null)));
    }

    private String confidential() throws Exception {
        var request = admin(post(ADMIN).contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsBytes(
                new McpClients.Draft("Server",List.of(CALLBACK),SCOPES,true,null,McpClients.ClientType.CONFIDENTIAL))));
        var result = mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(result.getHeader("Cache-Control").contains("no-store"));
        var data = JSON.readTree(result.getContentAsByteArray()).get("data");
        assertEquals("CONFIDENTIAL",data.get("clientType").asString());
        client = data.get("clientId").asString();
        dynamic = false;
        String secret = data.get("clientSecret").asString();
        assertTrue(secret.startsWith("cog_mcp_cs_"));
        assertTrue(hash(secret).equals(db.queryForObject("SELECT client_secret_hash FROM sys_mcp_client WHERE client_id=?",
                String.class,client)));
        return secret;
    }

    private String basic(String secret) {
        return "Basic " + Base64.getEncoder().encodeToString((client + ":" + secret).getBytes(StandardCharsets.UTF_8));
    }

    private MockHttpServletRequestBuilder reset(int revision, boolean revoke) {
        return post(ADMIN+"/"+client+"/reset-secret").contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsBytes(new McpClients.Reset(revision,revoke)));
    }

    @Test
    void confidentialClientRequiresSecretAndPkceAndProtectsRevocation() throws Exception {
        String secret = confidential();
        String path = ADMIN+"/"+client;
        var list = send(admin(get(ADMIN).param("keyword",client)),200);
        assertFalse(list.toString().contains("clientSecret"));
        assertFalse(list.toString().contains(secret));
        assertFalse(list.toString().contains(hash(secret)));
        send(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE),400);
        String code = authorize(List.of(READ));
        String correctVerifier = verifier;
        verifier = random();
        send(exchange(code).formField("client_secret",secret),400);
        verifier = correctVerifier;
        assertEquals("invalid_client",send(exchange(code),400).get("error").asString());
        send(exchange(code).formField("client_secret",random()),400);
        send(exchange(code).header("Authorization",basic(random())),401);
        send(exchange(code).header("Authorization",basic(secret)).formField("client_secret",secret),400);
        send(exchange(code).header("Authorization","Basic !!!"),401);
        send(exchange(code).header("Authorization",basic(secret)).formField("client_id","other"),400);
        var pair = send(post(API+"/token").header("Authorization",basic(secret))
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .formField("grant_type","authorization_code").formField("resource",RESOURCE)
                .formField("redirect_uri",CALLBACK).formField("code",code).formField("code_verifier",verifier),200);
        String refresh = pair.get("refresh_token").asString();
        send(form("refresh_token").formField("refresh_token",refresh),400);
        var rotated = send(form("refresh_token").formField("refresh_token",refresh).formField("client_secret",secret),200);
        String token = rotated.get("access_token").asString();
        send(post(API+"/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .formField("client_id",client).formField("token",token),400);
        send(rpc(token,"ping",Map.of()),200);
        send(post(API+"/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .header("Authorization",basic(secret)).formField("token",token),200);
        send(rpc(token,"ping",Map.of()),401);
        var updated = send(admin(draft(put(path),1,SCOPES,CALLBACK,true)),200).get("data");
        assertEquals("CONFIDENTIAL",updated.get("clientType").asString());
        assertFalse(updated.has("clientSecret"));
        send(admin(put(path).contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsBytes(
                new McpClients.Draft("Server",List.of(CALLBACK),SCOPES,true,2,McpClients.ClientType.PUBLIC)))),400);
    }

    @Test
    void secretResetIsVersionedAndCanRevokeOutstandingGrants() throws Exception {
        String old = confidential();
        var pair = send(exchange(authorize(List.of(READ))).formField("client_secret",old),200);
        String refresh = pair.get("refresh_token").asString();
        String pending = authorize(List.of(READ));
        send(asAdmin(reset(1,false),false),403);
        var result = mvc.perform(admin(reset(1,false))).andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(result.getHeader("Cache-Control").contains("no-store"));
        var data = JSON.readTree(result.getContentAsByteArray()).get("data");
        assertEquals(client,data.get("clientId").asString());
        String current = data.get("clientSecret").asString();
        assertFalse(old.equals(current));
        send(admin(reset(1,true)),409);
        send(exchange(pending).formField("client_secret",current),400);
        String code = authorize(List.of(READ));
        send(exchange(code).formField("client_secret",old),400);
        var after = send(exchange(code).formField("client_secret",current),200);
        send(form("refresh_token").formField("refresh_token",refresh).header("Authorization",basic(old)),401);
        var renewed = send(form("refresh_token").formField("refresh_token",refresh).header("Authorization",basic(current)),200);
        var reset = send(admin(reset(2,true)),200).get("data");
        assertEquals(0,reset.get("grantCount").asInt());
        send(rpc(renewed.get("access_token").asString(),"ping",Map.of()),401);
        send(rpc(after.get("access_token").asString(),"ping",Map.of()),401);
        send(form("refresh_token").formField("refresh_token",renewed.get("refresh_token").asString())
                .formField("client_secret",reset.get("clientSecret").asString()),400);
    }

    @Test
    void dynamicRegistrationStaysPublicAndRequiresPkce() throws Exception {
        var metadata = send(get("/.well-known/oauth-authorization-server"),200);
        for (String key : List.of("token_endpoint_auth_methods_supported","revocation_endpoint_auth_methods_supported"))
            assertEquals(JSON.valueToTree(List.of("client_secret_basic","client_secret_post","none")),metadata.get(key));
        send(post(API+"/register").contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsBytes(Map.of("client_name","Test","redirect_uris",List.of(CALLBACK),
                        "token_endpoint_auth_method","client_secret_basic"))),400);
        send(admin(reset(1,false)),400);
        String code = authorize(List.of(READ));
        send(exchange(code).formField("client_secret",random()),400);
        send(exchange(code),200);
    }

    @Test
    void clientManagementRequiresSettingsPermissionsAndValidConfiguration() throws Exception {
        send(get(ADMIN).header("Authorization","Bearer "+jwt),403);
        send(asAdmin(get(ADMIN).param("keyword",client),false),200);
        send(asAdmin(draft(post(ADMIN),0,SCOPES,CALLBACK,true),false),403);
        send(asAdmin(delete(ADMIN+"/"+client+"/grants"),false),403);
        send(admin(draft(post(ADMIN),0,List.of("chat:use"),CALLBACK,true)),400);
        send(admin(draft(post(ADMIN),0,List.of("model:read"),CALLBACK,true)),400);
        send(admin(draft(post(ADMIN),0,SCOPES,"http://example.org/callback",true)),400);
        var response = send(admin(draft(post(ADMIN),0,List.of(READ),CALLBACK,true)),200).get("data");
        assertTrue(response.path("expiresAt").isNull() || !response.has("expiresAt"));
        assertEquals("PUBLIC", response.get("clientType").asString());
        assertFalse(response.has("clientSecret"));
        client = response.get("clientId").asString();
        dynamic = false;
        var invalid = send(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("scope",UPLOAD)
                .param("code_challenge_method","S256").param("code_challenge",hash(random())),400);
        assertEquals("invalid_scope",invalid.get("error").asString());
        var pair = send(exchange(authorize(List.of(READ),List.of(READ))),200);
        String token = pair.get("access_token").asString();
        send(rpc(token,"ping",Map.of()),200);
        send(get(ADMIN).header("Authorization","Bearer "+token),401);
        send(admin(delete(ADMIN+"/"+client).param("revision","1")),200);
        send(rpc(token,"ping",Map.of()),401);
        send(form("refresh_token").formField("refresh_token",pair.get("refresh_token").asString()),400);
    }

    @Test
    void readOnlyGuideMatchesMcpDiscoveryWithoutClientCredentials() throws Exception {
        String path = ADMIN+"/guide";
        send(get(path),401);
        send(get(path).header("Authorization","Bearer "+jwt),403);
        var info = send(asAdmin(get(path),false),200).get("data");
        var metadata = send(get("/.well-known/oauth-authorization-server"),200);
        var resource = send(get("/.well-known/oauth-protected-resource/mcp"),200);
        assertEquals(4,info.size());
        assertEquals(resource.get("resource"),info.get("resource"));
        assertEquals(metadata.get("authorization_endpoint"),info.get("authorizationEndpoint"));
        assertEquals(metadata.get("token_endpoint"),info.get("tokenEndpoint"));
        assertEquals(metadata.get("scopes_supported"),info.get("scopes"));
    }

    @Test
    void discoveryScopesAreNarrowedBeforeConsentAndTokenExchange() throws Exception {
        send(admin(draft(put(ADMIN+"/"+client),1,List.of(READ),CALLBACK,true)),200);
        var request = get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("scope",String.join(" ",SCOPES))
                .param("code_challenge_method","S256").param("code_challenge",hash(random()));
        String redirect = mvc.perform(request).andExpect(status().isFound()).andReturn().getResponse().getRedirectedUrl();
        String path = "/api/v1/auth/mcp/consent/" + redirect.split("request=")[1];
        var consent = send(get(path).header("Authorization","Bearer "+jwt),200).get("data");
        assertEquals(JSON.valueToTree(List.of(READ)),consent.get("scopes"));
        send(post(path).header("Authorization","Bearer "+jwt).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsBytes(new Decision(name,true,List.of(READ,UPLOAD)))),400);
        var pair = send(exchange(authorize(List.of(READ),SCOPES)),200);
        assertEquals(READ,pair.get("scope").asString());
        send(rpc(pair.get("access_token").asString(),"tools/call",Map.of("name","upload_file")),403);
        var invalid = send(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("scope",READ+" chat:use")
                .param("code_challenge_method","S256").param("code_challenge",hash(random())),400);
        assertEquals("invalid_scope",invalid.get("error").asString());
    }

    @Test
    void clientChangesInvalidateOnlyIncompatibleGrantsAndStaleCodes() throws Exception {
        String path = ADMIN+"/"+client;
        var read = send(exchange(authorize(List.of(READ))),200);
        var upload = send(exchange(authorize(List.of(READ,UPLOAD))),200);
        String pending = authorize(List.of(READ));
        var listed = send(admin(get(ADMIN).param("keyword",client)),200).at("/data/records/0");
        assertEquals(2,listed.get("grantCount").asInt());
        assertTrue(listed.get("expiresAt").asLong()>0);
        var updated = send(admin(draft(put(path),1,List.of(READ),CALLBACK,true)),200);
        assertEquals(1,updated.at("/data/grantCount").asInt());
        send(exchange(pending),400);
        send(admin(draft(put(path),1,SCOPES,CALLBACK,true)),409);
        send(rpc(upload.get("access_token").asString(),"ping",Map.of()),401);
        send(form("refresh_token").formField("refresh_token",upload.get("refresh_token").asString()),400);
        send(rpc(read.get("access_token").asString(),"ping",Map.of()),200);
        send(admin(draft(put(path),2,SCOPES,CALLBACK+"/new",true)),200);
        send(rpc(read.get("access_token").asString(),"ping",Map.of()),401);
        send(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("scope",READ)
                .param("code_challenge_method","S256").param("code_challenge",hash(random())),400);
    }

    @Test
    void adminCanRevokeOneGrantOrAllAndDisableClient() throws Exception {
        String path = ADMIN+"/"+client;
        String grants = path+"/grants";
        var first = send(exchange(authorize(List.of(READ))),200);
        var second = send(exchange(authorize(List.of(UPLOAD))),200);
        var page = send(asAdmin(get(grants).param("keyword",name),false),200).get("data");
        assertEquals(2,page.get("total").asInt());
        assertFalse(page.toString().contains("token"));
        assertFalse(page.toString().contains("hash"));
        var row = page.at("/records/0");
        String id = row.get("id").asString();
        boolean isFirst = READ.equals(row.at("/scopes/0").asString());
        send(asAdmin(delete(grants+"/"+id),false),403);
        send(admin(delete(ADMIN+"/wrong/grants/"+id)),404);
        send(admin(delete(grants+"/"+id)),200);
        send(rpc((isFirst ? first : second).get("access_token").asString(),"ping",Map.of()),401);
        String active = (isFirst ? second : first).get("access_token").asString();
        send(rpc(active,"ping",Map.of()),200);
        String stale = authorize(List.of(READ));
        send(admin(delete(grants)),200);
        send(exchange(stale),400);
        send(rpc(active,"ping",Map.of()),401);
        var pair = send(exchange(authorize(List.of(READ))),200);
        send(admin(draft(put(path),2,SCOPES,CALLBACK,false)),200);
        send(get(API+"/authorize").param("client_id",client).param("redirect_uri",CALLBACK)
                .param("response_type","code").param("resource",RESOURCE).param("code_challenge_method","S256")
                .param("code_challenge",hash(random())),400);
        send(admin(draft(put(path),3,SCOPES,CALLBACK,true)),200);
        send(rpc(pair.get("access_token").asString(),"ping",Map.of()),401);
        send(form("refresh_token").formField("refresh_token",pair.get("refresh_token").asString()),400);
    }

    @Test
    void rejectsInvalidClientRedirectScopeAndResource() throws Exception {
        for (String uri : List.of("http://example.org/cb", "https://user@example.org/", "javascript:alert(1)",
                "https://example.org/#fragment", "//example.org/cb")) {
            var response = send(post(API+"/register").contentType(MediaType.APPLICATION_JSON)
                    .content(JSON.writeValueAsBytes(Map.of("client_name","Test","redirect_uris",List.of(uri)))),400);
            assertEquals("invalid_redirect_uri", response.get("error").asString());
        }
        for (String key : List.of("redirect_uri", "code_challenge_method", "scope", "resource")) {
            var params = new HashMap<>(Map.of("client_id",client,"response_type","code","redirect_uri",CALLBACK,
                    "resource",RESOURCE,"scope",READ,"code_challenge_method","S256","code_challenge",hash(random())));
            params.put(key,"invalid");
            var request = get(API+"/authorize");
            params.forEach(request::param);
            send(request,400);
        }
        var token = send(exchange(authorize(List.of(READ))),200).get("access_token").asString();
        send(post(API+"/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .formField("client_id",client).formField("token",token),200);
        send(rpc(token,"ping",Map.of()),401);
    }

    @Test
    void subscribeListAndUnsubscribe() throws Exception {
        String token = send(exchange(authorize(List.of(READ,SUBSCRIBE))),200).get("access_token").asString();
        db.update("""
                INSERT INTO kb_channel(id,owner_type,owner_id,name,slug,is_public)
                VALUES (?,'USER',?,'Public','mcp-test',true)
                """,user,user);
        Map<String,String> args = Map.of("channelId",Long.toString(user));
        call(token,"subscribe_channel",args);
        assertEquals(Long.toString(user),call(token,"list_subscriptions",Map.of()).at("/0/id").asString());
        call(token,"unsubscribe_channel",args);
        assertTrue(call(token,"list_subscriptions",Map.of()).isEmpty());
    }

    @Test
    void cannotReadOrModifyAnotherPrivateChannel() throws Exception {
        var token = send(exchange(authorize(SCOPES)),200).get("access_token").asString();
        long other = user + 1;
        db.update("INSERT INTO sys_user(id,username,email) VALUES(?,?,?)",other,name+"x",name+"x@example.invalid");
        db.update("""
                INSERT INTO kb_channel(id,owner_type,owner_id,name,slug,is_public,create_time,update_time)
                VALUES (?,'USER',?,'Private','mcp-test',false,now(),now())
                """,other,other);
        String id = Long.toString(other);
        for (String tool : List.of("get_channel","update_channel","upload_file")) {
            Map<String,String> args = switch (tool) {
                case "update_channel" -> Map.of("channelId",id,"name","Changed","description","");
                case "upload_file" -> Map.of("channelId",id,"filename","note.txt","contentBase64","SGVsbG8=");
                default -> Map.of("channelId",id);
            };
            assertTrue(send(rpc(token,"tools/call",Map.of("name",tool,"arguments",args)),200)
                    .at("/result/isError").asBoolean());
        }
    }

    @Test
    void readOnlyConsentPkceRotationAndRevocation() throws Exception {
        send(rpc(jwt,"tools/list",Map.of()),401);
        mvc.perform(rpc(jwt,"initialize",Map.of()).header("Origin","https://foreign.invalid")).andExpect(status().isForbidden());
        authorize(List.of());
        String bad = authorize(List.of(READ));
        verifier = random();
        send(exchange(bad),400);
        String code = authorize(List.of(READ));
        var pair = send(exchange(code),200);
        send(exchange(code),400);
        String token = pair.get("access_token").asString();
        send(get("/api/v1/auth/mcp/grants").header("Authorization","Bearer "+token),401);
        send(get("/api/v1/chat/models").header("Authorization","Bearer "+token),401);
        var init = send(rpc(token,"initialize",Map.of("protocolVersion","2025-06-18")),200);
        assertEquals("2025-06-18",init.at("/result/protocolVersion").asString());
        assertEquals(1,init.at("/result/capabilities").size());
        var tools = send(rpc(token,"tools/list",Map.of()),200).at("/result/tools");
        assertEquals(6,tools.size());
        send(rpc(token,"tools/call",Map.of("name","upload_file")),403);
        assertEquals(-32602,send(rpc(token,"tools/call",Map.of("name","chat")),200).at("/error/code").asInt());
        assertTrue(call(token,"list_subscriptions",Map.of()).isEmpty());
        String refresh = pair.get("refresh_token").asString();
        var next = send(form("refresh_token").formField("refresh_token",refresh),200);
        send(rpc(token,"ping",Map.of()),401);
        String rotated = next.get("access_token").asString();
        send(rpc(rotated,"ping",Map.of()),200);
        send(form("refresh_token").formField("refresh_token",refresh),400);
        send(rpc(rotated,"ping",Map.of()),401);
    }

    @Test
    void toolsRespectCurrentRolesAndUserRevocation() throws Exception {
        var pair = send(exchange(authorize(SCOPES)),200);
        String token = pair.get("access_token").asString();
        var tools = send(rpc(token,"tools/list",Map.of()),200).at("/result/tools");
        var names = new HashSet<String>();
        tools.forEach(t -> names.add(t.get("name").asString()));
        assertEquals(Set.of("get_channel","list_channels","list_teams","list_subscriptions","list_documents",
                "read_document","subscribe_channel","unsubscribe_channel","create_channel","update_channel",
                "create_folder","upload_file"),names);
        String id = call(token,"create_channel", Map.of("name","Test","slug","mcp-test")).get("id").asString();
        call(token,"update_channel",Map.of("channelId",id,"name","Changed","description",""));
        assertEquals("Changed",call(token,"get_channel",Map.of("channelId",id)).at("/channel/name").asString());
        assertEquals(1,roles.deleteById(user));
        assertFalse(send(rpc(token,"tools/list",Map.of()),200).toString().contains("upload_file"));
        var grants = send(get("/api/v1/auth/mcp/grants").header("Authorization","Bearer "+jwt),200);
        String grant = grants.at("/data/grants/0/id").asString();
        send(delete("/api/v1/auth/mcp/grants/"+grant).header("Authorization","Bearer "+jwt),200);
        send(rpc(token,"ping",Map.of()),401);
    }

    @Test
    @EnabledIfEnvironmentVariable(named="COGNIA_MCP_STORAGE_TEST",matches="true")
    void uploadAndReadFromStorage() throws Exception {
        String token = send(exchange(authorize(SCOPES)),200).get("access_token").asString();
        String channel = call(token,"create_channel",Map.of("name","Test","slug","mcp-test")).get("id").asString();
        String folder = call(token,"create_folder",Map.of("channelId",channel,"name","assets")).get("id").asString();
        String key = "kb/"+name+"/mcp-test/assets/sample.txt";
        try {
            String doc = call(token,"upload_file",Map.of("channelId",channel,"folderId",folder,
                    "filename","sample.txt","contentBase64","SGVsbG8=")).get("id").asString();
            assertArrayEquals("Hello".getBytes(),storage.readObject(key));
            var result = send(rpc(token,"tools/call",Map.of("name","read_document",
                    "arguments",Map.of("channelId",channel,"documentId",doc))),200);
            assertEquals("Hello", result.at("/result/content/0/text").asString());
        } finally {
            storage.deleteObject(key);
        }
    }
}
