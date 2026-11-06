package com.exiwave.connect;

import com.exiwave.connect.domain.BusinessAccount;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** What counts as "the same business name", and what counts as a phone-number search. */
class BusinessNameKeyTest {
    @Test
    void caseSpacesAndPunctuationDontMakeANameDifferent() {
        String k = BusinessAccount.nameKey("Mehatha Silk Sarees");
        assertThat(k).isEqualTo("mehathasilksarees");
        for (String s : new String[]{"mehatha silk sarees", "MEHATHA-SILK  SAREES.", " Mehatha.Silk_Sarees ", "Ｍｅｈａｔｈａ Silk Sarees"})
            assertThat(BusinessAccount.nameKey(s)).as(s).isEqualTo(k);
        assertThat(BusinessAccount.nameKey("Mehatha Silk Sarees 2")).isNotEqualTo(k);
        assertThat(BusinessAccount.nameKey("Mehatha Silk Saree")).isNotEqualTo(k);
    }

    @Test
    void lettersOfEveryScriptKeepTheirVowelSigns() {
        // Telugu: the vowel signs are marks (\p{M}); dropping them would make different names collide
        assertThat(BusinessAccount.nameKey("మేహత")).isNotEqualTo(BusinessAccount.nameKey("మహత"));
        assertThat(BusinessAccount.nameKey("మేహత చీరలు")).isEqualTo(BusinessAccount.nameKey("మేహత-చీరలు"));
        assertThat(BusinessAccount.nameKey("!!! ---")).isEmpty();
    }

    @Test
    void phoneSearchesAreDigitsOnlyAndAtLeastSix() throws Exception {
        var m = com.exiwave.connect.business.BusinessAccountService.class.getDeclaredMethod("phoneDigits", String.class);
        m.setAccessible(true);
        assertThat(m.invoke(null, "+91 62815 97586")).isEqualTo("6281597586");
        assertThat(m.invoke(null, "06281597586")).isEqualTo("6281597586");
        assertThat(m.invoke(null, "628159")).isEqualTo("628159");
        assertThat(m.invoke(null, "62815")).isNull();
        assertThat(m.invoke(null, "silk 628159")).isNull();
        assertThat(m.invoke(null, "(040) 2345-6789")).isEqualTo("04023456789".substring(1));
    }
}
