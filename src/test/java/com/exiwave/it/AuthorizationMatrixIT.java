package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/**
 * Every console endpoint, found automatically (so a new endpoint can't be forgotten): nobody signed out gets in, nobody
 * from another organization gets in, a plain app user can't reach platform-admin endpoints — and none of them crashes
 * (5xx) on an empty or odd request.
 */
class AuthorizationMatrixIT extends AbstractIT {
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

    record Endpoint(String method, String path) {}

    List<Endpoint> endpoints(String prefix) {
        List<Endpoint> out = new ArrayList<>();
        for (RequestMappingInfo info : mappings.getHandlerMethods().keySet()) {
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String p : info.getPatternValues()) {
                if (!p.startsWith(prefix)) continue;
                for (RequestMethod m : methods.isEmpty() ? Set.of(RequestMethod.GET) : methods) out.add(new Endpoint(m.name(), p));
            }
        }
        out.sort(Comparator.comparing(Endpoint::path).thenComparing(Endpoint::method));
        return out;
    }

    MockHttpServletRequestBuilder call(Endpoint e, String orgId) {
        String path = e.path().replace("{orgId}", orgId).replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
        MockHttpServletRequestBuilder b = request(org.springframework.http.HttpMethod.valueOf(e.method()), path);
        if (!e.method().equals("GET") && !e.method().equals("DELETE")) b.contentType(MediaType.APPLICATION_JSON).content("{}");
        return b;
    }

    @Test
    void orgEndpoints_refuseSignedOutAndOtherOrganizations_andNeverCrash() throws Exception {
        Session owner = signUp(), stranger = signUp();
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Matrix Org " + UUID.randomUUID().toString().substring(0, 6), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        data(postJson("/api/v1/connect/register", stranger, Map.of("name", "Other Org " + UUID.randomUUID().toString().substring(0, 6), "industryCode", "RETAIL", "acceptTerms", true)).andReturn());

        List<Endpoint> eps = endpoints("/api/v1/connect/orgs/{orgId}");
        assertThat(eps).as("endpoints found").hasSizeGreaterThan(60);
        List<String> problems = new ArrayList<>();
        for (Endpoint e : eps) {
            int anon = mvc.perform(call(e, orgId)).andReturn().getResponse().getStatus();
            if (anon != 401) problems.add("signed out " + e + " → " + anon);
            var res = mvc.perform(auth(call(e, orgId), stranger)).andReturn().getResponse();
            int st = res.getStatus();
            // 400/415: the request body is checked before the organization; nothing about the organization is revealed
            if (st < 400 || st >= 500) problems.add("other org " + e + " → " + st + " " + res.getContentAsString().substring(0, Math.min(120, res.getContentAsString().length())));
            // the owner never gets a server error, even for an empty body or unknown ids
            int own = mvc.perform(auth(call(e, orgId), owner)).andReturn().getResponse().getStatus();
            if (own >= 500) problems.add("owner " + e + " → " + own);
        }
        assertThat(problems).as(String.join("\n", problems)).isEmpty();
    }

    @Test
    void adminEndpoints_refuseOrdinaryUsers() throws Exception {
        Session user = signUp();
        List<Endpoint> eps = endpoints("/api/v1/admin");
        assertThat(eps).hasSizeGreaterThan(10);
        List<String> problems = new ArrayList<>();
        for (Endpoint e : eps) {
            int anon = mvc.perform(call(e, UUID.randomUUID().toString())).andReturn().getResponse().getStatus();
            if (anon != 401) problems.add("signed out " + e + " → " + anon);
            int st = mvc.perform(auth(call(e, UUID.randomUUID().toString()), user)).andReturn().getResponse().getStatus();
            if (st < 400 || st >= 500 || st == 401) problems.add("app user " + e + " → " + st);
        }
        assertThat(problems).as(String.join("\n", problems)).isEmpty();
    }

    @Test
    void everyApiEndpoint_signedOut_isRefusedUnlessPublic() throws Exception {
        List<String> problems = new ArrayList<>();
        for (Endpoint e : endpoints("/api/v1")) {
            String p = e.path();
            // public by design: sign-in, public catalog photos / webhooks, and linking a browser by QR code (it has no account yet)
            if (p.startsWith("/api/v1/public/") || p.startsWith("/api/v1/auth/") || p.startsWith("/api/v1/link/")) continue;
            int st = mvc.perform(call(e, UUID.randomUUID().toString())).andReturn().getResponse().getStatus();
            if (st != 401 && st != 403) problems.add(e + " → " + st);
        }
        assertThat(problems).as(String.join("\n", problems)).isEmpty();
    }
}
