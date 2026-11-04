package com.exiwave.connect.integration;

import com.exiwave.connect.ConnectProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.net.InetAddress;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Pins each rule of the connector SSRF guard on its own (mutation testing showed any single rule could be deleted because
 * another one always fired first). IP literals only, so no DNS is needed; 93.184.216.34 is a public address.
 */
class OutboundHttpRulesTest {
    static final String PUBLIC = "93.184.216.34";
    final OutboundHttp strict = new OutboundHttp(new ConnectProperties(Base64.getEncoder().encodeToString(new byte[32]), List.of(), false, false, null, null, null));
    final OutboundHttp httpAllowed = new OutboundHttp(new ConnectProperties(Base64.getEncoder().encodeToString(new byte[32]), List.of(), false, true, null, null, null));

    @Test
    void aPublicHttpsAddressIsAllowed() throws Exception {
        assertThat(strict.validate("https://" + PUBLIC + "/api/v1").getHost()).isEqualTo(PUBLIC);
        assertThat(strict.validate("https://" + PUBLIC + ":443/x").getPort()).isEqualTo(443);
        assertThat(strict.validate("https://" + PUBLIC + ":8443/x").getPort()).isEqualTo(8443);
    }

    @Test
    void plainHttpOnlyWhenSwitchedOn() throws Exception {
        assertThatThrownBy(() -> strict.validate("http://" + PUBLIC + "/")).hasMessage("Only https:// URLs are allowed.");
        assertThat(httpAllowed.validate("http://" + PUBLIC + "/").getScheme()).isEqualTo("http");
        assertThatThrownBy(() -> httpAllowed.validate("ftp://" + PUBLIC + "/")).hasMessage("Only https:// URLs are allowed.");
        assertThatThrownBy(() -> strict.validate("file:///etc/passwd")).hasMessage("Only https:// URLs are allowed.");
    }

    @Test
    void eachRuleRefusesOnItsOwn() {
        assertThatThrownBy(() -> strict.validate("https://user:pw@" + PUBLIC + "/")).hasMessage("Credentials in URLs are not allowed.");
        assertThatThrownBy(() -> strict.validate("https://user@" + PUBLIC + "/")).hasMessage("Credentials in URLs are not allowed.");
        assertThatThrownBy(() -> strict.validate("https://" + PUBLIC + ":22/")).hasMessage("Only standard HTTP(S) ports are allowed.");
        assertThatThrownBy(() -> strict.validate("https://" + PUBLIC + ":6379/")).hasMessage("Only standard HTTP(S) ports are allowed.");
        assertThatThrownBy(() -> strict.validate("https:///nohost")).hasMessage("The URL has no host.");
        assertThatThrownBy(() -> strict.validate("https://exa mple.com/")).hasMessage("The URL is not valid.");
        assertThatThrownBy(() -> strict.validate("https://127.0.0.1/")).hasMessage("The host resolves to a private or reserved address.");
    }

    @ParameterizedTest
    @ValueSource(strings = {"localhost", "LOCALHOST", "api.localhost", "metadata.google.internal", "printer.local"})
    void internalNamesAreRefusedBeforeAnyLookup(String host) {
        assertThatThrownBy(() -> strict.validate("https://" + host + "/")).hasMessage("Internal hosts are not allowed.");
    }

    @ParameterizedTest(name = "{0} private={1}")
    @CsvSource({
            "0.1.2.3,true", "127.0.0.1,true", "127.255.255.254,true", "10.1.2.3,true", "172.16.0.1,true", "172.31.255.255,true",
            "192.168.0.1,true", "169.254.169.254,true", "100.64.0.1,true", "100.127.255.255,true", "192.0.0.8,true", "198.18.0.1,true",
            "198.19.255.255,true", "224.0.0.1,true", "240.0.0.1,true", "255.255.255.255,true",
            "::1,true", "fc00::1,true", "fd12:3456::1,true", "fe80::1,true", "::ffff:10.0.0.1,true", "::ffff:127.0.0.1,true",
            "93.184.216.34,false", "8.8.8.8,false", "100.63.255.255,false", "100.128.0.1,false", "172.32.0.1,false", "172.15.255.255,false",
            "192.0.1.1,false", "198.17.255.255,false", "198.20.0.1,false", "223.255.255.254,false", "2606:4700:4700::1111,false",
            "::ffff:93.184.216.34,false"
    })
    void privateAndReservedRanges(String ip, boolean expected) throws Exception {
        assertThat(OutboundHttp.isPrivate(InetAddress.getByName(ip))).isEqualTo(expected);
    }
}
