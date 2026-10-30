package com.exiwave.connect.catalog;

import com.exiwave.connect.domain.ConnectEnums.Availability;
import com.exiwave.connect.support.Json;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CatalogMapperTest {
    static final List<String> DOMAINS = List.of("shop.example");

    @Test
    void mapsNestedFieldsExactly() {
        Object body = Json.any("[{\"id\":7,\"info\":{\"name\":\"Mug\"},\"variants\":[{\"price\":249.5}],\"url\":\"https://www.shop.example/m\",\"status\":\"sold out\"}]");
        var r = CatalogMapper.map(body, "", Map.of("externalId", "id", "name", "info.name", "price", "variants.0.price", "currencyFixed", "INR", "url", "url", "availability", "status"), DOMAINS);
        assertThat(r.items()).hasSize(1);
        var m = r.items().get(0);
        assertThat(m.externalId()).isEqualTo("7");
        assertThat(m.priceMinor()).isEqualTo(24950);
        assertThat(m.url()).isEqualTo("https://www.shop.example/m");
        assertThat(m.availability()).isEqualTo(Availability.OUT_OF_STOCK);
    }

    @Test
    void minorUnitsZeroDecimalCurrenciesAndRejectedValues() {
        Object body = Json.any("{\"items\":[{\"id\":\"a\",\"n\":\"A\",\"p\":149900,\"c\":\"inr\"},{\"id\":\"b\",\"n\":\"B\",\"p\":\"1.5\",\"c\":\"INR\"},{\"id\":\"c\",\"n\":\"C\",\"p\":\"-1\",\"c\":\"INR\"},"
                + "{\"id\":\"d\",\"n\":\"D\",\"p\":\"5\",\"c\":\"rupees\"},{\"id\":\"a\",\"n\":\"dup\"}]}");
        var r = CatalogMapper.map(body, "items", Map.of("externalId", "id", "name", "n", "price", "p", "currency", "c", "priceUnit", "MINOR"), DOMAINS);
        assertThat(r.items()).extracting(CatalogMapper.Mapped::externalId).containsExactly("a", "b", "c", "d");
        assertThat(r.items().get(0).priceMinor()).isEqualTo(149900);
        assertThat(r.items().get(0).currency()).isEqualTo("INR");
        assertThat(r.items().get(1).priceMinor()).isNull();   // 1.5 is not a whole number of minor units
        assertThat(r.items().get(2).priceMinor()).isNull();   // negative
        assertThat(r.items().get(3).priceMinor()).isNull();   // no valid currency
        assertThat(r.skipped()).isEqualTo(1);                  // duplicate id
        var jpy = CatalogMapper.map(Json.any("[{\"id\":\"x\",\"n\":\"X\",\"p\":\"500\"}]"), "", Map.of("externalId", "id", "name", "n", "price", "p", "currencyFixed", "JPY"), DOMAINS);
        assertThat(jpy.items().get(0).priceMinor()).isEqualTo(500);
    }

    @Test
    void unsafeLinksAreDroppedAndShapeErrorsReported() {
        var r = CatalogMapper.map(Json.any("[{\"id\":\"1\",\"n\":\"A\",\"u\":\"javascript:alert(1)\",\"i\":\"http://shop.example/a.png\"},{\"id\":\"2\",\"n\":\"B\",\"u\":\"https://shop.example.evil.com/x\"}]"),
                "", Map.of("externalId", "id", "name", "n", "url", "u", "imageUrl", "i"), DOMAINS);
        assertThat(r.items()).allSatisfy(m -> { assertThat(m.url()).isNull(); assertThat(m.imageUrl()).isNull(); });
        assertThat(r.warnings()).hasSize(3);
        assertThat(CatalogMapper.map(Json.any("{\"x\":1}"), "", Map.of("externalId", "id", "name", "n"), DOMAINS).warnings().get(0)).contains("not a list");
        assertThat(CatalogMapper.checkMapping(Map.of("name", "n", "bogus", "x", "priceUnit", "CENTS"), "a..b")).hasSize(4);
    }

    @Test
    void stockDrivesAvailability() {
        assertThat(CatalogMapper.availability("0", null)).isEqualTo(Availability.OUT_OF_STOCK);
        assertThat(CatalogMapper.availability("3", "in stock")).isEqualTo(Availability.LIMITED);
        assertThat(CatalogMapper.availability("40", null)).isEqualTo(Availability.AVAILABLE);
        assertThat(CatalogMapper.availability(null, "discontinued")).isEqualTo(Availability.UNAVAILABLE);
    }
}
